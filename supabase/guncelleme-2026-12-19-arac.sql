-- CEX Moto: araç elemanı + araç kasası + araçtan tahsilat (tek seferde)

alter type rol add value if not exists 'arac';

create or replace function arac_yetkili_mi() returns boolean
language sql stable security definer set search_path = public as $$
  select yonetici_mi() or coalesce(benim_rolum()::text = 'arac', false)
$$;

create or replace function arac_gorur_mu() returns boolean
language sql stable security definer set search_path = public as $$
  select personel_mi() or coalesce(benim_rolum()::text = 'arac', false)
$$;

create or replace function arac_yetki_sart() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not arac_yetkili_mi() then
    raise exception 'YETKİ YOK: bu işlemi sadece yönetici veya araç elemanı yapabilir' using errcode = '42501';
  end if;
end $$;

create or replace function yonetici_sart() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if yonetici_mi() then return; end if;
  if coalesce(current_setting('moto.arac_islem', true), '') = coalesce(auth.uid()::text, '-')
     and benim_rolum()::text = 'arac' then
    return;
  end if;
  raise exception 'YETKİ YOK: bu işlemi sadece yönetici yapabilir' using errcode = '42501';
end $$;

create or replace function arac_islem_ac() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform arac_yetki_sart();
  perform set_config('moto.arac_islem', coalesce(auth.uid()::text, ''), true);
end $$;

create or replace function arac_islem_kapat() returns void
language sql security definer set search_path = public as $$
  select set_config('moto.arac_islem', '', true);
$$;

revoke execute on function arac_islem_ac from public, anon, authenticated;
revoke execute on function arac_islem_kapat from public, anon, authenticated;
revoke execute on function arac_yeterli_mi from public, anon, authenticated;
revoke execute on function arac_dus from public, anon, authenticated;

create or replace function arac_stok_listesi() returns table (
  urun_id uuid, kod text, ad_tr text, aktif boolean, depo int, arac int, depoda_kalan int)
language sql stable security definer set search_path = public as $$
  select a.urun_id, a.kod::text, a.ad_tr::text, a.aktif, a.depo::int, a.arac::int, a.depoda_kalan::int
  from arac_stogu a
  where (a.depo > 0 or a.arac > 0) and arac_gorur_mu()
  order by a.ad_tr
$$;
revoke execute on function arac_stok_listesi from public, anon;
grant execute on function arac_stok_listesi to authenticated, service_role;

create or replace function arac_musteri_listesi() returns table (id uuid, ad text, tip text)
language sql stable security definer set search_path = public as $$
  select m.id, m.ad::text, m.tip::text from musteriler m
  where m.aktif and arac_gorur_mu()
  order by m.tip, m.ad
$$;
revoke execute on function arac_musteri_listesi from public, anon;
grant execute on function arac_musteri_listesi to authenticated, service_role;

create or replace function arac_fiyatlari() returns table (musteri_id uuid, urun_id uuid, fiyat_eur numeric)
language sql stable security definer set search_path = public as $$
  select null::uuid, a.urun_id, u.liste_fiyat_eur
  from arac_stogu a join urunler u on u.id = a.urun_id where a.arac > 0 and arac_gorur_mu()
  union all
  select m.id, a.urun_id, bayi_urun_fiyati(m.id, a.urun_id)
  from arac_stogu a cross join musteriler m where a.arac > 0 and m.tip = 'bayi' and m.aktif and arac_gorur_mu()
$$;
revoke execute on function arac_fiyatlari from public, anon;
grant execute on function arac_fiyatlari to authenticated, service_role;

