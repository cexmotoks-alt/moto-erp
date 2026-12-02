-- =====================================================================
-- CEX Moto — 02.12.2026 güncellemesi (SQL Editor'e yapıştırıp Run)
--   1) Toptan fiyat, koli adedi, fiyatlı katalog kodu (migration 13)
--   2) Deneme kayıtlarını siler, kod numaralarını başa alır.
--      Yönetici girişi ve ayarlar kalır. Diğer kullanıcılar (deneme bayi) silinir.
-- Hata olursa HİÇBİR şey değişmez (tek işlem).
-- =====================================================================
begin;

-- =====================================================================
-- 13. Toptan fiyat, koli adedi ve fiyatlı katalog kodu
--   - Ürün kodu artık model numarası: 101, 102, ... (eski URN-xxxx kodlar olduğu gibi kalır)
--   - katalog_kodu = model no + '-' + toptan fiyat (euro-cent, 5 hane)
--       ör. kod 101, toptan 30,00 €  →  101-03000
--       toptan fiyat değişince katalog kodu kendiliğinden değişir; ürün kimliği (id, kod) değişmez
--   - Bayi fiyatı: toptan fiyat girilmişse odur; girilmemişse eski kural (liste × (1 − bayi indirimi))
-- Tekrar çalışsa zarar vermez.
-- =====================================================================

alter table urunler alter column kod set default ((100 + nextval('urun_kod_seq'))::text);

alter table urunler add column if not exists toptan_fiyat_eur numeric(12,2) check (toptan_fiyat_eur >= 0);
alter table urunler add column if not exists koli_adet int check (koli_adet > 0);
alter table urunler add column if not exists katalog_kodu text generated always as (
  case when toptan_fiyat_eur is null then kod
       else kod || '-' || lpad(round(toptan_fiyat_eur * 100)::bigint::text, greatest(5, length(round(toptan_fiyat_eur * 100)::bigint::text)), '0')
  end) stored;

-- Tek kural: bayinin ödeyeceği birim fiyat
create or replace function bayi_fiyati(p_toptan numeric, p_liste numeric, p_indirim numeric) returns numeric
language sql immutable as $$
  select coalesce(p_toptan, round(coalesce(p_liste, 0) * (1 - coalesce(p_indirim, 0)), 2))
$$;

