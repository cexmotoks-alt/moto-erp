-- =====================================================================
-- CEX Moto — 05.12.2026 güncellemesi: dükkan kasası ve barkod (SQL Editor'e yapıştırıp Run)
--   1) Yeni rol: dükkan çalışanı (kasiyer)                         (migration 14)
--   2) Ürüne "kutudaki barkod" alanı, barkodla satış, günlük liste  (migration 15)
-- Hiçbir kayıt silinmez/değişmez. Hata olursa HİÇBİR şey değişmez (tek işlem).
-- Tekrar çalışsa zarar vermez.
-- =====================================================================
begin;

-- >>> supabase/migrations/20261205000014_kasiyer_rolu.sql
-- =====================================================================
-- 14. Dükkan çalışanı rolü: "kasiyer"
--   Sadece dükkan kasası ekranını kullanır (barkod okut → peşin satış).
--   Tablolara doğrudan erişemez; maliyet, tedarikçi, kasa bakiyesi görmez.
--   (Enum değeri kendi dosyasında eklenir; aynı işlemde kullanılamadığı için.)
-- =====================================================================
alter type rol add value if not exists 'kasiyer';

-- >>> supabase/migrations/20261205000015_magaza_barkod.sql
-- =====================================================================
-- 15. Dükkan kasası ve barkod
--   - urunler.barkod: üreticinin kutudaki barkodu (varsa). Bizim etiketimiz ürün kodunu basar.
--   - magaza_urun_bul: okutulan barkod/kod → ürün, liste fiyatı, depo stoğu (maliyet YOK)
--   - magaza_satis: peşin, EUR, mağaza satışı; onay beklemeden kaydedilir (kullanıcı kararı 05.12.2026)
--       kasiyer liste fiyatından satar; farklı fiyatı sadece yönetici girer
--   - magaza_gunluk: o günün dükkan satışları (kasiyer kendi gününü görür, maliyet/kâr YOK)
-- Tekrar çalışsa zarar vermez.
-- =====================================================================

alter table urunler add column if not exists barkod text;
create unique index if not exists urunler_barkod_tekil on urunler (barkod) where barkod is not null;

create or replace function kasiyer_mi() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(benim_rolum()::text = 'kasiyer', false)
$$;

create or replace function magaza_sart() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not (yonetici_mi() or kasiyer_mi()) then
    raise exception 'YETKİ YOK: dükkan kasası sadece yönetici ve dükkan çalışanı içindir' using errcode = '42501';
  end if;
end $$;

