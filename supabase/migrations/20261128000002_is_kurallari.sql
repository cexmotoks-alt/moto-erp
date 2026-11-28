-- =====================================================================
-- Moto ERP — 2. İş kuralları: görünümler (stok, maliyet, kâr, bakiye) ve
-- işlemler (satış onayı, mal kabul, konsinye, tahsilat, sayım).
-- Ekranlar, bayi paneli ve ajanlar (ops) HEP bu fonksiyonları çağırır.
-- =====================================================================

-- ---------- Kur ----------
create or replace function kur_al(p_para para_birimi, p_tarih date default current_date) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare v numeric;
begin
  if p_para = 'EUR' then return 1; end if;
  select eur_karsiligi into v from kurlar where para = p_para and tarih <= p_tarih
  order by tarih desc, olusturma desc limit 1;
  if v is null then
    raise exception 'DURDU: % kuru yok. Önce kur girin (1 EUR = kaç %)', p_para, p_para;
  end if;
  return v;
end $$;

-- ---------- Görünümler (security_invoker: okuyanın yetkisiyle çalışır) ----------
create view urun_maliyetleri with (security_invoker = true) as
select u.id as urun_id,
       round(sum(p.adet * p.birim_maliyet_eur) / nullif(sum(p.adet), 0), 4) as ortalama_maliyet_eur,
       (array_agg(p.birim_maliyet_eur order by p.tarih desc, p.kod desc))[1] as son_parti_maliyet_eur,
       coalesce(sum(p.adet), 0) as toplam_alinan
from urunler u left join partiler p on p.urun_id = u.id
group by u.id;

create view stok_durumu with (security_invoker = true) as
select u.id as urun_id, u.kod, u.ad_tr, u.ad_sq, u.kategori_id, u.aktif, u.min_stok, u.liste_fiyat_eur,
       coalesce(sum(h.depo_degisim), 0)::int as depo,
       coalesce(sum(h.konsinye_degisim), 0)::int as konsinye,
       (coalesce(sum(h.depo_degisim), 0) + coalesce(sum(h.konsinye_degisim), 0))::int as toplam,
       coalesce(sum(h.depo_degisim), 0) < u.min_stok as kritik,
       m.ortalama_maliyet_eur,
       round((coalesce(sum(h.depo_degisim), 0) + coalesce(sum(h.konsinye_degisim), 0)) * coalesce(m.ortalama_maliyet_eur, 0), 2) as stok_maliyet_degeri_eur,
       round((coalesce(sum(h.depo_degisim), 0) + coalesce(sum(h.konsinye_degisim), 0)) * coalesce(u.liste_fiyat_eur, 0), 2) as stok_satis_degeri_eur,
       u.ana_gorsel_id is null as gorsel_eksik
from urunler u
left join stok_hareketleri h on h.urun_id = u.id
left join urun_maliyetleri m on m.urun_id = u.id
group by u.id, m.ortalama_maliyet_eur;

create view konsinye_durumu with (security_invoker = true) as
select h.musteri_id, h.urun_id, sum(h.konsinye_degisim)::int as adet
from stok_hareketleri h where h.musteri_id is not null and h.konsinye_degisim <> 0
group by h.musteri_id, h.urun_id
having sum(h.konsinye_degisim) <> 0;

create view satis_detay with (security_invoker = true) as
select s.id as satis_id, s.kod, s.tarih, date_trunc('month', s.tarih)::date as ay, s.musteri_id, s.kanal, s.tur,
       k.id as kalem_id, k.urun_id, k.adet, s.para, k.birim_fiyat,
       round(k.birim_fiyat / s.kur, 4) as birim_fiyat_eur,
       round(k.adet * k.birim_fiyat / s.kur, 2) as ciro_eur,
       round(k.adet * coalesce(k.birim_maliyet_eur, 0), 2) as maliyet_eur,
       round(k.adet * k.birim_fiyat / s.kur - k.adet * coalesce(k.birim_maliyet_eur, 0), 2) as kar_eur
from satislar s join satis_kalemleri k on k.satis_id = s.id
where s.durum = 'onayli';

create view aylik_karlilik with (security_invoker = true) as
select d.ay, d.urun_id, u.kod, u.ad_tr,
       sum(d.adet)::int as adet, sum(d.ciro_eur) as ciro_eur, sum(d.maliyet_eur) as maliyet_eur,
       sum(d.kar_eur) as kar_eur,
       round(sum(d.kar_eur) / nullif(sum(d.ciro_eur), 0), 4) as marj
from satis_detay d join urunler u on u.id = d.urun_id
group by d.ay, d.urun_id, u.kod, u.ad_tr;

