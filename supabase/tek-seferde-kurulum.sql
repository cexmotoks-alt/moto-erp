-- =====================================================================
-- Moto ERP — Supabase TEK SEFERDE KURULUM (SQL Editor'e yapıştırıp Run)
-- supabase/migrations/ klasöründeki 6 dosyanın sırayla birleşimidir.
-- Hata olursa HİÇBİR şey yazılmaz (tek işlem). Sadece BOŞ projede bir kez çalıştırın.
-- =====================================================================
begin;

-- >>> supabase/migrations/20261128000001_temel.sql
-- =====================================================================
-- Moto ERP — 1. Temel şema: roller, ürün/kategori, tedarik, satış, finans,
-- onay kuyruğu, işlem kaydı. Tüm tutarlar EUR'ya çevrilerek de saklanır.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Tipler ----------
create type rol as enum ('yonetici', 'ortak', 'bayi');
create type para_birimi as enum ('EUR', 'TRY', 'USD', 'CNY');
create type musteri_tipi as enum ('perakende', 'bayi');
create type satis_kanali as enum ('magaza', 'bayi', 'pazar_yeri', 'instagram', 'facebook', 'tiktok', 'whatsapp', 'web', 'diger');
create type satis_turu as enum ('pesin', 'veresiye', 'konsinye_satis');
create type kayit_durumu as enum ('taslak', 'onayli', 'iptal');
create type siparis_durumu as enum ('BEKLIYOR', 'YOLDA', 'GELDI', 'IPTAL');
create type hareket_turu as enum ('giris', 'satis', 'konsinye_cikis', 'konsinye_iade', 'konsinye_satis', 'musteri_iade', 'sayim');
create type kasa_yonu as enum ('giris', 'cikis');
create type medya_turu as enum ('ham', 'temiz', 'mockup', 'sahne');
create type onay_durumu as enum ('beklemede', 'onaylandi', 'reddedildi');
create type bayi_siparis_durumu as enum ('beklemede', 'onaylandi', 'reddedildi', 'teslim_edildi');

-- ---------- Kullanıcılar ve yetki yardımcıları ----------
create table profiller (
  id uuid primary key references auth.users(id) on delete cascade,
  rol rol,                               -- boş = yetkisiz (yönetici atayana kadar hiçbir şey göremez)
  ad text not null default '',
  dil text not null default 'tr' check (dil in ('tr', 'sq', 'en')),
  musteri_id uuid,                       -- sadece bayi rolü için
  olusturma timestamptz not null default now()
);

create or replace function benim_rolum() returns rol
language sql stable security definer set search_path = public as $$
  select rol from profiller where id = auth.uid()
$$;

-- service_role (ajanların ops aracı) yönetici sayılır
create or replace function yonetici_mi() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.role() = 'service_role' or coalesce(benim_rolum() = 'yonetici', false)
$$;

create or replace function personel_mi() returns boolean
language sql stable security definer set search_path = public as $$
  select yonetici_mi() or coalesce(benim_rolum() = 'ortak', false)
$$;

create or replace function benim_musterim() returns uuid
language sql stable security definer set search_path = public as $$
  select musteri_id from profiller where id = auth.uid() and rol = 'bayi'
$$;

create or replace function yonetici_sart() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not yonetici_mi() then
    raise exception 'YETKİ YOK: bu işlemi sadece yönetici yapabilir' using errcode = '42501';
  end if;
end $$;

-- ---------- Ayarlar ----------
create table ayarlar (
  anahtar text primary key,
  deger jsonb not null,
  aciklama text
);

-- ---------- Kur (1 EUR = x para) ----------
create table kurlar (
  id uuid primary key default gen_random_uuid(),
  tarih date not null default current_date,
  para para_birimi not null check (para <> 'EUR'),
  eur_karsiligi numeric(14,6) not null check (eur_karsiligi > 0),
  kaynak text not null default 'bozdurma' check (kaynak in ('bozdurma', 'elle', 'banka', 'ecb')),
  aciklama text,
  olusturma timestamptz not null default now()
);
create index on kurlar (para, tarih desc);

-- ---------- Kategori ve ürün ----------
create table kategoriler (
  id uuid primary key default gen_random_uuid(),
  ust_id uuid references kategoriler(id) on delete restrict,
  ad_tr text not null,
  ad_sq text not null default '',
  sira int not null default 0,
  -- gelmiş maliyet tahmini için (boşsa üst kategoriden alınır)
  gumruk_tr numeric(5,4),
  gumruk_diger numeric(5,4),
  kdv_orani numeric(5,4),
  belge_gerekli boolean not null default false,   -- CE/ECE/tip onayı gibi
  check (ust_id is distinct from id)
);

create table motor_modelleri (
  id uuid primary key default gen_random_uuid(),
  marka text not null,
  model text not null,
  motor_tipi text not null default '',       -- ör. GY6 150 (152QMI)
  unique (marka, model)
);

create sequence urun_kod_seq;
create table urunler (
  id uuid primary key default gen_random_uuid(),
  kod text not null unique default ('URN-' || lpad(nextval('urun_kod_seq')::text, 4, '0')),
  ad_tr text not null,
  ad_sq text not null default '',
  aciklama_tr text not null default '',
  aciklama_sq text not null default '',
  kategori_id uuid references kategoriler(id) on delete restrict,
  birim text not null default 'adet',
  liste_fiyat_eur numeric(12,2) check (liste_fiyat_eur >= 0),
  min_stok int not null default 5 check (min_stok >= 0),
  ana_gorsel_id uuid,
  aktif boolean not null default false,
  olusturma timestamptz not null default now(),
  guncelleme timestamptz not null default now(),
  -- KURAL: görseli olmayan ürün aktif olamaz (satışa/panele/ilana çıkamaz)
  constraint aktif_urun_gorsel_ister check (not aktif or ana_gorsel_id is not null),
  constraint aktif_urun_fiyat_ister check (not aktif or liste_fiyat_eur is not null)
);

create table urun_uyumlari (
  urun_id uuid not null references urunler(id) on delete cascade,
  model_id uuid not null references motor_modelleri(id) on delete cascade,
  primary key (urun_id, model_id)
);

create table medya (
  id uuid primary key default gen_random_uuid(),
  urun_id uuid references urunler(id) on delete cascade,
  tur medya_turu not null,
  kanal text,                  -- instagram_post, story, kare, ...
  yol text not null,           -- depolama yolu (bucket: medya)
  genislik int,
  yukseklik int,
  onayli boolean not null default false,
  olusturma timestamptz not null default now()
);
alter table urunler add constraint urunler_ana_gorsel_fk foreign key (ana_gorsel_id) references medya(id) on delete set null;

-- ---------- Tedarikçi ilişkileri (sadece yönetici) ----------
create sequence tedarikci_kod_seq;
create table tedarikciler (
  id uuid primary key default gen_random_uuid(),
  kod text not null unique default ('TED-' || lpad(nextval('tedarikci_kod_seq')::text, 3, '0')),
  ad text not null,
  ulke text not null default 'TR',
  sehir text not null default '',
  iletisim text not null default '',        -- telefon / e-posta / web (banka bilgisi YAZILMAZ)
  urun_gruplari text not null default '',
  odeme_sarti text not null default '',
  teslim_suresi_gun int,
  notlar text not null default '',
  aktif boolean not null default true,
  olusturma timestamptz not null default now()
);

create table tedarikci_notlari (
  id uuid primary key default gen_random_uuid(),
  tedarikci_id uuid not null references tedarikciler(id) on delete cascade,
  tarih timestamptz not null default now(),
  tur text not null default 'not' check (tur in ('not', 'gorusme', 'mesaj', 'hatirlatma', 'sikayet')),
  metin text not null,
  hatirlatma_tarihi date,
  tamamlandi boolean not null default false
);

create table tedarikci_puanlari (
  id uuid primary key default gen_random_uuid(),
  tedarikci_id uuid not null references tedarikciler(id) on delete cascade,
  tarih date not null default current_date,
  siparis_id uuid,
  kalite smallint not null check (kalite between 1 and 5),
  teslimat smallint not null check (teslimat between 1 and 5),
  fiyat smallint not null check (fiyat between 1 and 5),
  iletisim smallint not null check (iletisim between 1 and 5),
  notlar text not null default ''
);

create sequence teklif_kod_seq;
create table teklifler (
  id uuid primary key default gen_random_uuid(),
  kod text not null unique default ('TKF-' || lpad(nextval('teklif_kod_seq')::text, 4, '0')),
  tedarikci_id uuid not null references tedarikciler(id) on delete restrict,
  urun_id uuid references urunler(id) on delete set null,
  urun_tanimi text not null default '',
  birim_fiyat numeric(12,4) not null check (birim_fiyat > 0),
  para para_birimi not null,
  adet int not null check (adet > 0),
  moq int,
  mense text not null default 'TR' check (mense in ('TR', 'CN', 'DIGER')),
  teslim_suresi_gun int,
  gecerlilik date,
  durum text not null default 'acik' check (durum in ('acik', 'kabul', 'red', 'suresi_doldu')),
  notlar text not null default '',
  tarih date not null default current_date
);

-- ---------- Satın alma, sevkiyat, parti ----------
create sequence sevkiyat_kod_seq;
create table sevkiyatlar (
  id uuid primary key default gen_random_uuid(),
  kod text not null unique default ('SVK-' || lpad(nextval('sevkiyat_kod_seq')::text, 4, '0')),
  aciklama text not null default '',
  cikis_tarihi date,
  gelis_tarihi date,
  -- gerçekleşen masraflar (mal kabulde girilir), EUR
  navlun_eur numeric(12,2),
  gumruk_eur numeric(12,2),
  kdv_eur numeric(12,2),
  banka_eur numeric(12,2),
  durum siparis_durumu not null default 'BEKLIYOR'
);

create sequence siparis_kod_seq;
create table satin_alma_siparisleri (
  id uuid primary key default gen_random_uuid(),
  kod text not null unique default ('SIP-' || lpad(nextval('siparis_kod_seq')::text, 4, '0')),
  tedarikci_id uuid not null references tedarikciler(id) on delete restrict,
  teklif_id uuid references teklifler(id) on delete set null,
  sevkiyat_id uuid references sevkiyatlar(id) on delete set null,
  tarih date not null default current_date,
  beklenen_gelis date,
  mense text not null default 'TR' check (mense in ('TR', 'CN', 'DIGER')),
  durum siparis_durumu not null default 'BEKLIYOR',
  butce_siniri_eur numeric(12,2),       -- kullanıcının belirlediği sınır
  onhesap_toplam_eur numeric(12,2),     -- sipariş öncesi gelmiş maliyet tahmini
  notlar text not null default '',
  olusturma timestamptz not null default now()
);

create table satin_alma_kalemleri (
  id uuid primary key default gen_random_uuid(),
  siparis_id uuid not null references satin_alma_siparisleri(id) on delete cascade,
  urun_id uuid not null references urunler(id) on delete restrict,
  adet int not null check (adet > 0),
  birim_fiyat numeric(12,4) not null check (birim_fiyat >= 0),
  para para_birimi not null,
  kur numeric(14,6) not null default 1 check (kur > 0),   -- 1 EUR = kur para (sipariş anındaki gerçek kur)
  onhesap_birim_eur numeric(12,4),
  gelen_adet int check (gelen_adet >= 0)
);

create sequence parti_kod_seq;
create table partiler (
  id uuid primary key default gen_random_uuid(),
  kod text not null unique default ('PRT-' || lpad(nextval('parti_kod_seq')::text, 4, '0')),
  urun_id uuid not null references urunler(id) on delete restrict,
  kalem_id uuid references satin_alma_kalemleri(id) on delete restrict,
  sevkiyat_id uuid references sevkiyatlar(id) on delete restrict,
  tarih date not null default current_date,
  adet int not null check (adet > 0),
  birim_mal_eur numeric(12,4) not null,
  birim_masraf_eur numeric(12,4) not null default 0,
  birim_maliyet_eur numeric(12,4) generated always as (birim_mal_eur + birim_masraf_eur) stored,
  aciklama text not null default ''    -- ör. "Açılış stoğu"
);

-- ---------- Müşteriler / bayiler ----------
create sequence musteri_kod_seq;
create table musteriler (
  id uuid primary key default gen_random_uuid(),
  kod text not null unique default ('MUS-' || lpad(nextval('musteri_kod_seq')::text, 3, '0')),
  ad text not null,
  tip musteri_tipi not null default 'perakende',
  telefon text not null default '',
  sehir text not null default '',
  ulke text not null default 'XK',
  indirim_orani numeric(5,4) not null default 0 check (indirim_orani >= 0 and indirim_orani < 1),
  konsinye_limit_eur numeric(12,2) not null default 0 check (konsinye_limit_eur >= 0),
  vade_gun int not null default 0,
  notlar text not null default '',
  aktif boolean not null default true,
  olusturma timestamptz not null default now()
);
alter table profiller add constraint profiller_musteri_fk foreign key (musteri_id) references musteriler(id) on delete set null;
alter table profiller add constraint bayi_musteri_ister check (rol <> 'bayi' or musteri_id is not null);

-- ---------- Satış ----------
create sequence satis_kod_seq;
create table satislar (
  id uuid primary key default gen_random_uuid(),
  kod text not null unique default ('SAT-' || lpad(nextval('satis_kod_seq')::text, 5, '0')),
  tarih date not null default current_date,
  musteri_id uuid references musteriler(id) on delete restrict,
  kanal satis_kanali not null default 'magaza',
  tur satis_turu not null default 'pesin',
  para para_birimi not null default 'EUR',
  kur numeric(14,6) not null default 1 check (kur > 0),
  durum kayit_durumu not null default 'taslak',
  notlar text not null default '',
  olusturan text not null default '',      -- kullanıcı adı ya da ajan adı
  onay_zamani timestamptz,
  olusturma timestamptz not null default now(),
  check (tur = 'pesin' or musteri_id is not null)
);

create table satis_kalemleri (
  id uuid primary key default gen_random_uuid(),
  satis_id uuid not null references satislar(id) on delete cascade,
  urun_id uuid not null references urunler(id) on delete restrict,
  adet int not null check (adet > 0),
  birim_fiyat numeric(12,2) not null check (birim_fiyat >= 0),   -- satış para biriminde
  birim_maliyet_eur numeric(12,4)                                -- onayda ortalama maliyetten yazılır
);

create table tahsilatlar (
  id uuid primary key default gen_random_uuid(),
  musteri_id uuid not null references musteriler(id) on delete restrict,
  tarih date not null default current_date,
  tutar numeric(12,2) not null check (tutar > 0),
  para para_birimi not null default 'EUR',
  kur numeric(14,6) not null default 1 check (kur > 0),
  aciklama text not null default '',
  olusturma timestamptz not null default now()
);

-- ---------- Stok hareketleri (stok = hareketlerin toplamı) ----------
create table stok_hareketleri (
  id bigserial primary key,
  tarih timestamptz not null default now(),
  urun_id uuid not null references urunler(id) on delete restrict,
  tur hareket_turu not null,
  depo_degisim int not null default 0,
  konsinye_degisim int not null default 0,
  musteri_id uuid references musteriler(id) on delete restrict,   -- konsinye hareketlerinde zorunlu
  birim_maliyet_eur numeric(12,4),
  kaynak_tablo text,
  kaynak_id uuid,
  aciklama text not null default '',
  check (konsinye_degisim = 0 or musteri_id is not null)
);
create index on stok_hareketleri (urun_id);
create index on stok_hareketleri (musteri_id) where musteri_id is not null;

-- ---------- Kasa ve vadeli ödemeler ----------
create table kasa_hareketleri (
  id uuid primary key default gen_random_uuid(),
  tarih date not null default current_date,
  yon kasa_yonu not null,
  kategori text not null check (kategori in ('satis', 'tahsilat', 'alim', 'nakliye', 'gumruk', 'gider', 'doviz', 'sermaye', 'duzeltme', 'diger')),
  tutar numeric(12,2) not null check (tutar > 0),
  para para_birimi not null default 'EUR',
  kur numeric(14,6) not null default 1 check (kur > 0),
  aciklama text not null default '',
  kaynak_tablo text,
  kaynak_id uuid,
  olusturma timestamptz not null default now()
);

create sequence odeme_kod_seq;
create table odemeler (
  id uuid primary key default gen_random_uuid(),
  kod text not null unique default ('ODE-' || lpad(nextval('odeme_kod_seq')::text, 4, '0')),
  alacakli text not null,
  tutar numeric(12,2) not null check (tutar > 0),
  para para_birimi not null default 'EUR',
  vade date,
  kosul text check (kosul in ('SONRAKI_ALIM', 'SONRAKI_BOZDURMA', 'MAL_GELINCE')),
  siparis_id uuid references satin_alma_siparisleri(id) on delete set null,
  sevkiyat_id uuid references sevkiyatlar(id) on delete set null,
  durum text not null default 'ACIK' check (durum in ('ACIK', 'ODENDI', 'IPTAL')),
  odeme_tarihi date,
  aciklama text not null default '',
  check (vade is not null or kosul is not null)
);

-- ---------- Bayi siparişleri (panelden) ----------
create sequence bayi_siparis_kod_seq;
create table bayi_siparisleri (
  id uuid primary key default gen_random_uuid(),
  kod text not null unique default ('BSP-' || lpad(nextval('bayi_siparis_kod_seq')::text, 5, '0')),
  musteri_id uuid not null references musteriler(id) on delete restrict,
  tarih timestamptz not null default now(),
  tur text not null default 'konsinye' check (tur in ('konsinye', 'pesin', 'veresiye')),
  durum bayi_siparis_durumu not null default 'beklemede',
  notlar text not null default '',
  yonetici_notu text not null default '',
  satis_id uuid references satislar(id) on delete set null
);
create table bayi_siparis_kalemleri (
  id uuid primary key default gen_random_uuid(),
  siparis_id uuid not null references bayi_siparisleri(id) on delete cascade,
  urun_id uuid not null references urunler(id) on delete restrict,
  adet int not null check (adet > 0),
  birim_fiyat_eur numeric(12,2) not null check (birim_fiyat_eur >= 0)
);

-- ---------- Onay kuyruğu ve işlem kaydı ----------
create table onay_kuyrugu (
  id uuid primary key default gen_random_uuid(),
  tur text not null,                    -- satis, mal_kabul, urun, icerik, ilan, mesaj, bayi_siparisi...
  baslik text not null,
  ozet text not null default '',
  kaynak_tablo text,
  kaynak_id uuid,
  departman text not null default '',
  olusturan text not null default '',
  denetci_sonucu text not null default '',   -- GEÇTİ / KALDI + gerekçe
  durum onay_durumu not null default 'beklemede',
  karar_veren uuid,
  karar_notu text not null default '',
  karar_zamani timestamptz,
  olusturma timestamptz not null default now()
);
create index on onay_kuyrugu (durum, olusturma desc);

create table islem_kaydi (
  id bigserial primary key,
  zaman timestamptz not null default now(),
  kullanici uuid default auth.uid(),
  rol text default auth.role(),
  tablo text not null,
  kayit_id text,
  islem text not null,
  eski jsonb,
  yeni jsonb
);

create or replace function islem_kaydet() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into islem_kaydi (tablo, kayit_id, islem, eski, yeni)
  values (tg_table_name,
          coalesce((case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end) ->> 'id', ''),
          tg_op,
          case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['profiller','ayarlar','kurlar','kategoriler','motor_modelleri','urunler','urun_uyumlari',
    'medya','tedarikciler','tedarikci_notlari','tedarikci_puanlari','teklifler','sevkiyatlar','satin_alma_siparisleri',
    'satin_alma_kalemleri','partiler','musteriler','satislar','satis_kalemleri','tahsilatlar','stok_hareketleri',
    'kasa_hareketleri','odemeler','bayi_siparisleri','bayi_siparis_kalemleri','onay_kuyrugu']
  loop
    execute format('create trigger %I_kayit after insert or update or delete on %I for each row execute function islem_kaydet()', t, t);
  end loop;
end $$;

-- Silme yasak: kayıtlar iptal edilir (taslak satış ve onaylanmamış kalemler hariç)
create or replace function silme_yasak() returns trigger language plpgsql as $$
begin
  raise exception 'SİLME YASAK: % kaydı silinemez, iptal edin', tg_table_name using errcode = '42501';
end $$;
do $$
declare t text;
begin
  foreach t in array array['partiler','stok_hareketleri','kasa_hareketleri','tahsilatlar','islem_kaydi']
  loop
    execute format('create trigger %I_silme_yasak before delete on %I for each row execute function silme_yasak()', t, t);
  end loop;
end $$;

create or replace function guncelleme_zamani() returns trigger language plpgsql as $$
begin new.guncelleme := now(); return new; end $$;
create trigger urunler_guncelleme before update on urunler for each row execute function guncelleme_zamani();

-- =====================================================================
-- Satır düzeyi güvenlik (RLS)
--   yönetici: her şey · ortak: okur (tedarikçi tabloları hariç) · bayi: tablolara
--   doğrudan erişemez, sadece bayi_* fonksiyonlarıyla kendi verisini görür.
-- =====================================================================
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public'
  loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy yonetici_hepsi on %I for all to authenticated using (yonetici_mi()) with check (yonetici_mi())', t);
  end loop;
end $$;

-- Ortak: okuma (tedarikçi kimliğini ve iletişimini gösteren tablolar hariç)
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public'
    and tablename not in ('tedarikciler','tedarikci_notlari','tedarikci_puanlari','teklifler','satin_alma_siparisleri','odemeler','islem_kaydi')
  loop
    execute format('create policy ortak_okur on %I for select to authenticated using (benim_rolum() = ''ortak'')', t);
  end loop;
end $$;

-- Herkes kendi profilini görür
create policy kendi_profilim on profiller for select to authenticated using (id = auth.uid());

-- Yeni kullanıcı kaydında profil. İlk kullanıcı yönetici olur; sonrakiler YETKİSİZ başlar,
-- rolü (ortak/bayi) yönetici atar. Supabase'de herkese açık kayıt kapatılmalıdır (davetle giriş).
create or replace function yeni_kullanici() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiller (id, ad, rol)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'ad', ''),
          case when not exists (select 1 from profiller where rol = 'yonetici') then 'yonetici'::rol else null end)
  on conflict (id) do nothing;
  return new;