-- ---------- Satış onayı: yetki kontrolü dışındaki iş tek yerde ----------
-- satis_onayla_ic dışarıya açık DEĞİL (grant yok); sadece güvenli fonksiyonlar içinden çağrılır.
create or replace function satis_onayla_ic(p_satis uuid, p_limit_onay boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s satislar; k record; mal numeric; toplam numeric := 0; toplam_eur numeric := 0;
begin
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
revoke execute on function satis_onayla_ic(uuid, boolean) from public, anon, authenticated;

create or replace function satis_onayla(p_satis uuid, p_limit_onay boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform yonetici_sart();
  return satis_onayla_ic(p_satis, p_limit_onay);
end $$;

-- ---------- Barkod / kod ile ürün bul ----------
-- Eşleşme sırası: üretici barkodu, ürün kodu (101), fiyatlı katalog kodu (101-03000). Büyük/küçük harf fark etmez.
create or replace function magaza_urun_bul(p_kod text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare x text := upper(trim(coalesce(p_kod, ''))); r jsonb;
begin
  perform magaza_sart();
  if x = '' then raise exception 'Barkod boş'; end if;
  select jsonb_build_object('urun_id', s.urun_id, 'kod', s.kod, 'ad_tr', s.ad_tr, 'ad_sq', s.ad_sq,
                            'fiyat_eur', s.liste_fiyat_eur, 'depo', s.depo, 'aktif', s.aktif)
    into r
  from urunler u join stok_durumu s on s.urun_id = u.id
  where upper(u.barkod) = x or upper(u.kod) = x or upper(u.katalog_kodu) = x
  order by (upper(u.barkod) = x) desc nulls last, (upper(u.kod) = x) desc
  limit 1;
  if r is null then raise exception 'ÜRÜN BULUNAMADI: "%" kodlu ürün yok', trim(p_kod); end if;
  return r;
end $$;

-- ---------- Dükkan satışı (peşin, EUR, onay beklemeden) ----------
-- p_kalemler: [{"urun_id": "...", "adet": 2}] · yönetici isterse "birim_fiyat" de verir (indirim vb.)
create or replace function magaza_satis(p_kalemler jsonb, p_notlar text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare sid uuid; e jsonb; u urunler; fiyat numeric; v_ad text; adet int;
begin
  perform magaza_sart();
  if jsonb_typeof(p_kalemler) <> 'array' or jsonb_array_length(p_kalemler) = 0 then raise exception 'Sepet boş'; end if;
  select nullif(p.ad, '') into v_ad from profiller p where p.id = auth.uid();
  insert into satislar (tarih, kanal, tur, para, kur, notlar, olusturan)
  values (current_date, 'magaza', 'pesin', 'EUR', 1, coalesce(p_notlar, ''),
          'Dükkan: ' || coalesce(v_ad, case when auth.role() = 'service_role' then 'ops' else 'dükkan' end))
  returning id into sid;
  for e in select * from jsonb_array_elements(p_kalemler) loop
    select * into u from urunler where id = (e->>'urun_id')::uuid;
    if u.id is null then raise exception 'ÜRÜN BULUNAMADI'; end if;
    adet := (e->>'adet')::int;
    if adet is null or adet <= 0 then raise exception 'Adet sıfırdan büyük olmalı: %', u.ad_tr; end if;
    if u.liste_fiyat_eur is null then raise exception 'FİYAT YOK: % için liste fiyatı girilmemiş', u.ad_tr; end if;
    fiyat := u.liste_fiyat_eur;
    if e ? 'birim_fiyat' and e->>'birim_fiyat' is not null and (e->>'birim_fiyat')::numeric <> u.liste_fiyat_eur then
      if not yonetici_mi() then
        raise exception 'YETKİ YOK: fiyatı sadece yönetici değiştirebilir (%)', u.ad_tr using errcode = '42501';
      end if;
      fiyat := (e->>'birim_fiyat')::numeric;
      if fiyat < 0 then raise exception 'Fiyat eksi olamaz'; end if;
    end if;
    insert into satis_kalemleri (satis_id, urun_id, adet, birim_fiyat) values (sid, u.id, adet, fiyat);
  end loop;
  return satis_onayla_ic(sid, false);
end $$;

-- ---------- Günün dükkan satışları (maliyet/kâr yok) ----------
create or replace function magaza_gunluk(p_tarih date default current_date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform magaza_sart();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'kod', s.kod, 'saat', to_char(s.olusturma at time zone 'Europe/Belgrade', 'HH24:MI'), 'durum', s.durum,
      'olusturan', s.olusturan,
      'toplam_eur', (select sum(k.adet * k.birim_fiyat) from satis_kalemleri k where k.satis_id = s.id),
      'kalemler', (select jsonb_agg(jsonb_build_object('ad', u.ad_tr, 'adet', k.adet, 'birim_fiyat', k.birim_fiyat) order by u.ad_tr)
                   from satis_kalemleri k join urunler u on u.id = k.urun_id where k.satis_id = s.id))
      order by s.olusturma desc)
    from satislar s
    where s.kanal = 'magaza' and s.tarih = p_tarih and s.durum <> 'taslak'
  ), '[]'::jsonb);
end $$;

revoke execute on function kasiyer_mi, magaza_sart, magaza_urun_bul, magaza_satis, magaza_gunluk from public, anon;
grant execute on function kasiyer_mi, magaza_sart, magaza_urun_bul, magaza_satis, magaza_gunluk to authenticated, service_role;

commit;
