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