end $$;
create trigger yeni_kullanici_profil after insert on auth.users for each row execute function yeni_kullanici();

-- >>> supabase/migrations/20261128000002_is_kurallari.sql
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

-- >>> supabase/migrations/20261128000003_depolama_ayarlar.sql
-- =====================================================================
-- Moto ERP — 3. Ürün görselleri deposu ve varsayılan ayarlar
-- =====================================================================

-- Varsayılan maliyet parametreleri (TAHMİN: gerçek faturalar geldikçe güncellenir)
insert into ayarlar (anahtar, deger, aciklama) values
  ('navlun_orani', '{"TR": 0.08, "CN": 0.15, "DIGER": 0.12}', 'Navlun, mal bedelinin yüzdesi (tahmin)'),
  ('banka_orani', '{"TR": 0.01, "CN": 0.03, "DIGER": 0.02}', 'Banka/ödeme masrafı oranı (tahmin)'),
  ('kdv_uygula', 'false', 'Kullanıcı kararı: ürün maliyet/fiyatına KDV eklenmez'),
  ('kdv_orani', '0.18', 'Kosova KDV oranı'),
  ('varsayilan_marj', '0.35', 'Fiyat önerisinde hedef brüt marj'),
  ('tahsilat_gunleri', '[5, 20]', 'Bayi tahsilat günleri'),
  ('sirket', '{"ad": "Moto ERP Demo", "sehir": "Prishtinë", "ulke": "XK", "telefon": ""}', 'Şirket bilgileri (görsel ve metinlerde kullanılır)')