create or replace function arac_hareket(p_tur text, p_kalemler jsonb, p_aciklama text default '') returns int
language plpgsql security definer set search_path = public as $$
declare e jsonb; u urunler; adet int; depo int; arac int; toplam int := 0;
begin
  perform arac_yetki_sart();
  if p_tur not in ('yukleme', 'bosaltma') then raise exception 'Geçersiz araç hareketi'; end if;
  if jsonb_typeof(p_kalemler) <> 'array' or jsonb_array_length(p_kalemler) = 0 then raise exception 'En az bir ürün seçin'; end if;
  for e in select * from jsonb_array_elements(p_kalemler) loop
    select * into u from urunler where id = (e->>'urun_id')::uuid;
    if u.id is null then raise exception 'Ürün bulunamadı'; end if;
    adet := (e->>'adet')::int;
    if adet is null or adet < 1 or adet > 10000 then raise exception 'Adet geçersiz: %', u.ad_tr; end if;
    perform pg_advisory_xact_lock(hashtext('arac:' || u.id::text));
    select coalesce(sum(depo_degisim), 0) into depo from stok_hareketleri where urun_id = u.id;
    select coalesce(sum(degisim), 0) into arac from arac_stok_hareketleri where urun_id = u.id;
    if p_tur = 'yukleme' and arac + adet > depo then
      raise exception 'Depoda yeterli yok: % (depoda %, araçta zaten %)', u.ad_tr, depo, arac;
    end if;
    if p_tur = 'bosaltma' and adet > arac then
      raise exception 'Araçta o kadar yok: % (araçta %)', u.ad_tr, arac;
    end if;
    insert into arac_stok_hareketleri (urun_id, tur, degisim, aciklama)
    values (u.id, p_tur, case when p_tur = 'yukleme' then adet else -adet end, left(coalesce(p_aciklama, ''), 300));
    toplam := toplam + adet;
  end loop;
  return toplam;
end $$;
revoke execute on function arac_hareket from public, anon;
grant execute on function arac_hareket to authenticated, service_role;

create or replace function arac_satis(p_kalemler jsonb, p_tur satis_turu default 'pesin', p_musteri uuid default null,
  p_notlar text default '', p_olusturan text default '', p_limit_onay boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare sid uuid; skod text;
begin
  perform arac_islem_ac();
  if not yonetici_mi() then p_limit_onay := false; end if; -- limiti sadece yönetici geçer
  if p_tur not in ('pesin', 'veresiye') then raise exception 'Araçtan satış peşin veya veresiye olur'; end if;
  if p_tur = 'veresiye' and p_musteri is null then raise exception 'Veresiye satışta müşteri seçilmeli'; end if;
  if exists (select 1 from jsonb_array_elements(p_kalemler) x where coalesce((x->>'birim_fiyat')::numeric, -1) < 0) then
    raise exception 'Her ürünün satış fiyatını yazın';
  end if;
  perform arac_yeterli_mi(p_kalemler);
  sid := satis_olustur(p_kalemler, p_tur, 'arac'::satis_kanali, p_musteri, 'EUR', current_date,
                       coalesce(p_notlar, ''), coalesce(p_olusturan, ''), true, p_limit_onay);
  select kod into skod from satislar where id = sid;
  perform arac_dus(p_kalemler, 'Satış ' || skod);
  perform arac_islem_kapat();
  return skod;
end $$;
revoke execute on function arac_satis from public, anon;
grant execute on function arac_satis to authenticated, service_role;

create or replace function arac_konsinye(p_musteri uuid, p_kalemler jsonb, p_limit_onay boolean default false, p_aciklama text default '') returns void
language plpgsql security definer set search_path = public as $$
declare ad text;
begin
  perform arac_islem_ac();
  if not yonetici_mi() then p_limit_onay := false; end if;
  select m.ad into ad from musteriler m where m.id = p_musteri;
  perform arac_yeterli_mi(p_kalemler);
  perform konsinye_gonder(p_musteri, p_kalemler, p_limit_onay, coalesce(nullif(p_aciklama, ''), 'Araçtan'));
  perform arac_dus(p_kalemler, 'Konsinye: ' || coalesce(ad, ''));
  perform arac_islem_kapat();
end $$;
revoke execute on function arac_konsinye from public, anon;
grant execute on function arac_konsinye to authenticated, service_role;

create table if not exists arac_kasa_hareketleri (
  id bigserial primary key,
  tarih timestamptz not null default now(),
  yon kasa_yonu not null,
  tur text not null check (tur in ('satis', 'teslim', 'iptal', 'duzeltme')),
  tutar numeric(12,2) not null check (tutar > 0),
  aciklama text not null default '',
  kaynak_tablo text,
  kaynak_id uuid,
  kullanici uuid default auth.uid()
);
create index if not exists arac_kasa_hareketleri_kaynak on arac_kasa_hareketleri (kaynak_tablo, kaynak_id);

alter table arac_kasa_hareketleri enable row level security;
drop policy if exists yonetici_okur on arac_kasa_hareketleri;
drop policy if exists ortak_okur on arac_kasa_hareketleri;
create policy yonetici_okur on arac_kasa_hareketleri for select to authenticated using (yonetici_mi());
create policy ortak_okur on arac_kasa_hareketleri for select to authenticated using (benim_rolum() = 'ortak');
grant select on arac_kasa_hareketleri to authenticated;
grant select, insert on arac_kasa_hareketleri to service_role;
revoke all on arac_kasa_hareketleri from anon;
drop trigger if exists arac_kasa_hareketleri_kayit on arac_kasa_hareketleri;
create trigger arac_kasa_hareketleri_kayit after insert or update or delete on arac_kasa_hareketleri for each row execute function islem_kaydet();
drop trigger if exists arac_kasa_hareketleri_silme_yasak on arac_kasa_hareketleri;
create trigger arac_kasa_hareketleri_silme_yasak before delete on arac_kasa_hareketleri for each row execute function silme_yasak();

create or replace function arac_kasa_bakiye_al() returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(case when yon = 'giris' then tutar else -tutar end), 0) from arac_kasa_hareketleri
$$;
revoke execute on function arac_kasa_bakiye_al from public, anon, authenticated;

