-- =====================================================================
-- CEX Moto — 05.12.2026 güncellemesi: dükkan kasası, barkod, günlük/toplam kasa (SQL Editor'e yapıştırıp Run)
--   1) Yeni rol: dükkan çalışanı (kasiyer)                                    (migration 14)
--   2) Ürüne "kutudaki barkod" alanı, barkodla satış, günlük satış listesi     (migration 15)
--   3) İki kasa: günlük kasa (çekmece) + toplam kasa, gün sonu, kâr dağıtımı,
--      dükkan gideri                                                          (migration 16)
--   4) Standart bozuk para, gün içi harcama (fiş varsa), gizli fiş deposu            (migration 17)
-- Hiçbir kayıt silinmez/değişmez; mevcut kasa hareketleri toplam kasada kalır.
-- Hata olursa HİÇBİR şey değişmez (tek işlem). Tekrar çalışsa zarar vermez.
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

-- >>> supabase/migrations/20261205000016_gunluk_kasa.sql
-- =====================================================================
-- 16. İki kasa: günlük kasa (dükkan çekmecesi) + toplam kasa
--   - Tek stok (değişiklik yok). Para iki yerde durur:
--       gunluk = dükkan çekmecesi: dükkan satışları buraya girer, her gün sonunda sayılıp aktarılır
--       merkez = çekmece dışındaki şirket parası (alım, ödeme, bozdurma, elle hareket)
--     TOPLAM KASA = merkez + günlük (kasa_bakiyeleri eskisi gibi hepsini toplar; raporlar değişmez)
--   - Çıkış, paranın durduğu kasada bakiye yoksa reddedilir (çekmecedeki para merkezden harcanamaz).
--   - Gün sonu: çalışan/yönetici çekmeceyi sayar → fark varsa sayım farkı yazılır →
--     (sayılan − çekmecede bırakılan bozuk para) toplam kasanın merkez kısmına aktarılır.
--   - Çalışan gün sonunda beklenen tutarı görmez (kör sayım); farkı yönetici görür.
--   - Dükkan giderleri ve kâr dağıtımı her zaman TOPLAM kasadan (merkez) düşer; çalışan kasa hareketi giremez.
-- Tekrar çalışsa zarar vermez.
-- =====================================================================

alter table kasa_hareketleri add column if not exists kasa text not null default 'merkez';
do $$ begin
  alter table kasa_hareketleri add constraint kasa_hareketleri_kasa_check check (kasa in ('merkez', 'gunluk'));
exception when duplicate_object then null; end $$;
alter table kasa_hareketleri drop constraint if exists kasa_hareketleri_kategori_check;
alter table kasa_hareketleri add constraint kasa_hareketleri_kategori_check
  check (kategori in ('satis', 'tahsilat', 'alim', 'nakliye', 'gumruk', 'gider', 'doviz', 'sermaye', 'duzeltme', 'diger', 'aktarim', 'dukkan_gider', 'kar_dagitimi'));

create or replace function kasa_bakiye_al(p_para para_birimi, p_kasa text) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(case when yon = 'giris' then tutar else -tutar end), 0) from kasa_hareketleri where para = p_para and kasa = p_kasa
$$;

-- Her çıkış, paranın durduğu kasada bakiye ister
create or replace function kasa_cikis_kontrol() returns trigger
language plpgsql security definer set search_path = public as $$
declare b numeric; g numeric;
begin
  if new.yon = 'cikis' then
    perform pg_advisory_xact_lock(hashtext('kasa_bakiye'));
    b := kasa_bakiye_al(new.para, new.kasa);
    if b < new.tutar then
      if new.kasa = 'gunluk' then
        raise exception 'Kasada yeterli % yok (günlük kasa / dükkan çekmecesi). Çekmecede: % %, istenen: % %. İşlem yapılmadı.',
          new.para, round(b, 2), new.para, round(new.tutar, 2), new.para;
      end if;
      g := kasa_bakiye_al(new.para, 'gunluk');
      raise exception 'Kasada yeterli % yok. Kasadaki: % %, istenen: % %.% İşlem yapılmadı.',
        new.para, round(b, 2), new.para, round(new.tutar, 2), new.para,
        case when g > 0 then format(' (%s %s dükkan çekmecesinde; önce gün sonu yapın.)', round(g, 2), new.para) else '' end;
    end if;
  end if;
  return new;
