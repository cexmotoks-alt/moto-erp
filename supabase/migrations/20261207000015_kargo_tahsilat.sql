-- =====================================================================
-- 15. Kapıda ödeme kargo ile: parayı müşteriden kargo şirketi alır, kesintisini düşüp bize öder.
--   - Kargo şirketi bir müşteri kaydıdır (musteriler.kargo = true). Alacak, tahsilat, bakiye mevcut kurallarla çalışır.
--   - Kargoya verildi: kargo şirketine veresiye satış (kanal web) → stok düşer, KASA DEĞİŞMEZ, kargodan alacak doğar.
--   - Teslim edildi (kargo bildirdi): sadece durum. İade (müşteri almadı): satış iptal → stok geri, alacak kapanır.
--   - Kargo ödedi: yatan + kesinti kadar alacak kapanır; kasaya yatan girer (kesinti gider olarak yazılır).
--   - Elden teslim (kendimiz götürdük) eskisi gibi: peşin satış, kasaya girer.
-- Tekrar çalışsa zarar vermez.
-- =====================================================================

alter table musteriler add column if not exists kargo boolean not null default false;
alter type perakende_siparis_durumu add value if not exists 'kargoda' after 'onaylandi';
alter type perakende_siparis_durumu add value if not exists 'iade';
alter table perakende_siparisleri add column if not exists kargo_id uuid references musteriler(id) on delete restrict;

-- Kargo şirketi ekle
create or replace function kargo_firmasi_ekle(p_ad text) returns uuid
language plpgsql security definer set search_path = public as $$
declare mid uuid;
begin
  perform yonetici_sart();
  if length(trim(coalesce(p_ad, ''))) < 2 then raise exception 'Kargo firması adı yazın'; end if;
  if exists (select 1 from musteriler where kargo and lower(ad) = lower(trim(p_ad))) then raise exception 'Bu kargo firması zaten kayıtlı'; end if;
  insert into musteriler (ad, tip, kargo, notlar) values (trim(p_ad), 'perakende', true, 'Kapıda ödeme tahsilatı yapan kargo firması')
  returning id into mid;
  return mid;
end $$;

-- Kargoya verildi → kargo şirketine veresiye satış (alacak). Kasa değişmez.
create or replace function perakende_siparis_kargoya_ver(p_id uuid, p_kargo uuid) returns text
language plpgsql security definer set search_path = public as $$
declare ps perakende_siparisleri; kal jsonb; sid uuid;
begin
  perform yonetici_sart();
  select * into ps from perakende_siparisleri where id = p_id for update;
  if ps.id is null then raise exception 'Sipariş bulunamadı'; end if;
  if ps.durum <> 'onaylandi' then raise exception 'Önce sipariş teyit edilmeli (durum: %)', ps.durum; end if;
  if not exists (select 1 from musteriler where id = p_kargo and kargo and aktif) then raise exception 'Kargo firması seçin'; end if;
  select jsonb_agg(jsonb_build_object('urun_id', urun_id, 'adet', adet, 'birim_fiyat', birim_fiyat_eur)) into kal
  from perakende_siparis_kalemleri where siparis_id = p_id;
  -- kargo firmasının limiti yok: limit kontrolü atlanır (p_limit_onay = true)
  sid := satis_olustur(kal, 'veresiye', 'web', p_kargo, 'EUR', current_date,
                       ps.kod || ' kapıda ödeme (kargo) · ' || ps.ad || ' · ' || ps.sehir, 'magaza', true, true);
  update perakende_siparisleri set durum = 'kargoda', kargo_id = p_kargo, satis_id = sid where id = p_id;
  return (select kod from satislar where id = sid);
end $$;

-- Teslim: kargodaysa sadece durum; teyitli ve kargosuzsa elden teslim = peşin satış
create or replace function perakende_siparis_teslim(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare ps perakende_siparisleri; kal jsonb; sid uuid;
begin
  perform yonetici_sart();
  select * into ps from perakende_siparisleri where id = p_id for update;
  if ps.id is null then raise exception 'Sipariş bulunamadı'; end if;
  if ps.durum = 'kargoda' then
    update perakende_siparisleri set durum = 'teslim_edildi' where id = p_id;
    return (select kod from satislar where id = ps.satis_id);
  end if;
  if ps.durum <> 'onaylandi' then raise exception 'Önce sipariş teyit edilmeli (durum: %)', ps.durum; end if;
  select jsonb_agg(jsonb_build_object('urun_id', urun_id, 'adet', adet, 'birim_fiyat', birim_fiyat_eur)) into kal
  from perakende_siparis_kalemleri where siparis_id = p_id;
  sid := satis_olustur(kal, 'pesin', 'web', null, 'EUR', current_date,
                       ps.kod || ' elden teslim · ' || ps.ad || ' · ' || ps.sehir, 'magaza', true, false);
  update perakende_siparisleri set durum = 'teslim_edildi', satis_id = sid where id = p_id;
  return (select kod from satislar where id = sid);
end $$;

-- İade: müşteri teslim almadı, mal geri geldi → satış iptal (stok geri, kargodan alacak kapanır)
create or replace function perakende_siparis_iade(p_id uuid, p_not text) returns void
language plpgsql security definer set search_path = public as $$
declare ps perakende_siparisleri;
begin
  perform yonetici_sart();
  select * into ps from perakende_siparisleri where id = p_id for update;
  if ps.id is null then raise exception 'Sipariş bulunamadı'; end if;
  if ps.durum <> 'kargoda' then raise exception 'Sadece kargodaki sipariş iade edilir (durum: %)', ps.durum; end if;
  if length(trim(coalesce(p_not, ''))) = 0 then raise exception 'İade nedeni yazın'; end if;
  perform satis_iptal(ps.satis_id, 'İade ' || ps.kod || ': ' || p_not);
  update perakende_siparisleri set durum = 'iade', yonetici_notu = p_not where id = p_id;
end $$;

-- Kargo ödedi: alacaktan yatan + kesinti düşer; kasaya net yatan kalır, kesinti gider olarak yazılır
create or replace function kargo_odemesi(p_kargo uuid, p_yatan numeric, p_kesinti numeric default 0,
  p_tarih date default current_date, p_aciklama text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare tid uuid; ad text; kur numeric;
begin
  perform yonetici_sart();
  select m.ad into ad from musteriler m where id = p_kargo and kargo;
  if ad is null then raise exception 'Kargo firması bulunamadı'; end if;
  if coalesce(p_yatan, 0) < 0 or coalesce(p_kesinti, 0) < 0 or coalesce(p_yatan, 0) + coalesce(p_kesinti, 0) <= 0 then
    raise exception 'Yatan tutar ve kesinti eksi olamaz; toplamı sıfırdan büyük olmalı';
  end if;
  tid := tahsilat_ekle(p_kargo, p_yatan + coalesce(p_kesinti, 0), 'EUR', p_tarih,
                       trim('Kargo ödemesi ' || coalesce(p_aciklama, '')));
  if coalesce(p_kesinti, 0) > 0 then
    kur := kur_al('EUR', p_tarih);
    insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kaynak_id)
    values (p_tarih, 'cikis', 'gider', p_kesinti, 'EUR', kur, 'Kargo kesintisi (kapıda ödeme): ' || ad, 'tahsilatlar', tid);
  end if;
  return tid;
end $$;

revoke execute on function kargo_firmasi_ekle, perakende_siparis_kargoya_ver, perakende_siparis_iade, kargo_odemesi from public, anon;
grant execute on function kargo_firmasi_ekle, perakende_siparis_kargoya_ver, perakende_siparis_iade, kargo_odemesi to authenticated, service_role;