create or replace function arac_kasa_cikis_kontrol() returns trigger
language plpgsql security definer set search_path = public as $$
declare b numeric;
begin
  if new.yon = 'cikis' then
    perform pg_advisory_xact_lock(hashtext('arac_kasa'));
    b := arac_kasa_bakiye_al();
    if b < new.tutar then
      raise exception 'Araç kasasında yeterli para yok. Araç kasasındaki: % €, istenen: % €. İşlem yapılmadı.', round(b, 2), round(new.tutar, 2);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists arac_kasa_cikis_kontrol on arac_kasa_hareketleri;
create trigger arac_kasa_cikis_kontrol before insert on arac_kasa_hareketleri for each row execute function arac_kasa_cikis_kontrol();

alter table kasa_hareketleri drop constraint if exists kasa_hareketleri_kategori_check;
alter table kasa_hareketleri add constraint kasa_hareketleri_kategori_check check (kategori in
  ('satis', 'tahsilat', 'alim', 'nakliye', 'gumruk', 'gider', 'doviz', 'sermaye', 'duzeltme', 'diger', 'arac_teslim'));

create or replace function arac_kasa_ozet() returns table (bakiye_eur numeric, bugun_satis_eur numeric, son_teslim timestamptz)
language sql stable security definer set search_path = public as $$
  select arac_kasa_bakiye_al(),
         coalesce((select sum(tutar) from arac_kasa_hareketleri where tur = 'satis' and tarih >= date_trunc('day', now())), 0),
         (select max(tarih) from arac_kasa_hareketleri where tur = 'teslim')
  where arac_gorur_mu()
$$;
revoke execute on function arac_kasa_ozet from public, anon;
grant execute on function arac_kasa_ozet to authenticated, service_role;

create or replace function arac_kasa_defteri(p_adet int default 30) returns table (
  id bigint, tarih timestamptz, yon text, tur text, tutar numeric, aciklama text, bakiye numeric)
language sql stable security definer set search_path = public as $$
  select * from (
    select h.id, h.tarih, h.yon::text, h.tur, h.tutar, h.aciklama,
           sum(case when h.yon = 'giris' then h.tutar else -h.tutar end) over (order by h.tarih, h.id) as bakiye
    from arac_kasa_hareketleri h
  ) d where arac_gorur_mu()
  order by d.tarih desc, d.id desc limit least(greatest(coalesce(p_adet, 30), 1), 200)
$$;
revoke execute on function arac_kasa_defteri from public, anon;
grant execute on function arac_kasa_defteri to authenticated, service_role;