end $$;

create or replace view kasa_bakiyeleri_ayrintili with (security_invoker = true) as
select kasa, para, sum(case when yon = 'giris' then tutar else -tutar end) as bakiye
from kasa_hareketleri group by kasa, para;
revoke all on kasa_bakiyeleri_ayrintili from anon;
grant select on kasa_bakiyeleri_ayrintili to authenticated, service_role;

create or replace view kasa_defteri with (security_invoker = true) as
select id, tarih, olusturma, kategori, aciklama, para, kur,
       case when yon = 'giris' then tutar end as giris,
       case when yon = 'cikis' then tutar end as cikis,
       sum(case when yon = 'giris' then tutar else -tutar end) over (partition by para order by tarih, olusturma, id) as bakiye,
       kasa
from kasa_hareketleri;

-- ---------- Elle kasa hareketi: her zaman toplam kasaya (merkez) yazar ----------
-- Yeni kategoriler: dukkan_gider (kira, elektrik, maaş…), kar_dagitimi (ortaklara dağıtılan kâr). İkisi de sadece çıkış.
create or replace function kasa_hareketi_ekle(p_yon kasa_yonu, p_kategori text, p_tutar numeric, p_para para_birimi default 'EUR',
  p_aciklama text default '', p_tarih date default current_date) returns uuid
language plpgsql security definer set search_path = public as $$
declare kid uuid;
begin
  perform yonetici_sart();
  if p_kategori in ('satis', 'tahsilat', 'alim') then
    raise exception 'Satış, tahsilat ve alım kendi ekranından girilir (stok ve bakiye bağlantısı için)';
  end if;
  if p_kategori = 'aktarim' then raise exception 'Kasalar arası aktarım gün sonu ekranından yapılır'; end if;
  if p_kategori in ('dukkan_gider', 'kar_dagitimi') and p_yon <> 'cikis' then
    raise exception 'Dükkan gideri ve kâr dağıtımı sadece çıkış olabilir';
  end if;
  if coalesce(trim(p_aciklama), '') = '' then raise exception 'Açıklama zorunlu'; end if;
  if p_tutar is null or p_tutar <= 0 then raise exception 'Tutar sıfırdan büyük olmalı'; end if;
  if p_yon = 'cikis' then perform kasa_yeterli_mi(p_para, p_tutar); end if;
  insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kasa)
  values (p_tarih, p_yon, p_kategori, p_tutar, p_para, kur_al(p_para, p_tarih), p_aciklama, 'elle', 'merkez') returning id into kid;
  return kid;
end $$;

-- ---------- Gün sonu kayıtları ----------
create sequence if not exists gun_sonu_kod_seq;
create table if not exists gun_sonlari (
  id uuid primary key default gen_random_uuid(),
  kod text not null unique default ('GNS-' || lpad(nextval('gun_sonu_kod_seq')::text, 4, '0')),
  tarih date not null default current_date,
  beklenen_eur numeric(12,2) not null,
  sayilan_eur numeric(12,2) not null check (sayilan_eur >= 0),
  fark_eur numeric(12,2) not null,
  birakilan_eur numeric(12,2) not null default 0 check (birakilan_eur >= 0),
  aktarilan_eur numeric(12,2) not null,
  yapan text not null default '',
  notlar text not null default '',
  olusturma timestamptz not null default now()
);
alter table gun_sonlari enable row level security;
drop policy if exists yonetici_hepsi on gun_sonlari;
drop policy if exists ortak_okur on gun_sonlari;
create policy yonetici_hepsi on gun_sonlari for all to authenticated using (yonetici_mi()) with check (yonetici_mi());
create policy ortak_okur on gun_sonlari for select to authenticated using (benim_rolum() = 'ortak');
grant select, insert, update, delete on gun_sonlari to authenticated, service_role;
grant usage, select on sequence gun_sonu_kod_seq to authenticated, service_role;
revoke all on gun_sonlari from anon;
drop trigger if exists gun_sonlari_kayit on gun_sonlari;
create trigger gun_sonlari_kayit after insert or update or delete on gun_sonlari for each row execute function islem_kaydet();
drop trigger if exists gun_sonlari_silme_yasak on gun_sonlari;
create trigger gun_sonlari_silme_yasak before delete on gun_sonlari for each row execute function silme_yasak();