on conflict (anahtar) do nothing;

-- Ürün görselleri: herkese açık okuma (bayi paneli, Meta katalog feed'i ve sosyal medya için
-- doğrudan bağlantı gerekir). Yazma/silme sadece yönetici.
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('medya', 'medya', true, 15728640, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do nothing;

    execute $p$create policy medya_yonetici_yazar on storage.objects for insert to authenticated
      with check (bucket_id = 'medya' and public.yonetici_mi())$p$;
    execute $p$create policy medya_yonetici_gunceller on storage.objects for update to authenticated
      using (bucket_id = 'medya' and public.yonetici_mi())$p$;
    execute $p$create policy medya_yonetici_siler on storage.objects for delete to authenticated
      using (bucket_id = 'medya' and public.yonetici_mi())$p$;
  end if;
end $$;

-- >>> supabase/migrations/20261128000004_finans.sql
-- =====================================================================
-- Moto ERP — 4. Finans işlemleri: döviz bozdurma (gerçek kur), vadeli ödeme kapatma,
-- elle kasa hareketi.
-- =====================================================================

-- "2.200 € bozdurdum, 123.000 TL aldım": kasadan EUR çıkar, TL girer, gerçek kur kaydedilir.
create or replace function doviz_bozdur(p_eur numeric, p_para para_birimi, p_alinan numeric,
  p_tarih date default current_date, p_aciklama text default '') returns numeric
language plpgsql security definer set search_path = public as $$
declare kur numeric;
begin
  perform yonetici_sart();
  if p_para = 'EUR' then raise exception 'EUR → EUR bozdurma olmaz'; end if;
  if p_eur <= 0 or p_alinan <= 0 then raise exception 'Tutarlar sıfırdan büyük olmalı'; end if;
  kur := round(p_alinan / p_eur, 6);
  insert into kurlar (tarih, para, eur_karsiligi, kaynak, aciklama) values (p_tarih, p_para, kur, 'bozdurma', coalesce(p_aciklama, ''));
  insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo)
  values (p_tarih, 'cikis', 'doviz', p_eur, 'EUR', 1, 'Döviz bozdurma → ' || p_para, 'doviz'),
         (p_tarih, 'giris', 'doviz', p_alinan, p_para, kur, 'Döviz bozdurma ← EUR', 'doviz');
  return kur;