create view aylik_ozet with (security_invoker = true) as
select ay, sum(adet)::int as adet, sum(ciro_eur) as ciro_eur, sum(maliyet_eur) as maliyet_eur,
       sum(kar_eur) as kar_eur, round(sum(kar_eur) / nullif(sum(ciro_eur), 0), 4) as marj
from satis_detay group by ay;

create view musteri_bakiyeleri with (security_invoker = true) as
with borc as (
  select musteri_id, sum(ciro_eur) as borc_eur from satis_detay where tur in ('veresiye', 'konsinye_satis') group by musteri_id
), odenen as (
  select musteri_id, sum(round(tutar / kur, 2)) as odenen_eur from tahsilatlar group by musteri_id
), kons as (
  select kd.musteri_id, sum(kd.adet)::int as konsinye_adet,
         sum(round(kd.adet * coalesce(u.liste_fiyat_eur, 0) * (1 - m.indirim_orani), 2)) as konsinye_deger_eur
  from konsinye_durumu kd join urunler u on u.id = kd.urun_id join musteriler m on m.id = kd.musteri_id
  group by kd.musteri_id
)
select m.id as musteri_id, m.kod, m.ad, m.tip, m.konsinye_limit_eur,
       coalesce(b.borc_eur, 0) - coalesce(o.odenen_eur, 0) as kalan_borc_eur,
       coalesce(k.konsinye_adet, 0) as konsinye_adet,
       coalesce(k.konsinye_deger_eur, 0) as konsinye_deger_eur,
       coalesce(b.borc_eur, 0) - coalesce(o.odenen_eur, 0) + coalesce(k.konsinye_deger_eur, 0) as risk_eur,
       case when m.konsinye_limit_eur > 0
            then round((coalesce(b.borc_eur, 0) - coalesce(o.odenen_eur, 0) + coalesce(k.konsinye_deger_eur, 0)) / m.konsinye_limit_eur, 4)
       end as limit_kullanimi
from musteriler m
left join borc b on b.musteri_id = m.id
left join odenen o on o.musteri_id = m.id
left join kons k on k.musteri_id = m.id;

create view kasa_bakiyeleri with (security_invoker = true) as
select para,
       sum(case when yon = 'giris' then tutar else -tutar end) as bakiye,
       round(sum(case when yon = 'giris' then tutar else -tutar end / kur), 2) as bakiye_eur_kayit_kuruyla
from kasa_hareketleri group by para;

-- ---------- Stok eksiye düşemez ----------
create or replace function stok_eksi_kontrol() returns trigger
language plpgsql security definer set search_path = public as $$
declare d int; k int; ad text;
begin
  select coalesce(sum(depo_degisim), 0) into d from stok_hareketleri where urun_id = new.urun_id;
  if d < 0 then
    select ad_tr into ad from urunler where id = new.urun_id;
    raise exception 'STOK YETERSİZ: % depoda % adet eksik kalır', ad, -d using errcode = 'P0001';
  end if;
  if new.musteri_id is not null then
    select coalesce(sum(konsinye_degisim), 0) into k from stok_hareketleri
    where urun_id = new.urun_id and musteri_id = new.musteri_id;
    if k < 0 then
      select ad_tr into ad from urunler where id = new.urun_id;
      raise exception 'KONSİNYE YETERSİZ: % bayide % adet eksik kalır', ad, -k using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create constraint trigger stok_eksi_olamaz after insert on stok_hareketleri
  deferrable initially immediate for each row execute function stok_eksi_kontrol();