create or replace function arac_musteri_borclari() returns table (
  musteri_id uuid, ad text, tip text, kalan_borc_eur numeric, konsinye_adet int, konsinye_deger_eur numeric)
language sql stable security definer set search_path = public as $$
  select b.musteri_id, b.ad::text, b.tip::text, round(b.kalan_borc_eur, 2), b.konsinye_adet, round(b.konsinye_deger_eur, 2)
  from musteri_bakiyeleri b join musteriler m on m.id = b.musteri_id
  where m.aktif and not m.kargo and (abs(b.kalan_borc_eur) >= 0.01 or b.konsinye_adet > 0) and arac_gorur_mu()
  order by b.kalan_borc_eur desc, b.ad
$$;
revoke execute on function arac_musteri_borclari from public, anon;
grant execute on function arac_musteri_borclari to authenticated, service_role;

create or replace function arac_kasa_teslim(p_tutar numeric, p_aciklama text default '') returns numeric
language plpgsql security definer set search_path = public as $$
declare hid bigint;
begin
  perform pg_advisory_xact_lock(hashtext('arac_kasa'));
  if not yonetici_mi() then
    raise exception 'YETKİ YOK: teslimi ana kasayı tutan yönetici kaydeder' using errcode = '42501';
  end if;
  if p_tutar is null or p_tutar <= 0 then raise exception 'Teslim tutarı sıfırdan büyük olmalı'; end if;
  insert into arac_kasa_hareketleri (yon, tur, tutar, aciklama, kaynak_tablo)
  values ('cikis', 'teslim', round(p_tutar, 2), trim('Ana kasaya teslim ' || coalesce(p_aciklama, '')), 'kasa_hareketleri')
  returning id into hid;
  insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo)
  values (current_date, 'giris', 'arac_teslim', round(p_tutar, 2), 'EUR', 1, trim('Araç kasasından teslim ' || coalesce(p_aciklama, '')), 'arac_kasa_hareketleri');
  return arac_kasa_bakiye_al();
end $$;
revoke execute on function arac_kasa_teslim from public, anon;
grant execute on function arac_kasa_teslim to authenticated, service_role;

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
    -- Araçtan satışta fotoğraf / liste fiyatı şartı yok (fiyat elle yazılır)
    if not k.aktif and s.kanal::text <> 'arac' then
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

  if s.tur = 'pesin' and s.kanal::text = 'arac' then
    -- araçtan peşin satış: para araç kasasına girer (ana kasaya teslimle geçer)
    insert into arac_kasa_hareketleri (yon, tur, tutar, aciklama, kaynak_tablo, kaynak_id)
    values ('giris', 'satis', round(toplam / s.kur, 2), 'Satış ' || s.kod, 'satislar', s.id);
  elsif s.tur = 'pesin' then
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
declare s satislar; h record; ak numeric;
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
    -- araç kasasına girmiş para: araç kasasında hâlâ varsa oradan, teslim edildiyse ana kasadan geri çıkar
    select coalesce(sum(tutar), 0) into ak from arac_kasa_hareketleri
    where kaynak_tablo = 'satislar' and kaynak_id = p_satis and yon = 'giris';
    if ak > 0 then
      if arac_kasa_bakiye_al() >= ak then
        insert into arac_kasa_hareketleri (yon, tur, tutar, aciklama, kaynak_tablo, kaynak_id)
        values ('cikis', 'iptal', ak, 'İptal: ' || s.kod, 'satislar', p_satis);
      else
        insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kaynak_id)
        values (current_date, 'cikis', 'duzeltme', ak, 'EUR', 1, 'İptal (araç satışı, teslim edilmişti): ' || s.kod, 'satislar', p_satis);
      end if;
    end if;
  end if;
  update satislar set durum = 'iptal', notlar = trim(notlar || ' | İPTAL: ' || coalesce(p_neden, '')) where id = p_satis;
  update onay_kuyrugu set durum = 'reddedildi', karar_veren = auth.uid(), karar_zamani = now(), karar_notu = coalesce(p_neden, '')
  where kaynak_tablo = 'satislar' and kaynak_id = p_satis and durum = 'beklemede';