end $$;

-- Vadeli/koşullu ödemeyi kapat: kasadan çıkar ve durumu ODENDI yap
create or replace function odeme_yap(p_odeme uuid, p_tarih date default current_date, p_kasadan boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare o odemeler; kur numeric;
begin
  perform yonetici_sart();
  select * into o from odemeler where id = p_odeme for update;
  if o.durum <> 'ACIK' then raise exception 'Ödeme zaten %', o.durum; end if;
  if p_kasadan then
    kur := kur_al(o.para, p_tarih);
    insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kaynak_id)
    values (p_tarih, 'cikis', case when o.sevkiyat_id is not null then 'nakliye' when o.siparis_id is not null then 'alim' else 'gider' end,
            o.tutar, o.para, kur, o.kod || ' ' || o.alacakli, 'odemeler', o.id);
  end if;
  update odemeler set durum = 'ODENDI', odeme_tarihi = p_tarih where id = p_odeme;
end $$;

-- Elle kasa hareketi (gider, sermaye, düzeltme...) — kur otomatik
create or replace function kasa_hareketi_ekle(p_yon kasa_yonu, p_kategori text, p_tutar numeric, p_para para_birimi default 'EUR',
  p_aciklama text default '', p_tarih date default current_date) returns uuid
language plpgsql security definer set search_path = public as $$
declare kid uuid;
begin
  perform yonetici_sart();
  if p_kategori in ('satis', 'tahsilat', 'alim') then
    raise exception 'Satış, tahsilat ve alım kendi ekranından girilir (stok ve bakiye bağlantısı için)';
  end if;
  if coalesce(trim(p_aciklama), '') = '' then raise exception 'Açıklama zorunlu'; end if;
  insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo)
  values (p_tarih, p_yon, p_kategori, p_tutar, p_para, kur_al(p_para, p_tarih), p_aciklama, 'elle') returning id into kid;
  return kid;
end $$;

revoke execute on function doviz_bozdur, odeme_yap, kasa_hareketi_ekle from public, anon;
grant execute on function doviz_bozdur, odeme_yap, kasa_hareketi_ekle to authenticated, service_role;

-- >>> supabase/migrations/20261128000005_pazarlama.sql
-- =====================================================================
-- Moto ERP — 5. Pazarlama ve pazar yeri: kampanyalar, içerikler, ilanlar
-- Görsel Ajans → Dijital Pazarlama → Reklam ve İçerik → E-ticaret zinciri
-- =====================================================================

create sequence kampanya_kod_seq;
create table kampanyalar (
  id uuid primary key default gen_random_uuid(),
  kod text not null unique default ('KMP-' || lpad(nextval('kampanya_kod_seq')::text, 4, '0')),
  ad text not null,
  amac text not null default '',            -- ör. yeni ürün tanıtımı, kış sezonu, stok eritme
  hedef_kitle text not null default '',     -- ör. kuryeler, Prizren bayileri
  baslangic date,
  bitis date,
  kanallar text[] not null default '{}',
  butce_eur numeric(12,2) not null default 0,
  durum text not null default 'fikir' check (durum in ('fikir', 'taslak', 'onayli', 'yayinda', 'bitti', 'iptal')),
  sonuc text not null default '',           -- ölçülen sonuç (satış, mesaj sayısı…)
  olusturan text not null default '',
  olusturma timestamptz not null default now()
);

create table kampanya_urunleri (
  kampanya_id uuid not null references kampanyalar(id) on delete cascade,
  urun_id uuid not null references urunler(id) on delete cascade,
  kampanya_fiyati_eur numeric(12,2),
  primary key (kampanya_id, urun_id)
);

create table icerikler (
  id uuid primary key default gen_random_uuid(),
  kampanya_id uuid references kampanyalar(id) on delete set null,
  urun_id uuid references urunler(id) on delete set null,
  kanal text not null check (kanal in ('instagram_post', 'instagram_story', 'instagram_reels', 'tiktok', 'facebook_post',
    'facebook_marketplace', 'whatsapp_katalog', 'whatsapp_durum', 'gjirafa50', 'merrjep', 'diger')),
  dil text not null default 'sq' check (dil in ('sq', 'tr', 'en')),
  baslik text not null default '',
  metin text not null,
  etiketler text not null default '',
  medya_id uuid references medya(id) on delete set null,
  durum text not null default 'taslak' check (durum in ('taslak', 'onayli', 'yayinda', 'reddedildi')),
  denetci_sonucu text not null default '',
  planlanan_tarih date,
  yayin_linki text not null default '',
  olusturan text not null default '',
  olusturma timestamptz not null default now()
);
create index on icerikler (urun_id);
create index on icerikler (kampanya_id);

create table ilanlar (
  id uuid primary key default gen_random_uuid(),
  urun_id uuid not null references urunler(id) on delete cascade,
  kanal text not null check (kanal in ('meta_katalog', 'facebook_marketplace', 'gjirafa50', 'merrjep', 'diger')),
  baslik text not null default '',
  fiyat_eur numeric(12,2),
  durum text not null default 'taslak' check (durum in ('taslak', 'yayinda', 'durduruldu')),
  dis_link text not null default '',
  son_kontrol timestamptz,
  notlar text not null default '',
  unique (urun_id, kanal)
);