-- ---------- Yardımcılar ----------
create or replace function ortalama_maliyet(p_urun uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(ortalama_maliyet_eur, 0) from urun_maliyetleri where urun_id = p_urun
$$;

create or replace function musteri_riski(p_musteri uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(risk_eur, 0) from musteri_bakiyeleri where musteri_id = p_musteri
$$;

create or replace function limit_kontrol(p_musteri uuid, p_ek_eur numeric, p_limit_onay boolean) returns void
language plpgsql stable security definer set search_path = public as $$
declare lim numeric; r numeric; ad text;
begin
  select konsinye_limit_eur, m.ad into lim, ad from musteriler m where id = p_musteri;
  r := musteri_riski(p_musteri) + p_ek_eur;
  if r > lim and not p_limit_onay then
    raise exception 'LİMİT AŞIMI: % riski % € olur, limit % €. Yönetici onayı gerekir', ad, round(r, 2), lim
      using errcode = 'P0002';
  end if;
end $$;

-- ---------- Satış onayı / iptali ----------
create or replace function satis_onayla(p_satis uuid, p_limit_onay boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s satislar; k record; mal numeric; toplam numeric := 0; toplam_eur numeric := 0;
begin
  perform yonetici_sart();
  select * into s from satislar where id = p_satis for update;
  if s.id is null then raise exception 'Satış bulunamadı'; end if;
  if s.durum <> 'taslak' then raise exception 'Satış zaten %', s.durum; end if;
  if not exists (select 1 from satis_kalemleri where satis_id = p_satis) then raise exception 'Satışta kalem yok'; end if;

  select sum(adet * birim_fiyat), sum(round(adet * birim_fiyat / s.kur, 2)) into toplam, toplam_eur
  from satis_kalemleri where satis_id = p_satis;

  if s.tur = 'veresiye' then
    perform limit_kontrol(s.musteri_id, toplam_eur, p_limit_onay);
  end if;

  for k in select sk.*, u.aktif, u.ad_tr from satis_kalemleri sk join urunler u on u.id = sk.urun_id where sk.satis_id = p_satis loop
    if not k.aktif then
      raise exception 'ÜRÜN AKTİF DEĞİL: % (görsel ve liste fiyatı olmadan satılamaz)', k.ad_tr;
    end if;
    mal := ortalama_maliyet(k.urun_id);
    update satis_kalemleri set birim_maliyet_eur = mal where id = k.id;
    if s.tur = 'konsinye_satis' then
      insert into stok_hareketleri (urun_id, tur, konsinye_degisim, musteri_id, birim_maliyet_eur, kaynak_tablo, kaynak_id, aciklama)
      values (k.urun_id, 'konsinye_satis', -k.adet, s.musteri_id, mal, 'satislar', s.id, s.kod);
    else
      insert into stok_hareketleri (urun_id, tur, depo_degisim, musteri_id, birim_maliyet_eur, kaynak_tablo, kaynak_id, aciklama)
      values (k.urun_id, 'satis', -k.adet, s.musteri_id, mal, 'satislar', s.id, s.kod);
    end if;
  end loop;

  if s.tur = 'pesin' then
    insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kaynak_id)
    values (s.tarih, 'giris', 'satis', toplam, s.para, s.kur, 'Satış ' || s.kod, 'satislar', s.id);
  end if;

  update satislar set durum = 'onayli', onay_zamani = now() where id = p_satis;
  update onay_kuyrugu set durum = 'onaylandi', karar_veren = auth.uid(), karar_zamani = now()
  where kaynak_tablo = 'satislar' and kaynak_id = p_satis and durum = 'beklemede';
  return jsonb_build_object('satis', s.kod, 'toplam', toplam, 'para', s.para, 'toplam_eur', toplam_eur);
end $$;

create or replace function satis_iptal(p_satis uuid, p_neden text) returns void
language plpgsql security definer set search_path = public as $$
declare s satislar; h record;
begin
  perform yonetici_sart();
  select * into s from satislar where id = p_satis for update;
  if s.durum = 'iptal' then raise exception 'Satış zaten iptal'; end if;
  if s.durum = 'onayli' then
    for h in select * from stok_hareketleri where kaynak_tablo = 'satislar' and kaynak_id = p_satis loop
      insert into stok_hareketleri (urun_id, tur, depo_degisim, konsinye_degisim, musteri_id, birim_maliyet_eur, kaynak_tablo, kaynak_id, aciklama)
      values (h.urun_id, case when h.tur = 'konsinye_satis' then 'konsinye_iade'::hareket_turu else 'musteri_iade'::hareket_turu end,
              -h.depo_degisim, -h.konsinye_degisim, h.musteri_id, h.birim_maliyet_eur, 'satislar', p_satis, 'İptal: ' || s.kod);
    end loop;
    insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kaynak_id)
    select current_date, 'cikis', 'duzeltme', tutar, para, kur, 'İptal: ' || s.kod, 'satislar', p_satis
    from kasa_hareketleri where kaynak_tablo = 'satislar' and kaynak_id = p_satis and yon = 'giris';
  end if;
  update satislar set durum = 'iptal', notlar = trim(notlar || ' | İPTAL: ' || coalesce(p_neden, '')) where id = p_satis;
  update onay_kuyrugu set durum = 'reddedildi', karar_veren = auth.uid(), karar_zamani = now(), karar_notu = coalesce(p_neden, '')
  where kaynak_tablo = 'satislar' and kaynak_id = p_satis and durum = 'beklemede';
end $$;

-- Tek adımda satış (ekranda yöneticinin "kaydet ve onayla" butonu, ajanlar taslakta bırakır)
-- p_kalemler: [{"urun_id": "...", "adet": 2, "birim_fiyat": 30}]
create or replace function satis_olustur(p_kalemler jsonb, p_tur satis_turu default 'pesin', p_kanal satis_kanali default 'magaza',
  p_musteri uuid default null, p_para para_birimi default 'EUR', p_tarih date default current_date,
  p_notlar text default '', p_olusturan text default '', p_onayla boolean default false, p_limit_onay boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid; e jsonb; kur numeric;
begin
  perform yonetici_sart();
  if jsonb_array_length(coalesce(p_kalemler, '[]')) = 0 then raise exception 'Satışta kalem yok'; end if;
  kur := kur_al(p_para, p_tarih);
  insert into satislar (tarih, musteri_id, kanal, tur, para, kur, notlar, olusturan)
  values (p_tarih, p_musteri, p_kanal, p_tur, p_para, kur, coalesce(p_notlar, ''), coalesce(p_olusturan, '')) returning id into sid;
  for e in select * from jsonb_array_elements(p_kalemler) loop
    insert into satis_kalemleri (satis_id, urun_id, adet, birim_fiyat)
    values (sid, (e->>'urun_id')::uuid, (e->>'adet')::int, (e->>'birim_fiyat')::numeric);
  end loop;
  if p_onayla then perform satis_onayla(sid, p_limit_onay); end if;
  return sid;
end $$;

-- ---------- Konsinye ----------
-- p_kalemler: [{"urun_id": "...", "adet": 5}]
create or replace function konsinye_gonder(p_musteri uuid, p_kalemler jsonb, p_limit_onay boolean default false, p_aciklama text default '') returns void
language plpgsql security definer set search_path = public as $$
declare e jsonb; deger numeric := 0; ind numeric;
begin
  perform yonetici_sart();
  select indirim_orani into ind from musteriler where id = p_musteri and tip = 'bayi';
  if ind is null then raise exception 'Konsinye sadece bayiye gönderilir'; end if;
  select coalesce(sum((x->>'adet')::int * coalesce(u.liste_fiyat_eur, 0) * (1 - ind)), 0) into deger
  from jsonb_array_elements(p_kalemler) x join urunler u on u.id = (x->>'urun_id')::uuid;
  perform limit_kontrol(p_musteri, deger, p_limit_onay);
  for e in select * from jsonb_array_elements(p_kalemler) loop
    insert into stok_hareketleri (urun_id, tur, depo_degisim, konsinye_degisim, musteri_id, kaynak_tablo, aciklama)
    values ((e->>'urun_id')::uuid, 'konsinye_cikis', -(e->>'adet')::int, (e->>'adet')::int, p_musteri, 'konsinye', coalesce(p_aciklama, ''));
  end loop;
end $$;

create or replace function konsinye_iade(p_musteri uuid, p_kalemler jsonb, p_aciklama text default '') returns void
language plpgsql security definer set search_path = public as $$
declare e jsonb;
begin
  perform yonetici_sart();
  for e in select * from jsonb_array_elements(p_kalemler) loop
    insert into stok_hareketleri (urun_id, tur, depo_degisim, konsinye_degisim, musteri_id, kaynak_tablo, aciklama)
    values ((e->>'urun_id')::uuid, 'konsinye_iade', (e->>'adet')::int, -(e->>'adet')::int, p_musteri, 'konsinye', coalesce(p_aciklama, ''));
  end loop;
end $$;

-- ---------- Tahsilat ----------
create or replace function tahsilat_ekle(p_musteri uuid, p_tutar numeric, p_para para_birimi default 'EUR',
  p_tarih date default current_date, p_aciklama text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare tid uuid; kur numeric; ad text;
begin
  perform yonetici_sart();
  kur := kur_al(p_para, p_tarih);
  select m.ad into ad from musteriler m where id = p_musteri;
  insert into tahsilatlar (musteri_id, tarih, tutar, para, kur, aciklama)
  values (p_musteri, p_tarih, p_tutar, p_para, kur, coalesce(p_aciklama, '')) returning id into tid;
  insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kaynak_id)
  values (p_tarih, 'giris', 'tahsilat', p_tutar, p_para, kur, 'Tahsilat: ' || ad, 'tahsilatlar', tid);
  return tid;
end $$;

-- ---------- Mal kabul (nakliye/gümrük/banka DEĞER PAYINA göre dağıtılır) ----------
-- Tek sipariş: p_siparis; karma sevkiyat: p_sevkiyat (içindeki tüm BEKLIYOR/YOLDA siparişler).
-- p_gelen: {"<kalem_id>": gelen_adet} — verilmeyen kalem tam geldi sayılır.
-- KDV maliyete eklenmez (iade/indirim konusu); ödendiyse kasaya yazılır.
create or replace function mal_kabul(p_siparis uuid default null, p_sevkiyat uuid default null, p_gelen jsonb default '{}'::jsonb,
  p_navlun_eur numeric default 0, p_gumruk_eur numeric default 0, p_kdv_eur numeric default 0, p_banka_eur numeric default 0,
  p_tarih date default current_date, p_masraflar_kasadan boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k record; toplam_deger numeric; masraf numeric; pay numeric; gelen int; mal_eur numeric;
        sonuc jsonb := '[]'::jsonb; pid uuid; pkod text; sv sevkiyatlar;
begin
  perform yonetici_sart();
  if (p_siparis is null) = (p_sevkiyat is null) then raise exception 'Sipariş YA DA sevkiyat verin'; end if;
  if least(p_navlun_eur, p_gumruk_eur, p_kdv_eur, p_banka_eur) < 0 then raise exception 'Masraf eksi olamaz'; end if;

  drop table if exists _kalem;
  create temp table _kalem on commit drop as
  select sk.*, s.kod as siparis_kodu, round(sk.adet * sk.birim_fiyat / sk.kur, 4) as deger_eur
  from satin_alma_kalemleri sk join satin_alma_siparisleri s on s.id = sk.siparis_id
  where s.durum in ('BEKLIYOR', 'YOLDA')
    and (s.id = p_siparis or s.sevkiyat_id = p_sevkiyat);
  if not exists (select 1 from _kalem) then raise exception 'Kabul edilecek açık sipariş yok'; end if;

  select sum(deger_eur) into toplam_deger from _kalem;
  masraf := p_navlun_eur + p_gumruk_eur + p_banka_eur;

  for k in select * from _kalem order by siparis_kodu, id loop
    gelen := coalesce((p_gelen ->> k.id::text)::int, k.adet);
    if gelen < 0 or gelen > k.adet then raise exception 'Gelen adet 0 ile % arasında olmalı (%)', k.adet, k.siparis_kodu; end if;
    update satin_alma_kalemleri set gelen_adet = gelen where id = k.id;
    if gelen = 0 then continue; end if;
    pay := case when toplam_deger > 0 then k.deger_eur / toplam_deger else 0 end;
    -- Eksik gelen mal da ödendiği için birim maliyet gelen adede bölünür
    mal_eur := k.deger_eur / gelen;
    insert into partiler (urun_id, kalem_id, sevkiyat_id, tarih, adet, birim_mal_eur, birim_masraf_eur, aciklama)
    values (k.urun_id, k.id, p_sevkiyat, p_tarih, gelen, round(mal_eur, 4), round(masraf * pay / gelen, 4), k.siparis_kodu)
    returning id, kod into pid, pkod;
    insert into stok_hareketleri (urun_id, tur, depo_degisim, birim_maliyet_eur, kaynak_tablo, kaynak_id, aciklama)
    values (k.urun_id, 'giris', gelen, round(mal_eur + masraf * pay / gelen, 4), 'partiler', pid, pkod);
    sonuc := sonuc || jsonb_build_object('parti', pkod, 'urun_id', k.urun_id, 'siparis', k.siparis_kodu,
      'siparis_adet', k.adet, 'gelen', gelen, 'birim_mal_eur', round(mal_eur, 4),
      'birim_masraf_eur', round(masraf * pay / gelen, 4), 'birim_maliyet_eur', round(mal_eur + masraf * pay / gelen, 4),
      'onhesap_birim_eur', k.onhesap_birim_eur);
  end loop;

  update satin_alma_siparisleri set durum = 'GELDI'
  where id in (select distinct siparis_id from _kalem);
  if p_sevkiyat is not null then
    update sevkiyatlar set durum = 'GELDI', gelis_tarihi = p_tarih, navlun_eur = p_navlun_eur, gumruk_eur = p_gumruk_eur,
      kdv_eur = p_kdv_eur, banka_eur = p_banka_eur where id = p_sevkiyat returning * into sv;
  end if;

  if p_masraflar_kasadan then
    insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, aciklama, kaynak_tablo, kaynak_id)
    select p_tarih, 'cikis', kat, tutar, 'EUR', ad || ' — ' || coalesce(sv.kod, (select kod from satin_alma_siparisleri where id = p_siparis)),
           'mal_kabul', coalesce(p_sevkiyat, p_siparis)
    from (values ('nakliye', p_navlun_eur, 'Nakliye'), ('gumruk', p_gumruk_eur, 'Gümrük'), ('gumruk', p_kdv_eur, 'İthalat KDV'),
                 ('gider', p_banka_eur, 'Banka masrafı')) v(kat, tutar, ad)
    where tutar > 0;
  end if;
  return jsonb_build_object('partiler', sonuc, 'masraf_eur', masraf, 'kdv_eur', p_kdv_eur);
end $$;

-- Hızlı alım: "20 adet aldım, 4 € + 30 € nakliye" — sipariş açar ve aynı anda kabul eder
create or replace function hizli_alim(p_tedarikci uuid, p_urun uuid, p_adet int, p_birim_fiyat numeric, p_para para_birimi default 'EUR',
  p_masraf_eur numeric default 0, p_tarih date default current_date, p_mal_kasadan boolean default true, p_notlar text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare sid uuid; kur numeric; r jsonb; skod text;
begin
  perform yonetici_sart();
  kur := kur_al(p_para, p_tarih);
  insert into satin_alma_siparisleri (tedarikci_id, tarih, notlar) values (p_tedarikci, p_tarih, coalesce(p_notlar, ''))
  returning id, kod into sid, skod;
  insert into satin_alma_kalemleri (siparis_id, urun_id, adet, birim_fiyat, para, kur) values (sid, p_urun, p_adet, p_birim_fiyat, p_para, kur);
  if p_mal_kasadan then
    insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kaynak_id)
    values (p_tarih, 'cikis', 'alim', round(p_adet * p_birim_fiyat, 2), p_para, kur, 'Mal alımı ' || skod, 'satin_alma_siparisleri', sid);
  end if;
  r := mal_kabul(p_siparis := sid, p_navlun_eur := p_masraf_eur, p_tarih := p_tarih);
  return r || jsonb_build_object('siparis', skod);
end $$;

-- Açılış stoğu / maliyetli manuel giriş (siparişsiz)
create or replace function acilis_stogu(p_urun uuid, p_adet int, p_birim_maliyet_eur numeric, p_aciklama text default 'Açılış stoğu',
  p_tarih date default current_date) returns text
language plpgsql security definer set search_path = public as $$
declare pid uuid; pkod text;
begin
  perform yonetici_sart();
  insert into partiler (urun_id, tarih, adet, birim_mal_eur, aciklama) values (p_urun, p_tarih, p_adet, p_birim_maliyet_eur, p_aciklama)
  returning id, kod into pid, pkod;
  insert into stok_hareketleri (urun_id, tur, depo_degisim, birim_maliyet_eur, kaynak_tablo, kaynak_id, aciklama)
  values (p_urun, 'giris', p_adet, p_birim_maliyet_eur, 'partiler', pid, p_aciklama);
  return pkod;
end $$;

-- Sayım düzeltmesi: depodaki gerçek adet girilir, fark hareket olarak yazılır
create or replace function sayim_duzelt(p_urun uuid, p_sayilan int, p_aciklama text) returns int
language plpgsql security definer set search_path = public as $$
declare mevcut int; fark int;
begin
  perform yonetici_sart();
  if coalesce(trim(p_aciklama), '') = '' then raise exception 'Sayım düzeltmesinde açıklama zorunlu'; end if;
  select coalesce(sum(depo_degisim), 0) into mevcut from stok_hareketleri where urun_id = p_urun;
  fark := p_sayilan - mevcut;
  if fark <> 0 then
    insert into stok_hareketleri (urun_id, tur, depo_degisim, birim_maliyet_eur, kaynak_tablo, aciklama)
    values (p_urun, 'sayim', fark, ortalama_maliyet(p_urun), 'sayim', p_aciklama);
  end if;
  return fark;
end $$;

-- ---------- Onay kuyruğu kararı ----------
create or replace function onay_karar(p_id uuid, p_onay boolean, p_not text default '', p_limit_onay boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare q onay_kuyrugu;
begin
  perform yonetici_sart();
  select * into q from onay_kuyrugu where id = p_id for update;
  if q.durum <> 'beklemede' then raise exception 'Bu iş zaten %', q.durum; end if;
  if q.kaynak_tablo = 'satislar' then
    if p_onay then perform satis_onayla(q.kaynak_id, p_limit_onay); else perform satis_iptal(q.kaynak_id, p_not); end if;
  elsif q.kaynak_tablo = 'bayi_siparisleri' then
    if p_onay then perform bayi_siparis_onayla(q.kaynak_id, p_limit_onay); else perform bayi_siparis_reddet(q.kaynak_id, p_not); end if;
  end if;
  update onay_kuyrugu set durum = case when p_onay then 'onaylandi'::onay_durumu else 'reddedildi'::onay_durumu end,
    karar_veren = auth.uid(), karar_notu = coalesce(p_not, ''), karar_zamani = now()
  where id = p_id and durum = 'beklemede';
end $$;

-- =====================================================================
-- Bayi paneli: bayiler tablolara doğrudan erişemez; sadece bu fonksiyonlar.
-- Maliyet, tedarikçi ve diğer bayiler hiçbir çıktıda yoktur.
-- =====================================================================
create or replace function bayi_sart() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare m uuid;
begin
  m := benim_musterim();
  if m is null then raise exception 'YETKİ YOK: bayi hesabı değil' using errcode = '42501'; end if;
  return m;
end $$;

create or replace function bayi_katalog() returns table (
  urun_id uuid, kod text, ad_tr text, ad_sq text, aciklama_tr text, aciklama_sq text, kategori_tr text, kategori_sq text,
  liste_fiyat_eur numeric, bayi_fiyat_eur numeric, stok_durumu text, gorsel_yol text, uyumlu_modeller text)
language sql stable security definer set search_path = public as $$
  select u.id, u.kod, u.ad_tr, u.ad_sq, u.aciklama_tr, u.aciklama_sq, k.ad_tr, k.ad_sq,
         u.liste_fiyat_eur, round(u.liste_fiyat_eur * (1 - m.indirim_orani), 2),
         case when sd.depo <= 0 then 'yok' when sd.depo < greatest(sd.min_stok, 1) then 'az' else 'var' end,
         md.yol,
         (select string_agg(mm.marka || ' ' || mm.model, ', ' order by mm.marka, mm.model)
            from urun_uyumlari uu join motor_modelleri mm on mm.id = uu.model_id where uu.urun_id = u.id)
  from urunler u
  join musteriler m on m.id = bayi_sart()
  left join kategoriler k on k.id = u.kategori_id
  left join stok_durumu sd on sd.urun_id = u.id
  left join medya md on md.id = u.ana_gorsel_id
  where u.aktif
  order by k.sira nulls last, u.ad_tr
$$;

create or replace function bayi_bakiyem() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'musteri', jsonb_build_object('kod', m.kod, 'ad', m.ad, 'indirim_orani', m.indirim_orani, 'limit_eur', m.konsinye_limit_eur, 'vade_gun', m.vade_gun),
    'kalan_borc_eur', b.kalan_borc_eur, 'konsinye_adet', b.konsinye_adet, 'konsinye_deger_eur', b.konsinye_deger_eur,
    'risk_eur', b.risk_eur, 'limit_kullanimi', b.limit_kullanimi,
    'konsinyedeki_mallar', coalesce((select jsonb_agg(jsonb_build_object('kod', u.kod, 'ad_tr', u.ad_tr, 'ad_sq', u.ad_sq, 'adet', kd.adet,
        'bayi_fiyat_eur', round(u.liste_fiyat_eur * (1 - m.indirim_orani), 2)) order by u.ad_tr)
        from konsinye_durumu kd join urunler u on u.id = kd.urun_id where kd.musteri_id = m.id), '[]'::jsonb),
    'tahsilatlar', coalesce((select jsonb_agg(jsonb_build_object('tarih', t.tarih, 'tutar', t.tutar, 'para', t.para, 'aciklama', t.aciklama) order by t.tarih desc)
        from tahsilatlar t where t.musteri_id = m.id), '[]'::jsonb),
    'satislar', coalesce((select jsonb_agg(jsonb_build_object('kod', x.kod, 'tarih', x.tarih, 'tur', x.tur, 'tutar_eur', x.tutar) order by x.tarih desc)
        from (select s.kod, s.tarih, s.tur, sum(d.ciro_eur) tutar from satislar s join satis_detay d on d.satis_id = s.id
              where s.musteri_id = m.id group by s.kod, s.tarih, s.tur) x), '[]'::jsonb))
  from musteriler m join musteri_bakiyeleri b on b.musteri_id = m.id
  where m.id = bayi_sart()
$$;

create or replace function bayi_siparislerim() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', bs.id, 'kod', bs.kod, 'tarih', bs.tarih, 'tur', bs.tur, 'durum', bs.durum,
    'notlar', bs.notlar, 'yonetici_notu', bs.yonetici_notu,
    'kalemler', (select jsonb_agg(jsonb_build_object('kod', u.kod, 'ad_tr', u.ad_tr, 'ad_sq', u.ad_sq, 'adet', k.adet, 'birim_fiyat_eur', k.birim_fiyat_eur))
                 from bayi_siparis_kalemleri k join urunler u on u.id = k.urun_id where k.siparis_id = bs.id),
    'toplam_eur', (select sum(adet * birim_fiyat_eur) from bayi_siparis_kalemleri where siparis_id = bs.id))
    order by bs.tarih desc), '[]'::jsonb)
  from bayi_siparisleri bs where bs.musteri_id = bayi_sart()