-- Gün sonu: sayılan tutar girilir; fark yazılır; (sayılan − bırakılan) merkeze aktarılır. Sadece EUR.
create or replace function gun_sonu_yap(p_sayilan numeric, p_birakilan numeric default 0, p_notlar text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare bek numeric; fark numeric; akt numeric; v_ad text; gid uuid; gkod text;
begin
  perform magaza_sart();
  if p_sayilan is null or p_sayilan < 0 then raise exception 'Sayılan tutar eksi olamaz'; end if;
  p_birakilan := coalesce(p_birakilan, 0);
  if p_birakilan < 0 or p_birakilan > p_sayilan then raise exception 'Çekmecede bırakılan tutar 0 ile sayılan tutar arasında olmalı'; end if;
  perform pg_advisory_xact_lock(hashtext('kasa_bakiye'));
  bek := kasa_bakiye_al('EUR', 'gunluk');
  fark := round(p_sayilan - bek, 2);
  akt := round(p_sayilan - p_birakilan, 2);
  select nullif(p.ad, '') into v_ad from profiller p where p.id = auth.uid();
  insert into gun_sonlari (olusturma, beklenen_eur, sayilan_eur, fark_eur, birakilan_eur, aktarilan_eur, yapan, notlar)
  values (clock_timestamp(), bek, p_sayilan, fark, p_birakilan, akt, coalesce(v_ad, case when auth.role() = 'service_role' then 'ops' else '' end), coalesce(p_notlar, ''))
  returning id, kod into gid, gkod;
  if fark <> 0 then
    insert into kasa_hareketleri (yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kaynak_id, kasa)
    values (case when fark > 0 then 'giris'::kasa_yonu else 'cikis'::kasa_yonu end, 'duzeltme', abs(fark), 'EUR', 1,
            gkod || ' sayım farkı (' || case when fark > 0 then 'fazla' else 'eksik' end || ')', 'gun_sonlari', gid, 'gunluk');
  end if;
  if akt > 0 then
    insert into kasa_hareketleri (yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kaynak_id, kasa)
    values ('cikis', 'aktarim', akt, 'EUR', 1, gkod || ' günlük kasadan toplam kasaya', 'gun_sonlari', gid, 'gunluk'),
           ('giris', 'aktarim', akt, 'EUR', 1, gkod || ' günlük kasadan toplam kasaya', 'gun_sonlari', gid, 'merkez');
  end if;
  return jsonb_build_object('kod', gkod, 'aktarilan_eur', akt, 'birakilan_eur', p_birakilan,
                            'fark_eur', case when yonetici_mi() then fark end, 'beklenen_eur', case when yonetici_mi() then bek end);
end $$;

-- Yönetici çekmeceye bozuk para koyar (toplam kasadan günlük kasaya)
create or replace function gunluk_kasaya_koy(p_tutar numeric, p_aciklama text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  perform yonetici_sart();
  if p_tutar is null or p_tutar <= 0 then raise exception 'Tutar sıfırdan büyük olmalı'; end if;
  insert into kasa_hareketleri (yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kasa)
  values ('cikis', 'aktarim', p_tutar, 'EUR', 1, coalesce(nullif(trim(p_aciklama), ''), 'Çekmeceye bozuk para'), 'aktarim', 'merkez'),
         ('giris', 'aktarim', p_tutar, 'EUR', 1, coalesce(nullif(trim(p_aciklama), ''), 'Çekmeceye bozuk para'), 'aktarim', 'gunluk');
end $$;

-- ---------- Satış onayı: dükkan satışı günlük kasaya girer ----------
create or replace function satis_onayla_ic(p_satis uuid, p_limit_onay boolean default false, p_kasa text default 'merkez') returns jsonb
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
    insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kaynak_id, kasa)
    values (s.tarih, 'giris', 'satis', toplam, s.para, s.kur, 'Satış ' || s.kod, 'satislar', s.id, p_kasa);
  end if;

  update satislar set durum = 'onayli', onay_zamani = now() where id = p_satis;
  update onay_kuyrugu set durum = 'onaylandi', karar_veren = auth.uid(), karar_zamani = now()
  where kaynak_tablo = 'satislar' and kaynak_id = p_satis and durum = 'beklemede';
  return jsonb_build_object('satis', s.kod, 'toplam', toplam, 'para', s.para, 'toplam_eur', toplam_eur);
end $$;
drop function if exists satis_onayla_ic(uuid, boolean);
revoke execute on function satis_onayla_ic(uuid, boolean, text) from public, anon, authenticated;

-- magaza_satis: aynı, sadece son satır günlük kasaya yazar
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
  return satis_onayla_ic(sid, false, 'gunluk');
end $$;

-- İptal: para hangi kasadaysa oradan geri verilir.
-- Dükkan satışı, satıştan sonra gün sonu yapılmadıysa çekmeceden; yapıldıysa (para aktarıldı) toplam kasadan.
create or replace function satis_iptal(p_satis uuid, p_neden text) returns void
language plpgsql security definer set search_path = public as $$
declare s satislar; h record; kh record; hedef text;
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
    for kh in select * from kasa_hareketleri where kaynak_tablo = 'satislar' and kaynak_id = p_satis and yon = 'giris' loop
      hedef := kh.kasa;
      if kh.kasa = 'gunluk' and exists (select 1 from gun_sonlari g where g.olusturma >= kh.olusturma) then hedef := 'merkez'; end if;
      insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kaynak_id, kasa)
      values (current_date, 'cikis', 'duzeltme', kh.tutar, kh.para, kh.kur, 'İptal: ' || s.kod, 'satislar', p_satis, hedef);
    end loop;
  end if;
  update satislar set durum = 'iptal', notlar = trim(notlar || ' | İPTAL: ' || coalesce(p_neden, '')) where id = p_satis;
  update onay_kuyrugu set durum = 'reddedildi', karar_veren = auth.uid(), karar_zamani = now(), karar_notu = coalesce(p_neden, '')
  where kaynak_tablo = 'satislar' and kaynak_id = p_satis and durum = 'beklemede';