-- RLS: yönetici her şey, ortak okur (diğer tablolarla aynı kural)
do $$
declare t text;
begin
  foreach t in array array['kampanyalar', 'kampanya_urunleri', 'icerikler', 'ilanlar']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy yonetici_hepsi on %I for all to authenticated using (yonetici_mi()) with check (yonetici_mi())', t);
    execute format('create policy ortak_okur on %I for select to authenticated using (benim_rolum() = ''ortak'')', t);
    execute format('create trigger %I_kayit after insert or update or delete on %I for each row execute function islem_kaydet()', t, t);
    execute format('grant select, insert, update, delete on %I to authenticated, service_role', t);
    execute format('revoke all on %I from anon', t);
  end loop;
end $$;
grant usage, select on sequence kampanya_kod_seq to authenticated, service_role;

-- Ürün satıştan kalkınca (aktif=false) ilanları otomatik durdur: stokta olmayan/pasif ürün ilanda kalmasın
create or replace function urun_pasif_ilan_durdur() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.aktif and not new.aktif then
    update ilanlar set durum = 'durduruldu', notlar = trim(notlar || ' | ürün satıştan kaldırıldı') where urun_id = new.id and durum = 'yayinda';
  end if;
  return new;
end $$;
create trigger urun_pasif_ilan after update of aktif on urunler for each row execute function urun_pasif_ilan_durdur();

insert into ayarlar (anahtar, deger, aciklama) values
  ('feed_anahtari', to_jsonb(encode(gen_random_bytes(12), 'hex')), 'Meta katalog feed adresindeki gizli anahtar'),
  ('marka', '{"ad": "Moto ERP Demo", "renk": "#e4572e", "slogan_sq": "Pjesë dhe aksesorë për motoristë", "slogan_tr": "Motorcular için parça ve aksesuar", "whatsapp": ""}', 'Görsel ve metinlerde kullanılan marka bilgileri')
on conflict (anahtar) do nothing;

-- >>> supabase/migrations/20261128000006_onay_genisletme.sql
-- =====================================================================
-- Moto ERP — 6. Onay kuyruğu: içerik ve ilan taslaklarını da onaylar/reddeder
-- =====================================================================
create or replace function onay_karar(p_id uuid, p_onay boolean, p_not text default '', p_limit_onay boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare q onay_kuyrugu;
begin
  perform yonetici_sart();
  select * into q from onay_kuyrugu where id = p_id for update;
  if q.id is null then raise exception 'Onay kaydı bulunamadı'; end if;
  if q.durum <> 'beklemede' then raise exception 'Bu iş zaten %', q.durum; end if;
  if q.kaynak_tablo = 'satislar' then
    if p_onay then perform satis_onayla(q.kaynak_id, p_limit_onay); else perform satis_iptal(q.kaynak_id, p_not); end if;
  elsif q.kaynak_tablo = 'bayi_siparisleri' then
    if p_onay then perform bayi_siparis_onayla(q.kaynak_id, p_limit_onay); else perform bayi_siparis_reddet(q.kaynak_id, p_not); end if;
  elsif q.kaynak_tablo = 'icerikler' then
    update icerikler set durum = case when p_onay then 'onayli' else 'reddedildi' end where id = q.kaynak_id;
  elsif q.kaynak_tablo = 'kampanyalar' then
    update kampanyalar set durum = case when p_onay then 'onayli' else 'iptal' end where id = q.kaynak_id;
  elsif q.kaynak_tablo = 'ilanlar' then
    if p_onay then
      -- ilan sadece satıştaki (görselli, fiyatlı) ürün için onaylanabilir
      if not exists (select 1 from ilanlar i join urunler u on u.id = i.urun_id where i.id = q.kaynak_id and u.aktif) then
        raise exception 'Ürün satışta değil: ilan onaylanamaz';
      end if;
      update ilanlar set durum = 'yayinda', son_kontrol = now() where id = q.kaynak_id;
    end if;
  elsif q.kaynak_tablo = 'medya' then
    update medya set onayli = p_onay where id = q.kaynak_id;
  end if;
  update onay_kuyrugu set durum = case when p_onay then 'onaylandi'::onay_durumu else 'reddedildi'::onay_durumu end,
    karar_veren = auth.uid(), karar_notu = coalesce(p_not, ''), karar_zamani = now()
  where id = p_id and durum = 'beklemede';
end $$;

commit;

-- >>> supabase/migrations/20261129000007_kasa_kontrol_onay_duzeltme.sql
-- =====================================================================
-- Moto ERP — 7. Kasa bakiye kontrolü, kasa defteri, onay kuyruğu düzeltmesi
-- (eski migration dosyaları değiştirilmez; bu dosya üstüne ekler)
-- =====================================================================

-- ---------- Kasa bakiyesi: çıkış öncesi kontrol ----------
create or replace function kasa_bakiye_al(p_para para_birimi) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(case when yon = 'giris' then tutar else -tutar end), 0) from kasa_hareketleri where para = p_para
$$;

-- Yetersizse işlemi durdurur (Türkçe mesaj). Aynı anda iki çıkış çakışmasın diye kilit alır.
create or replace function kasa_yeterli_mi(p_para para_birimi, p_tutar numeric) returns void
language plpgsql security definer set search_path = public as $$
declare b numeric;
begin
  perform pg_advisory_xact_lock(hashtext('kasa_bakiye'));
  b := kasa_bakiye_al(p_para);
  if b < p_tutar then
    raise exception 'Kasada yeterli % yok. Kasadaki: % %, istenen: % %. İşlem yapılmadı.',
      p_para, round(b, 2), p_para, round(p_tutar, 2), p_para;
  end if;
end $$;
revoke execute on function kasa_bakiye_al, kasa_yeterli_mi from public, anon;
grant execute on function kasa_bakiye_al, kasa_yeterli_mi to authenticated, service_role;

-- Döviz bozdurma: bozdurulan € kasada yoksa reddeder
create or replace function doviz_bozdur(p_eur numeric, p_para para_birimi, p_alinan numeric,
  p_tarih date default current_date, p_aciklama text default '') returns numeric
language plpgsql security definer set search_path = public as $$
declare kur numeric;
begin
  perform yonetici_sart();
  if p_para = 'EUR' then raise exception 'EUR → EUR bozdurma olmaz'; end if;
  if p_eur <= 0 or p_alinan <= 0 then raise exception 'Tutarlar sıfırdan büyük olmalı'; end if;
  perform kasa_yeterli_mi('EUR', p_eur);
  kur := round(p_alinan / p_eur, 6);
  insert into kurlar (tarih, para, eur_karsiligi, kaynak, aciklama) values (p_tarih, p_para, kur, 'bozdurma', coalesce(p_aciklama, ''));
  insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo)
  values (p_tarih, 'cikis', 'doviz', p_eur, 'EUR', 1, 'Döviz bozdurma → ' || p_para, 'doviz'),
         (p_tarih, 'giris', 'doviz', p_alinan, p_para, kur, 'Döviz bozdurma ← EUR', 'doviz');
  return kur;
end $$;

-- Vadeli/koşullu ödeme: kasadan ödenecekse bakiye yetmeli
create or replace function odeme_yap(p_odeme uuid, p_tarih date default current_date, p_kasadan boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare o odemeler; kur numeric;
begin
  perform yonetici_sart();
  select * into o from odemeler where id = p_odeme for update;
  if o.id is null then raise exception 'Ödeme bulunamadı'; end if;
  if o.durum <> 'ACIK' then raise exception 'Ödeme zaten %', o.durum; end if;
  if p_kasadan then
    perform kasa_yeterli_mi(o.para, o.tutar);
    kur := kur_al(o.para, p_tarih);
    insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kaynak_id)
    values (p_tarih, 'cikis', case when o.sevkiyat_id is not null then 'nakliye' when o.siparis_id is not null then 'alim' else 'gider' end,
            o.tutar, o.para, kur, o.kod || ' ' || o.alacakli, 'odemeler', o.id);
  end if;
  update odemeler set durum = 'ODENDI', odeme_tarihi = p_tarih where id = p_odeme;
end $$;