$$;

-- p_kalemler: [{"urun_id": "...", "adet": 3}] — fiyatı bayi belirleyemez, sistem hesaplar
create or replace function bayi_siparis_ver(p_kalemler jsonb, p_tur text default 'konsinye', p_notlar text default '') returns text
language plpgsql security definer set search_path = public as $$
declare m musteriler; sid uuid; skod text; e jsonb; u urunler;
begin
  select * into m from musteriler where id = bayi_sart();
  if jsonb_array_length(coalesce(p_kalemler, '[]')) = 0 then raise exception 'Sepet boş'; end if;
  if p_tur not in ('konsinye', 'pesin', 'veresiye') then raise exception 'Geçersiz sipariş türü'; end if;
  insert into bayi_siparisleri (musteri_id, tur, notlar) values (m.id, p_tur, left(coalesce(p_notlar, ''), 500)) returning id, kod into sid, skod;
  for e in select * from jsonb_array_elements(p_kalemler) loop
    select * into u from urunler where id = (e->>'urun_id')::uuid and aktif;
    if u.id is null then raise exception 'Ürün satışta değil'; end if;
    if (e->>'adet')::int <= 0 or (e->>'adet')::int > 1000 then raise exception 'Adet geçersiz'; end if;
    insert into bayi_siparis_kalemleri (siparis_id, urun_id, adet, birim_fiyat_eur)
    values (sid, u.id, (e->>'adet')::int, round(u.liste_fiyat_eur * (1 - m.indirim_orani), 2));
  end loop;
  insert into onay_kuyrugu (tur, baslik, ozet, kaynak_tablo, kaynak_id, departman, olusturan)
  values ('bayi_siparisi', 'Bayi siparişi ' || skod || ' — ' || m.ad,
          (select string_agg(k.adet || ' × ' || x.ad_tr, ', ') from bayi_siparis_kalemleri k join urunler x on x.id = k.urun_id where k.siparis_id = sid),
          'bayi_siparisleri', sid, 'satis', 'bayi:' || m.kod);
  return skod;