-- Konsinyedeki malın değeri (limit hesabı) bayi fiyatıyla
create or replace view musteri_bakiyeleri with (security_invoker = true) as
with borc as (
  select musteri_id, sum(ciro_eur) as borc_eur from satis_detay where tur in ('veresiye', 'konsinye_satis') group by musteri_id
), odenen as (
  select musteri_id, sum(round(tutar / kur, 2)) as odenen_eur from tahsilatlar group by musteri_id
), kons as (
  select kd.musteri_id, sum(kd.adet)::int as konsinye_adet,
         sum(round(kd.adet * bayi_fiyati(u.toptan_fiyat_eur, u.liste_fiyat_eur, m.indirim_orani), 2)) as konsinye_deger_eur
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

create or replace function konsinye_gonder(p_musteri uuid, p_kalemler jsonb, p_limit_onay boolean default false, p_aciklama text default '') returns void
language plpgsql security definer set search_path = public as $$
declare e jsonb; deger numeric := 0; ind numeric;
begin
  perform yonetici_sart();
  select indirim_orani into ind from musteriler where id = p_musteri and tip = 'bayi';
  if ind is null then raise exception 'Konsinye sadece bayiye gönderilir'; end if;
  select coalesce(sum((x->>'adet')::int * bayi_fiyati(u.toptan_fiyat_eur, u.liste_fiyat_eur, ind)), 0) into deger
  from jsonb_array_elements(p_kalemler) x join urunler u on u.id = (x->>'urun_id')::uuid;
  perform limit_kontrol(p_musteri, deger, p_limit_onay);
  for e in select * from jsonb_array_elements(p_kalemler) loop
    insert into stok_hareketleri (urun_id, tur, depo_degisim, konsinye_degisim, musteri_id, kaynak_tablo, aciklama)
    values ((e->>'urun_id')::uuid, 'konsinye_cikis', -(e->>'adet')::int, (e->>'adet')::int, p_musteri, 'konsinye', coalesce(p_aciklama, ''));
  end loop;
end $$;

-- Bayi kataloğu: katalog kodu ve koli adedi eklendi (dönüş tipi değiştiği için önce silinir)
drop function if exists bayi_katalog();
create function bayi_katalog() returns table (
  urun_id uuid, kod text, ad_tr text, ad_sq text, aciklama_tr text, aciklama_sq text, kategori_tr text, kategori_sq text,
  liste_fiyat_eur numeric, bayi_fiyat_eur numeric, stok_durumu text, gorsel_yol text, uyumlu_modeller text, koli_adet int)
language sql stable security definer set search_path = public as $$
  select u.id, u.katalog_kodu, u.ad_tr, u.ad_sq, u.aciklama_tr, u.aciklama_sq, k.ad_tr, k.ad_sq,
         u.liste_fiyat_eur, bayi_fiyati(u.toptan_fiyat_eur, u.liste_fiyat_eur, m.indirim_orani),
         case when sd.depo <= 0 then 'yok' when sd.depo < greatest(sd.min_stok, 1) then 'az' else 'var' end,
         md.yol,
         (select string_agg(mm.marka || ' ' || mm.model, ', ' order by mm.marka, mm.model)
            from urun_uyumlari uu join motor_modelleri mm on mm.id = uu.model_id where uu.urun_id = u.id),
         u.koli_adet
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
    'konsinyedeki_mallar', coalesce((select jsonb_agg(jsonb_build_object('kod', u.katalog_kodu, 'ad_tr', u.ad_tr, 'ad_sq', u.ad_sq, 'adet', kd.adet,
        'bayi_fiyat_eur', bayi_fiyati(u.toptan_fiyat_eur, u.liste_fiyat_eur, m.indirim_orani)) order by u.ad_tr)
        from konsinye_durumu kd join urunler u on u.id = kd.urun_id where kd.musteri_id = m.id), '[]'::jsonb),
    'tahsilatlar', coalesce((select jsonb_agg(jsonb_build_object('tarih', t.tarih, 'tutar', t.tutar, 'para', t.para, 'aciklama', t.aciklama) order by t.tarih desc)
        from tahsilatlar t where t.musteri_id = m.id), '[]'::jsonb),
    'satislar', coalesce((select jsonb_agg(jsonb_build_object('kod', x.kod, 'tarih', x.tarih, 'tur', x.tur, 'tutar_eur', x.tutar) order by x.tarih desc)
        from (select s.kod, s.tarih, s.tur, sum(d.ciro_eur) tutar from satislar s join satis_detay d on d.satis_id = s.id
              where s.musteri_id = m.id group by s.kod, s.tarih, s.tur) x), '[]'::jsonb))
  from musteriler m join musteri_bakiyeleri b on b.musteri_id = m.id
  where m.id = bayi_sart()
$$;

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
    values (sid, u.id, (e->>'adet')::int, bayi_fiyati(u.toptan_fiyat_eur, u.liste_fiyat_eur, m.indirim_orani));
  end loop;
  insert into onay_kuyrugu (tur, baslik, ozet, kaynak_tablo, kaynak_id, departman, olusturan)
  values ('bayi_siparisi', 'Bayi siparişi ' || skod || ' — ' || m.ad,
          (select string_agg(k.adet || ' × ' || x.ad_tr, ', ') from bayi_siparis_kalemleri k join urunler x on x.id = k.urun_id where k.siparis_id = sid),
          'bayi_siparisleri', sid, 'satis', 'bayi:' || m.kod);
  return skod;
end $$;

revoke execute on function bayi_fiyati, bayi_katalog from public, anon;
grant execute on function bayi_fiyati, bayi_katalog to authenticated, service_role;

-- ---------- 2) Deneme verisini temizle ----------
delete from auth.users where id in (select id from profiller where rol is distinct from 'yonetici');
update profiller set musteri_id = null where rol = 'yonetici';
truncate onay_kuyrugu, ceviri_onerileri, kampanya_urunleri, kampanyalar, icerikler, ilanlar,
  bayi_siparis_kalemleri, bayi_siparisleri, bayi_urun_kurallari, bayi_kategori_kurallari,
  tahsilatlar, stok_hareketleri, satis_kalemleri, satislar, kasa_hareketleri, odemeler,
  partiler, satin_alma_kalemleri, satin_alma_siparisleri, sevkiyatlar, teklifler,
  tedarikci_notlari, tedarikci_puanlari, urun_uyumlari, medya, urunler, motor_modelleri,
  tedarikciler, kategoriler, kurlar;
delete from musteriler;
truncate islem_kaydi;
do $$ declare s text; begin
  for s in select sequencename from pg_sequences where schemaname = 'public' loop
    execute format('alter sequence public.%I restart with 1', s);
  end loop; end $$;

commit;

-- Kontrol: hepsi 0 olmalı
select (select count(*) from urunler) urun, (select count(*) from musteriler) musteri,
       (select count(*) from kasa_hareketleri) kasa, (select count(*) from onay_kuyrugu) onay;