-- Elle kasa hareketi: çıkışsa bakiye yetmeli
create or replace function kasa_hareketi_ekle(p_yon kasa_yonu, p_kategori text, p_tutar numeric, p_para para_birimi default 'EUR',
  p_aciklama text default '', p_tarih date default current_date) returns uuid
language plpgsql security definer set search_path = public as $$
declare kid uuid;
begin
  perform yonetici_sart();
  if p_kategori in ('satis', 'tahsilat', 'alim') then
    raise exception 'Satış, tahsilat ve alım kendi ekranından girilir (stok ve bakiye bağlantısı için)';
  end if;
  if coalesce(trim(p_aciklama), '') = '' then raise exception 'Açıklama zorunlu'; end if;
  if p_tutar is null or p_tutar <= 0 then raise exception 'Tutar sıfırdan büyük olmalı'; end if;
  if p_yon = 'cikis' then perform kasa_yeterli_mi(p_para, p_tutar); end if;
  insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo)
  values (p_tarih, p_yon, p_kategori, p_tutar, p_para, kur_al(p_para, p_tarih), p_aciklama, 'elle') returning id into kid;
  return kid;
end $$;


-- Kasaya yazılan HER çıkış (mal kabul masrafı, hızlı alım, ödeme, gider...) bakiye yetmiyorsa reddedilir.
-- Böylece hangi ekrandan ya da komuttan gelirse gelsin kasa kontrolsüz düşmez.
create or replace function kasa_cikis_kontrol() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.yon = 'cikis' then perform kasa_yeterli_mi(new.para, new.tutar); end if;
  return new;
end $$;
drop trigger if exists kasa_cikis_kontrol on kasa_hareketleri;
create trigger kasa_cikis_kontrol before insert on kasa_hareketleri for each row execute function kasa_cikis_kontrol();

-- ---------- Kasa defteri: her para biriminin kendi akan bakiyesiyle ----------
create or replace view kasa_defteri with (security_invoker = true) as
select id, tarih, olusturma, kategori, aciklama, para, kur,
       case when yon = 'giris' then tutar end as giris,
       case when yon = 'cikis' then tutar end as cikis,
       sum(case when yon = 'giris' then tutar else -tutar end) over (partition by para order by tarih, olusturma, id) as bakiye
from kasa_hareketleri;
revoke all on kasa_defteri from anon;
grant select on kasa_defteri to authenticated, service_role;

-- ---------- Onay kuyruğu: bilinmeyen kayıt türü sessizce "onaylandı" olmasın ----------
-- (6. migration uygulanmamış veritabanında da içerik/ilan/görsel/kampanya onayı çalışsın diye tam fonksiyon)
create or replace function onay_karar(p_id uuid, p_onay boolean, p_not text default '', p_limit_onay boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare q onay_kuyrugu; n int;
begin
  perform yonetici_sart();
  select * into q from onay_kuyrugu where id = p_id for update;
  if q.id is null then raise exception 'Onay kaydı bulunamadı'; end if;
  if q.durum <> 'beklemede' then raise exception 'Bu iş zaten %', q.durum; end if;
  if q.kaynak_tablo = 'satislar' then
    if p_onay then perform satis_onayla(q.kaynak_id, p_limit_onay); else perform satis_iptal(q.kaynak_id, p_not); end if;
  elsif q.kaynak_tablo = 'bayi_siparisleri' then
    if p_onay then perform bayi_siparis_onayla(q.kaynak_id, p_limit_onay); else perform bayi_siparis_reddet(q.kaynak_id, p_not); end if;
  elsif q.kaynak_tablo = 'icerikler' then
    update icerikler set durum = case when p_onay then 'onayli' else 'reddedildi' end where id = q.kaynak_id;
    get diagnostics n = row_count;
    if n = 0 then raise exception 'İçerik kaydı bulunamadı; onay uygulanamadı'; end if;
  elsif q.kaynak_tablo = 'kampanyalar' then
    update kampanyalar set durum = case when p_onay then 'onayli' else 'iptal' end where id = q.kaynak_id;
    get diagnostics n = row_count;
    if n = 0 then raise exception 'Kampanya kaydı bulunamadı; onay uygulanamadı'; end if;
  elsif q.kaynak_tablo = 'ilanlar' then
    if p_onay then
      if not exists (select 1 from ilanlar i join urunler u on u.id = i.urun_id where i.id = q.kaynak_id and u.aktif) then
        raise exception 'Ürün satışta değil: ilan onaylanamaz';
      end if;
      update ilanlar set durum = 'yayinda', son_kontrol = now() where id = q.kaynak_id;
    end if;
  elsif q.kaynak_tablo = 'medya' then
    update medya set onayli = p_onay where id = q.kaynak_id;
    get diagnostics n = row_count;
    if n = 0 then raise exception 'Görsel kaydı bulunamadı; onay uygulanamadı'; end if;
  elsif q.kaynak_tablo is not null then
    raise exception 'Bilinmeyen kayıt türü (%): onay uygulanamadı', q.kaynak_tablo;
  end if;
  update onay_kuyrugu set durum = case when p_onay then 'onaylandi'::onay_durumu else 'reddedildi'::onay_durumu end,
    karar_veren = auth.uid(), karar_notu = coalesce(p_not, ''), karar_zamani = now()
  where id = p_id and durum = 'beklemede';
end $$;

-- >>> supabase/migrations/20261129000008_bayi_odeme_turu_yonetici.sql
-- =====================================================================
-- Moto ERP — 8. Bayiye satış şekli: yönetici ürüne (ve istenirse bayi+ürüne özel) nakit / veresiye / konsinye der,
-- bayi katalogda ve siparişte görür, bayi seçemez. (Ör. x-y-z konsinye, a-b-c nakit; bayi Y için a nakit yerine veresiye.)
-- =====================================================================
alter table urunler add column if not exists bayi_odeme_turu text not null default 'konsinye' check (bayi_odeme_turu in ('konsinye', 'pesin', 'veresiye'));
alter table bayi_siparis_kalemleri add column if not exists tur text check (tur in ('konsinye', 'pesin', 'veresiye'));

-- Bayiye özel kural: hangi bayiye hangi mal nakit / veresiye / konsinye. Kural yoksa ürünün kendi ayarı geçerli.
create table if not exists bayi_urun_kurallari (
  musteri_id uuid not null references musteriler(id) on delete cascade,
  urun_id uuid not null references urunler(id) on delete cascade,
  tur text not null check (tur in ('konsinye', 'pesin', 'veresiye')),
  primary key (musteri_id, urun_id)
);
alter table bayi_urun_kurallari enable row level security;
drop policy if exists yonetici_hepsi on bayi_urun_kurallari;
drop policy if exists ortak_okur on bayi_urun_kurallari;
create policy yonetici_hepsi on bayi_urun_kurallari for all to authenticated using (yonetici_mi()) with check (yonetici_mi());
create policy ortak_okur on bayi_urun_kurallari for select to authenticated using (benim_rolum() = 'ortak');
drop trigger if exists bayi_urun_kurallari_kayit on bayi_urun_kurallari;
create trigger bayi_urun_kurallari_kayit after insert or update or delete on bayi_urun_kurallari for each row execute function islem_kaydet();
grant select, insert, update, delete on bayi_urun_kurallari to authenticated, service_role;
revoke all on bayi_urun_kurallari from anon;

-- Yönetici kural koyar; p_tur boşsa bayiye özel kural kalkar (ürünün kendi ayarına dönülür)
create or replace function bayi_kural_kaydet(p_musteri uuid, p_urun uuid, p_tur text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform yonetici_sart();
  if coalesce(p_tur, '') = '' then
    delete from bayi_urun_kurallari where musteri_id = p_musteri and urun_id = p_urun;
  else
    if p_tur not in ('konsinye', 'pesin', 'veresiye') then raise exception 'Geçersiz satış şekli'; end if;
    insert into bayi_urun_kurallari (musteri_id, urun_id, tur) values (p_musteri, p_urun, p_tur)
    on conflict (musteri_id, urun_id) do update set tur = excluded.tur;
  end if;
end $$;
revoke execute on function bayi_kural_kaydet from public, anon;
grant execute on function bayi_kural_kaydet to authenticated, service_role;

-- Sipariş kalemi yazılırken türü belirler (bayi ya da arayüz değiştiremez): bayiye özel kural, yoksa ürün ayarı
create or replace function bayi_kalem_tur_ata() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.tur := coalesce(
    (select k.tur from bayi_urun_kurallari k join bayi_siparisleri bs on bs.musteri_id = k.musteri_id
      where bs.id = new.siparis_id and k.urun_id = new.urun_id),
    (select bayi_odeme_turu from urunler where id = new.urun_id));
  return new;
end $$;
drop trigger if exists bayi_kalem_tur_ata on bayi_siparis_kalemleri;
create trigger bayi_kalem_tur_ata before insert on bayi_siparis_kalemleri for each row execute function bayi_kalem_tur_ata();

-- Mevcut (türsüz) kalemleri üründeki türle doldur
update bayi_siparis_kalemleri k set tur = u.bayi_odeme_turu from urunler u where u.id = k.urun_id and k.tur is null;

-- Bayi katalogu için: ürün -> satış şekli (bu bayiye özel kural varsa o)
create or replace function bayi_odeme_turleri() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(u.id, coalesce(k.tur, u.bayi_odeme_turu)), '{}'::jsonb)
  from urunler u left join bayi_urun_kurallari k on k.urun_id = u.id and k.musteri_id = bayi_sart()
  where u.aktif and bayi_sart() is not null
$$;
revoke execute on function bayi_odeme_turleri from public, anon;
grant execute on function bayi_odeme_turleri to authenticated, service_role;

-- Bayinin sipariş listesi: her kalemin türü görünür
create or replace function bayi_siparislerim() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', bs.id, 'kod', bs.kod, 'tarih', bs.tarih, 'tur', bs.tur, 'durum', bs.durum,
    'notlar', bs.notlar, 'yonetici_notu', bs.yonetici_notu,
    'kalemler', (select jsonb_agg(jsonb_build_object('kod', u.kod, 'ad_tr', u.ad_tr, 'ad_sq', u.ad_sq, 'adet', k.adet, 'birim_fiyat_eur', k.birim_fiyat_eur, 'tur', k.tur))
                 from bayi_siparis_kalemleri k join urunler u on u.id = k.urun_id where k.siparis_id = bs.id),
    'toplam_eur', (select sum(adet * birim_fiyat_eur) from bayi_siparis_kalemleri where siparis_id = bs.id))
    order by bs.tarih desc), '[]'::jsonb)
  from bayi_siparisleri bs where bs.musteri_id = bayi_sart()