end $$;

create or replace function bayi_siparis_onayla(p_id uuid, p_limit_onay boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare bs bayi_siparisleri; kal jsonb; sid uuid;
begin
  perform yonetici_sart();
  select * into bs from bayi_siparisleri where id = p_id for update;
  if bs.durum <> 'beklemede' then raise exception 'Sipariş zaten %', bs.durum; end if;
  if bs.tur = 'konsinye' then
    select jsonb_agg(jsonb_build_object('urun_id', urun_id, 'adet', adet)) into kal from bayi_siparis_kalemleri where siparis_id = p_id;
    perform konsinye_gonder(bs.musteri_id, kal, p_limit_onay, bs.kod);
  else
    select jsonb_agg(jsonb_build_object('urun_id', urun_id, 'adet', adet, 'birim_fiyat', birim_fiyat_eur)) into kal
    from bayi_siparis_kalemleri where siparis_id = p_id;
    sid := satis_olustur(kal, bs.tur::satis_turu, 'bayi', bs.musteri_id, 'EUR', current_date, bs.kod, 'bayi_paneli', true, p_limit_onay);
  end if;
  update bayi_siparisleri set durum = 'onaylandi', satis_id = sid where id = p_id;
  update onay_kuyrugu set durum = 'onaylandi', karar_veren = auth.uid(), karar_zamani = now()
  where kaynak_tablo = 'bayi_siparisleri' and kaynak_id = p_id and durum = 'beklemede';
end $$;

create or replace function bayi_siparis_reddet(p_id uuid, p_not text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform yonetici_sart();
  update bayi_siparisleri set durum = 'reddedildi', yonetici_notu = coalesce(p_not, '') where id = p_id and durum = 'beklemede';
  update onay_kuyrugu set durum = 'reddedildi', karar_veren = auth.uid(), karar_zamani = now(), karar_notu = coalesce(p_not, '')
  where kaynak_tablo = 'bayi_siparisleri' and kaynak_id = p_id and durum = 'beklemede';
end $$;

-- Anonim kullanıcı hiçbir tabloya/görünüme/fonksiyona erişemez (Supabase varsayılan izinleri dahil)
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke execute on functions from anon, public;
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated, service_role;
grant select on all tables in schema public to authenticated, service_role;