end $$;

create or replace function kasa_hareketi_ekle(p_yon kasa_yonu, p_kategori text, p_tutar numeric, p_para para_birimi default 'EUR',
  p_aciklama text default '', p_tarih date default current_date) returns uuid
language plpgsql security definer set search_path = public as $$
declare kid uuid;
begin
  perform yonetici_sart();
  if p_kategori in ('satis', 'tahsilat', 'alim', 'arac_teslim') then
    raise exception 'Satış, tahsilat, alım ve araç teslimi kendi ekranından girilir (stok ve bakiye bağlantısı için)';
  end if;
  if coalesce(trim(p_aciklama), '') = '' then raise exception 'Açıklama zorunlu'; end if;
  if p_tutar is null or p_tutar <= 0 then raise exception 'Tutar sıfırdan büyük olmalı'; end if;
  if p_yon = 'cikis' then perform kasa_yeterli_mi(p_para, p_tutar); end if;
  insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo)
  values (p_tarih, p_yon, p_kategori, p_tutar, p_para, kur_al(p_para, p_tarih), p_aciklama, 'elle') returning id into kid;
  return kid;
end $$;

alter table arac_kasa_hareketleri drop constraint if exists arac_kasa_hareketleri_tur_check;
alter table arac_kasa_hareketleri add constraint arac_kasa_hareketleri_tur_check
  check (tur in ('satis', 'tahsilat', 'teslim', 'iptal', 'duzeltme'));

create or replace function arac_tahsilat(p_musteri uuid, p_tutar numeric, p_aciklama text default '') returns numeric
language plpgsql security definer set search_path = public as $$
declare tid uuid; ad text; borc numeric; tutar numeric := round(coalesce(p_tutar, 0), 2);
begin
  perform arac_yetki_sart();
  select m.ad into ad from musteriler m where m.id = p_musteri and m.aktif and not m.kargo;
  if ad is null then raise exception 'Müşteri seçin'; end if;
  if tutar <= 0 then raise exception 'Tahsilat tutarı sıfırdan büyük olmalı'; end if;
  perform pg_advisory_xact_lock(hashtext('tahsilat:' || p_musteri::text));
  select coalesce(b.kalan_borc_eur, 0) into borc from musteri_bakiyeleri b where b.musteri_id = p_musteri;
  if tutar > round(coalesce(borc, 0), 2) then
    raise exception 'Tahsilat borçtan fazla: % borcu % €, yazılan % €', ad, round(coalesce(borc, 0), 2), tutar;
  end if;
  insert into tahsilatlar (musteri_id, tarih, tutar, para, kur, aciklama)
  values (p_musteri, current_date, tutar, 'EUR', 1, trim('Araçtan tahsilat ' || coalesce(p_aciklama, ''))) returning id into tid;
  insert into arac_kasa_hareketleri (yon, tur, tutar, aciklama, kaynak_tablo, kaynak_id)
  values ('giris', 'tahsilat', tutar, trim('Tahsilat: ' || ad || ' ' || coalesce(p_aciklama, '')), 'tahsilatlar', tid);
  return round(coalesce(borc, 0), 2) - tutar;
end $$;
revoke execute on function arac_tahsilat from public, anon;
grant execute on function arac_tahsilat to authenticated, service_role;

drop function if exists arac_kasa_ozet();
create or replace function arac_kasa_ozet() returns table (bakiye_eur numeric, bugun_satis_eur numeric, bugun_tahsilat_eur numeric, son_teslim timestamptz)
language sql stable security definer set search_path = public as $$
  select arac_kasa_bakiye_al(),
         coalesce((select sum(tutar) from arac_kasa_hareketleri where tur = 'satis' and tarih >= date_trunc('day', now())), 0),
         coalesce((select sum(tutar) from arac_kasa_hareketleri where tur = 'tahsilat' and tarih >= date_trunc('day', now())), 0),
         (select max(tarih) from arac_kasa_hareketleri where tur = 'teslim')
  where arac_gorur_mu()
$$;
revoke execute on function arac_kasa_ozet from public, anon;
grant execute on function arac_kasa_ozet to authenticated, service_role;