end $$;

revoke execute on function kasa_bakiye_al(para_birimi, text), gun_sonu_yap, gunluk_kasaya_koy from public, anon;
grant execute on function kasa_bakiye_al(para_birimi, text), gun_sonu_yap, gunluk_kasaya_koy to authenticated, service_role;

-- >>> supabase/migrations/20261205000017_bozuk_para_gunluk_gider.sql
-- =====================================================================
-- 17. Standart bozuk para ve gün içi fişli harcama (kullanıcı kararı 05.12.2026)
--   - Çekmecede bırakılan bozuk para STANDART bir tutardır (ayarlar.cekmece_bozuk_para).
--     Yönetici belirler; çalışan görür. Gün sonunda çalışan bu tutarı bırakır, kalanı aktarılır.
--     (Çalışan yine de çekmecede "olması gereken" toplamı görmez: kör sayım.)
--   - Gün içinde harcama çekmeceden (günlük kasa) yapılır. Fiş varsa fotoğrafı eklenir; fişi olmayan
--     giderde açıklama yeterli (kullanıcı kararı). Yönetici listede fişsizleri ayrıca görür.
--     Fişler gizli depoda ("fisler"): çalışan sadece yükler, sadece yönetici görür.
--   - Çekmecede para yetmezse çalışana tutar gösterilmeden reddedilir.
-- Tekrar çalışsa zarar vermez.
-- =====================================================================

insert into ayarlar (anahtar, deger, aciklama)
values ('cekmece_bozuk_para', '0', 'Gün sonunda dükkan çekmecesinde bırakılan standart bozuk para (€)')
on conflict (anahtar) do nothing;