$$;

-- Onay: konsinye kalemler konsinyeye, nakit ve veresiye kalemler ayrı satışa gider
create or replace function bayi_siparis_onayla(p_id uuid, p_limit_onay boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare bs bayi_siparisleri; kal jsonb; sid uuid; son uuid; t text;
begin
  perform yonetici_sart();
  select * into bs from bayi_siparisleri where id = p_id for update;
  if bs.durum <> 'beklemede' then raise exception 'Sipariş zaten %', bs.durum; end if;
  if exists (select 1 from bayi_siparis_kalemleri where siparis_id = p_id and tur is null) then
    raise exception 'Bu siparişte satış şekli (nakit / veresiye / konsinye) belirsiz kalem var';
  end if;
  foreach t in array array['konsinye', 'pesin', 'veresiye'] loop
    if t = 'konsinye' then
      select jsonb_agg(jsonb_build_object('urun_id', urun_id, 'adet', adet)) into kal from bayi_siparis_kalemleri where siparis_id = p_id and tur = t;
      if kal is not null then perform konsinye_gonder(bs.musteri_id, kal, p_limit_onay, bs.kod); end if;
    else
      select jsonb_agg(jsonb_build_object('urun_id', urun_id, 'adet', adet, 'birim_fiyat', birim_fiyat_eur)) into kal
      from bayi_siparis_kalemleri where siparis_id = p_id and tur = t;
      if kal is not null then
        sid := satis_olustur(kal, t::satis_turu, 'bayi', bs.musteri_id, 'EUR', current_date, bs.kod, 'bayi_paneli', true, p_limit_onay);
        son := sid;
      end if;
    end if;
  end loop;
  update bayi_siparisleri set durum = 'onaylandi', satis_id = son where id = p_id;
  update onay_kuyrugu set durum = 'onaylandi', karar_veren = auth.uid(), karar_zamani = now()
  where kaynak_tablo = 'bayi_siparisleri' and kaynak_id = p_id and durum = 'beklemede';
end $$;

-- >>> supabase/migrations/20261129000009_satis_sekli_toplu.sql
-- =====================================================================
-- Moto ERP — 9. Satış şekillerini toplu kaydetme (tablo ekranı)
-- p_genel: {"<urun-id>": "pesin|veresiye|konsinye"}  — ürünün genel bayi satış şekli
-- p_kurallar: [{"musteri_id": "..", "urun_id": "..", "tur": "pesin|veresiye|konsinye|''"}]  — bayiye özel; boş tur = kural kalkar
-- =====================================================================
create or replace function satis_sekli_toplu(p_genel jsonb default '{}'::jsonb, p_kurallar jsonb default '[]'::jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare e record; k record; n int := 0;
begin
  perform yonetici_sart();
  for e in select key, value from jsonb_each_text(coalesce(p_genel, '{}'::jsonb)) loop
    if e.value not in ('konsinye', 'pesin', 'veresiye') then raise exception 'Geçersiz satış şekli: %', e.value; end if;
    update urunler set bayi_odeme_turu = e.value where id = e.key::uuid and bayi_odeme_turu <> e.value;
    if found then n := n + 1; end if;
  end loop;
  for k in select * from jsonb_to_recordset(coalesce(p_kurallar, '[]'::jsonb)) as x(musteri_id uuid, urun_id uuid, tur text) loop
    perform bayi_kural_kaydet(k.musteri_id, k.urun_id, k.tur);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function satis_sekli_toplu from public, anon;
grant execute on function satis_sekli_toplu to authenticated, service_role;

-- >>> supabase/migrations/20261129000010_bayi_kategori_kurali.sql
-- =====================================================================
-- Moto ERP — 10. Bayiye özel satış şekli KATEGORİYE göre (alt kategoriler dahil)
-- Öncelik: bayi+ürün kuralı  >  bayi+kategori kuralı (ürüne en yakın kategori)  >  ürünün genel ayarı
-- =====================================================================
create table if not exists bayi_kategori_kurallari (
  musteri_id uuid not null references musteriler(id) on delete cascade,
  kategori_id uuid not null references kategoriler(id) on delete cascade,
  tur text not null check (tur in ('konsinye', 'pesin', 'veresiye')),
  primary key (musteri_id, kategori_id)
);
alter table bayi_kategori_kurallari enable row level security;
drop policy if exists yonetici_hepsi on bayi_kategori_kurallari;
drop policy if exists ortak_okur on bayi_kategori_kurallari;
create policy yonetici_hepsi on bayi_kategori_kurallari for all to authenticated using (yonetici_mi()) with check (yonetici_mi());
create policy ortak_okur on bayi_kategori_kurallari for select to authenticated using (benim_rolum() = 'ortak');
drop trigger if exists bayi_kategori_kurallari_kayit on bayi_kategori_kurallari;
create trigger bayi_kategori_kurallari_kayit after insert or update or delete on bayi_kategori_kurallari for each row execute function islem_kaydet();
grant select, insert, update, delete on bayi_kategori_kurallari to authenticated, service_role;
revoke all on bayi_kategori_kurallari from anon;

-- Bir bayi için bir ürünün geçerli satış şekli
create or replace function bayi_etkin_tur(p_musteri uuid, p_urun uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select k.tur from bayi_urun_kurallari k where k.musteri_id = p_musteri and k.urun_id = p_urun),
    (with recursive yol(id, ust_id, derinlik) as (
        select c.id, c.ust_id, 0 from kategoriler c join urunler u on u.kategori_id = c.id where u.id = p_urun
        union all
        select c.id, c.ust_id, y.derinlik + 1 from kategoriler c join yol y on c.id = y.ust_id)
      select bk.tur from yol y join bayi_kategori_kurallari bk on bk.kategori_id = y.id and bk.musteri_id = p_musteri
      order by y.derinlik limit 1),
    (select u.bayi_odeme_turu from urunler u where u.id = p_urun))
$$;
revoke execute on function bayi_etkin_tur from public, anon;
grant execute on function bayi_etkin_tur to authenticated, service_role;

-- Bir bayinin kategori kurallarını toplu kaydeder: [{"kategori_id": "..", "tur": "pesin|veresiye|konsinye|''"}] (boş tur = kural kalkar)
create or replace function bayi_kategori_kurallari_toplu(p_musteri uuid, p_kurallar jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare k record; n int := 0;
begin
  perform yonetici_sart();
  for k in select * from jsonb_to_recordset(coalesce(p_kurallar, '[]'::jsonb)) as x(kategori_id uuid, tur text) loop
    if coalesce(k.tur, '') = '' then
      delete from bayi_kategori_kurallari where musteri_id = p_musteri and kategori_id = k.kategori_id;
    else
      if k.tur not in ('konsinye', 'pesin', 'veresiye') then raise exception 'Geçersiz satış şekli'; end if;
      insert into bayi_kategori_kurallari (musteri_id, kategori_id, tur) values (p_musteri, k.kategori_id, k.tur)
      on conflict (musteri_id, kategori_id) do update set tur = excluded.tur;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function bayi_kategori_kurallari_toplu from public, anon;
grant execute on function bayi_kategori_kurallari_toplu to authenticated, service_role;

-- Sipariş kalemi türü: yeni öncelik sırası
create or replace function bayi_kalem_tur_ata() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.tur := bayi_etkin_tur((select musteri_id from bayi_siparisleri where id = new.siparis_id), new.urun_id);
  return new;
end $$;

-- Bayi katalogu: bu bayiye geçerli tür
create or replace function bayi_odeme_turleri() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(u.id, bayi_etkin_tur(bayi_sart(), u.id)), '{}'::jsonb)
  from urunler u where u.aktif and bayi_sart() is not null
$$;

-- >>> supabase/migrations/20261129000011_bayi_rota_gunu.sql
-- =====================================================================
-- Moto ERP — 11. Bayinin rota günü (mal götürme / ziyaret günü): 1 = Pazartesi ... 7 = Pazar
-- =====================================================================
alter table musteriler add column if not exists rota_gunu smallint check (rota_gunu between 1 and 7);

-- >>> supabase/migrations/20261129000012_ceviri_onerileri.sql
-- =====================================================================
-- Moto ERP — 12. Arnavutça çeviri önerisi: görev Türkçe ad/açıklamadan öneri hazırlar,
-- Onay kuyruğuna düşer; yönetici onaylayınca ürünün BOŞ Arnavutça alanları dolar (dolu alana dokunulmaz).
-- =====================================================================
create table if not exists ceviri_onerileri (
  id uuid primary key default gen_random_uuid(),
  urun_id uuid not null references urunler(id) on delete cascade,
  ad_sq text not null default '',
  aciklama_sq text not null default '',
  olusturma timestamptz not null default now()
);
alter table ceviri_onerileri enable row level security;
drop policy if exists yonetici_hepsi on ceviri_onerileri;
drop policy if exists ortak_okur on ceviri_onerileri;
create policy yonetici_hepsi on ceviri_onerileri for all to authenticated using (yonetici_mi()) with check (yonetici_mi());
create policy ortak_okur on ceviri_onerileri for select to authenticated using (benim_rolum() = 'ortak');
drop trigger if exists ceviri_onerileri_kayit on ceviri_onerileri;
create trigger ceviri_onerileri_kayit after insert or update or delete on ceviri_onerileri for each row execute function islem_kaydet();
grant select, insert, update, delete on ceviri_onerileri to authenticated, service_role;
revoke all on ceviri_onerileri from anon;

-- onay_karar: çeviri önerisi onayı (7. migration'daki fonksiyonun tamamı + yeni dal)
create or replace function onay_karar(p_id uuid, p_onay boolean, p_not text default '', p_limit_onay boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare q onay_kuyrugu; n int;
begin
  perform yonetici_sart();
  select * into q from onay_kuyrugu where id = p_id for update;
  if q.id is null then raise exception 'Onay kaydı bulunamadı'; end if;
  if q.durum <> 'beklemede' then raise exception 'Bu iş zaten %', q.durum; end if;
  if q.kaynak_tablo = 'satislar' then
    if p_onay then perform satis_onayla(q.kaynak_id, p_limit_onay); else perform satis_iptal(q.kaynak_id, p_not); end if;
  elsif q.kaynak_tablo = 'bayi_siparisleri' then
    if p_onay then perform bayi_siparis_onayla(q.kaynak_id, p_limit_onay); else perform bayi_siparis_reddet(q.kaynak_id, p_not); end if;
  elsif q.kaynak_tablo = 'icerikler' then
    update icerikler set durum = case when p_onay then 'onayli' else 'reddedildi' end where id = q.kaynak_id;
    get diagnostics n = row_count;
    if n = 0 then raise exception 'İçerik kaydı bulunamadı; onay uygulanamadı'; end if;
  elsif q.kaynak_tablo = 'kampanyalar' then
    update kampanyalar set durum = case when p_onay then 'onayli' else 'iptal' end where id = q.kaynak_id;
    get diagnostics n = row_count;
    if n = 0 then raise exception 'Kampanya kaydı bulunamadı; onay uygulanamadı'; end if;
  elsif q.kaynak_tablo = 'ilanlar' then
    if p_onay then
      if not exists (select 1 from ilanlar i join urunler u on u.id = i.urun_id where i.id = q.kaynak_id and u.aktif) then
        raise exception 'Ürün satışta değil: ilan onaylanamaz';
      end if;
      update ilanlar set durum = 'yayinda', son_kontrol = now() where id = q.kaynak_id;
    end if;
  elsif q.kaynak_tablo = 'medya' then
    update medya set onayli = p_onay where id = q.kaynak_id;
    get diagnostics n = row_count;
    if n = 0 then raise exception 'Görsel kaydı bulunamadı; onay uygulanamadı'; end if;
  elsif q.kaynak_tablo = 'ceviri_onerileri' then
    if p_onay then
      -- sadece BOŞ Arnavutça alanlar dolar; elle yazılmış metin ezilmez
      update urunler u set ad_sq = case when u.ad_sq = '' then c.ad_sq else u.ad_sq end,
                           aciklama_sq = case when u.aciklama_sq = '' then c.aciklama_sq else u.aciklama_sq end
      from ceviri_onerileri c where c.id = q.kaynak_id and u.id = c.urun_id;
      get diagnostics n = row_count;
      if n = 0 then raise exception 'Çeviri önerisi ya da ürün bulunamadı; onay uygulanamadı'; end if;
    end if;
  elsif q.kaynak_tablo is not null then
    raise exception 'Bilinmeyen kayıt türü (%): onay uygulanamadı', q.kaynak_tablo;
  end if;
  update onay_kuyrugu set durum = case when p_onay then 'onaylandi'::onay_durumu else 'reddedildi'::onay_durumu end,
    karar_veren = auth.uid(), karar_notu = coalesce(p_not, ''), karar_zamani = now()
  where id = p_id and durum = 'beklemede';
end $$;

-- Kontrol: aşağıdaki satır 'KURULUM TAMAM' göstermeli
select 'KURULUM TAMAM' as sonuc,
  (select count(*) from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE') as tablo_sayisi,
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public') as fonksiyon_sayisi,
  (select count(*) from storage.buckets where id = 'medya') as gorsel_deposu;
