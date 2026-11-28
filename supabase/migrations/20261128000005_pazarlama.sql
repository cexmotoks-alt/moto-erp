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