create or replace function bozuk_para_al() returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select (deger #>> '{}')::numeric from ayarlar where anahtar = 'cekmece_bozuk_para'), 0)
$$;

create or replace function bozuk_para_ayarla(p_tutar numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform yonetici_sart();
  if p_tutar is null or p_tutar < 0 then raise exception 'Tutar eksi olamaz'; end if;
  insert into ayarlar (anahtar, deger, aciklama) values ('cekmece_bozuk_para', to_jsonb(round(p_tutar, 2)), 'Gün sonunda dükkan çekmecesinde bırakılan standart bozuk para (€)')
  on conflict (anahtar) do update set deger = excluded.deger;
end $$;

-- Kasa ekranının çalışana gösterebileceği ayarlar (bakiye YOK)
create or replace function magaza_ayarlari() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform magaza_sart();
  return jsonb_build_object('bozuk_para_eur', bozuk_para_al());
end $$;

-- Çıkış kontrolü: günlük kasada para yetmezse çalışana tutar gösterilmez
create or replace function kasa_cikis_kontrol() returns trigger
language plpgsql security definer set search_path = public as $$
declare b numeric; g numeric;
begin
  if new.yon = 'cikis' then
    perform pg_advisory_xact_lock(hashtext('kasa_bakiye'));
    b := kasa_bakiye_al(new.para, new.kasa);
    if b < new.tutar then
      if new.kasa = 'gunluk' then
        if yonetici_mi() then
          raise exception 'Kasada yeterli % yok (günlük kasa / dükkan çekmecesi). Çekmecede: % %, istenen: % %. İşlem yapılmadı.',
            new.para, round(b, 2), new.para, round(new.tutar, 2), new.para;
        end if;
        raise exception 'Çekmecede bu harcama için yeterli para görünmüyor. İşlem yapılmadı; yöneticiye haber verin.';
      end if;
      g := kasa_bakiye_al(new.para, 'gunluk');
      raise exception 'Kasada yeterli % yok. Kasadaki: % %, istenen: % %.% İşlem yapılmadı.',
        new.para, round(b, 2), new.para, round(new.tutar, 2), new.para,
        case when g > 0 then format(' (%s %s dükkan çekmecesinde; önce gün sonu yapın.)', round(g, 2), new.para) else '' end;
    end if;
  end if;
  return new;
end $$;

-- ---------- Gün sonu: bırakılan = standart bozuk para (çalışan değiştiremez) ----------
create or replace function gun_sonu_yap(p_sayilan numeric, p_birakilan numeric default null, p_notlar text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare bek numeric; fark numeric; akt numeric; v_ad text; gid uuid; gkod text; birak numeric;
begin
  perform magaza_sart();
  if p_sayilan is null or p_sayilan < 0 then raise exception 'Sayılan tutar eksi olamaz'; end if;
  if yonetici_mi() and p_birakilan is not null then
    birak := p_birakilan;
    if birak < 0 or birak > p_sayilan then raise exception 'Çekmecede bırakılan tutar 0 ile sayılan tutar arasında olmalı'; end if;
  else
    birak := least(bozuk_para_al(), p_sayilan);
  end if;
  perform pg_advisory_xact_lock(hashtext('kasa_bakiye'));
  bek := kasa_bakiye_al('EUR', 'gunluk');
  fark := round(p_sayilan - bek, 2);
  akt := round(p_sayilan - birak, 2);
  select nullif(p.ad, '') into v_ad from profiller p where p.id = auth.uid();
  insert into gun_sonlari (olusturma, beklenen_eur, sayilan_eur, fark_eur, birakilan_eur, aktarilan_eur, yapan, notlar)
  values (clock_timestamp(), bek, p_sayilan, fark, birak, akt, coalesce(v_ad, case when auth.role() = 'service_role' then 'ops' else '' end), coalesce(p_notlar, ''))
  returning id, kod into gid, gkod;
  if fark <> 0 then
    insert into kasa_hareketleri (yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kaynak_id, kasa)
    values (case when fark > 0 then 'giris'::kasa_yonu else 'cikis'::kasa_yonu end, 'duzeltme', abs(fark), 'EUR', 1,
            gkod || ' sayım farkı (' || case when fark > 0 then 'fazla' else 'eksik' end || ')', 'gun_sonlari', gid, 'gunluk');
  end if;
  if akt > 0 then
    insert into kasa_hareketleri (yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kaynak_id, kasa)
    values ('cikis', 'aktarim', akt, 'EUR', 1, gkod || ' günlük kasadan toplam kasaya', 'gun_sonlari', gid, 'gunluk'),
           ('giris', 'aktarim', akt, 'EUR', 1, gkod || ' günlük kasadan toplam kasaya', 'gun_sonlari', gid, 'merkez');
  end if;
  return jsonb_build_object('kod', gkod, 'aktarilan_eur', akt, 'birakilan_eur', birak,
                            'fark_eur', case when yonetici_mi() then fark end, 'beklenen_eur', case when yonetici_mi() then bek end);
end $$;

-- ---------- Gün içi fişli harcama (çekmeceden) ----------
create sequence if not exists gunluk_gider_kod_seq;
create table if not exists gunluk_giderler (
  id uuid primary key default gen_random_uuid(),
  kod text not null unique default ('GDR-' || lpad(nextval('gunluk_gider_kod_seq')::text, 4, '0')),
  tarih date not null default current_date,
  tutar_eur numeric(12,2) not null check (tutar_eur > 0),
  aciklama text not null check (length(trim(aciklama)) > 0),
  fis_yol text,   -- gizli "fisler" deposundaki fotoğraf; fişi olmayan giderde boş
  yapan text not null default '',
  olusturma timestamptz not null default now()
);
alter table gunluk_giderler enable row level security;
drop policy if exists yonetici_hepsi on gunluk_giderler;
drop policy if exists ortak_okur on gunluk_giderler;
create policy yonetici_hepsi on gunluk_giderler for all to authenticated using (yonetici_mi()) with check (yonetici_mi());
create policy ortak_okur on gunluk_giderler for select to authenticated using (benim_rolum() = 'ortak');
grant select, insert, update, delete on gunluk_giderler to authenticated, service_role;
grant usage, select on sequence gunluk_gider_kod_seq to authenticated, service_role;
revoke all on gunluk_giderler from anon;
drop trigger if exists gunluk_giderler_kayit on gunluk_giderler;
create trigger gunluk_giderler_kayit after insert or update or delete on gunluk_giderler for each row execute function islem_kaydet();
drop trigger if exists gunluk_giderler_silme_yasak on gunluk_giderler;
create trigger gunluk_giderler_silme_yasak before delete on gunluk_giderler for each row execute function silme_yasak();

create or replace function gunluk_gider_ekle(p_tutar numeric, p_aciklama text, p_fis_yol text default null) returns text
language plpgsql security definer set search_path = public as $$
declare v_ad text; gid uuid; gkod text; var_mi boolean;
begin
  perform magaza_sart();
  if p_tutar is null or p_tutar <= 0 then raise exception 'Tutar sıfırdan büyük olmalı'; end if;
  if coalesce(trim(p_aciklama), '') = '' then raise exception 'Ne için harcandığını yazın'; end if;
  p_fis_yol := nullif(trim(coalesce(p_fis_yol, '')), '');
  if p_fis_yol is not null then
    if p_fis_yol not like 'fisler/%' then raise exception 'Fiş dosyası geçersiz'; end if;
    if to_regclass('storage.objects') is not null then
      execute 'select exists (select 1 from storage.objects where bucket_id = ''fisler'' and name = $1)' into var_mi using p_fis_yol;
      if not var_mi then raise exception 'Fiş fotoğrafı yüklenemedi, tekrar deneyin'; end if;
    end if;
  end if;
  select nullif(p.ad, '') into v_ad from profiller p where p.id = auth.uid();
  insert into gunluk_giderler (tutar_eur, aciklama, fis_yol, yapan)
  values (round(p_tutar, 2), trim(p_aciklama), p_fis_yol, coalesce(v_ad, case when auth.role() = 'service_role' then 'ops' else '' end))
  returning id, kod into gid, gkod;
  insert into kasa_hareketleri (yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kaynak_id, kasa)
  values ('cikis', 'dukkan_gider', round(p_tutar, 2), 'EUR', 1, gkod || case when p_fis_yol is null then ' (fişsiz) ' else ' (fişli) ' end || trim(p_aciklama), 'gunluk_giderler', gid, 'gunluk');
  return gkod;
end $$;

-- Gizli fiş deposu: çalışan ve yönetici yükler, sadece yönetici görür
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('fisler', 'fisler', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'])
    on conflict (id) do nothing;
    execute 'drop policy if exists fisler_magaza_yukler on storage.objects';
    execute 'drop policy if exists fisler_yonetici_gorur on storage.objects';
    execute $p$create policy fisler_magaza_yukler on storage.objects for insert to authenticated
      with check (bucket_id = 'fisler' and (public.yonetici_mi() or public.kasiyer_mi()))$p$;
    execute $p$create policy fisler_yonetici_gorur on storage.objects for select to authenticated
      using (bucket_id = 'fisler' and public.yonetici_mi())$p$;
  end if;
end $$;

revoke execute on function bozuk_para_al, bozuk_para_ayarla, magaza_ayarlari, gun_sonu_yap, gunluk_gider_ekle from public, anon;
grant execute on function bozuk_para_al, bozuk_para_ayarla, magaza_ayarlari, gun_sonu_yap, gunluk_gider_ekle to authenticated, service_role;

commit;
