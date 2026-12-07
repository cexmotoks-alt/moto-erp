-- =====================================================================
-- 14. Perakende mağaza: herkese açık katalog + kapıda ödemeli sipariş
--   - Müşteri giriş yapmadan sipariş verir (ad, telefon, şehir, adres). Ödeme: kapıda nakit.
--   - Fiyat her zaman veritabanındaki liste fiyatıdır (tarayıcıdan gelen fiyat kullanılmaz).
--   - Katalogda maliyet, tedarikçi, toptan fiyat YOKTUR (katalog_kodu toptan fiyat içerdiği için düz `kod` gösterilir).
--   - Akış: beklemede → (yönetici telefonla teyit eder) onaylandi → teslim_edildi (para alındı: peşin satış,
--     stok düşer, kasaya girer) | iptal (müşteri vazgeçti / teslim alınmadı).
--   - Teslimat ücreti sepette yazmaz; onay telefonunda bildirilir.
-- Tekrar çalışsa zarar vermez.
-- =====================================================================

do $$ begin
  create type perakende_siparis_durumu as enum ('beklemede', 'onaylandi', 'teslim_edildi', 'iptal');
exception when duplicate_object then null; end $$;

create sequence if not exists perakende_siparis_kod_seq;
create table if not exists perakende_siparisleri (
  id uuid primary key default gen_random_uuid(),
  kod text not null unique default ('PSP-' || lpad(nextval('perakende_siparis_kod_seq')::text, 5, '0')),
  tarih timestamptz not null default now(),
  ad text not null check (length(ad) between 2 and 100),
  telefon text not null check (telefon ~ '^\+?[0-9]{8,15}$'),
  sehir text not null check (length(sehir) between 2 and 60),
  adres text not null check (length(adres) between 5 and 300),
  notlar text not null default '',
  odeme text not null default 'kapida' check (odeme = 'kapida'),
  dil text not null default 'sq' check (dil in ('sq', 'tr')),
  durum perakende_siparis_durumu not null default 'beklemede',
  yonetici_notu text not null default '',
  satis_id uuid references satislar(id) on delete set null
);
create index if not exists perakende_siparisleri_durum on perakende_siparisleri (durum, tarih desc);
create index if not exists perakende_siparisleri_telefon on perakende_siparisleri (telefon, tarih desc);

create table if not exists perakende_siparis_kalemleri (
  id uuid primary key default gen_random_uuid(),
  siparis_id uuid not null references perakende_siparisleri(id) on delete cascade,
  urun_id uuid not null references urunler(id) on delete restrict,
  adet int not null check (adet between 1 and 20),
  birim_fiyat_eur numeric(12,2) not null check (birim_fiyat_eur > 0)
);

alter table perakende_siparisleri enable row level security;
alter table perakende_siparis_kalemleri enable row level security;
drop policy if exists yonetici_hepsi on perakende_siparisleri;
drop policy if exists ortak_okur on perakende_siparisleri;
drop policy if exists yonetici_hepsi on perakende_siparis_kalemleri;
drop policy if exists ortak_okur on perakende_siparis_kalemleri;
create policy yonetici_hepsi on perakende_siparisleri for all to authenticated using (yonetici_mi()) with check (yonetici_mi());
create policy ortak_okur on perakende_siparisleri for select to authenticated using (benim_rolum() = 'ortak');
create policy yonetici_hepsi on perakende_siparis_kalemleri for all to authenticated using (yonetici_mi()) with check (yonetici_mi());
create policy ortak_okur on perakende_siparis_kalemleri for select to authenticated using (benim_rolum() = 'ortak');
drop trigger if exists perakende_siparisleri_kayit on perakende_siparisleri;
create trigger perakende_siparisleri_kayit after insert or update or delete on perakende_siparisleri for each row execute function islem_kaydet();
grant select, insert, update, delete on perakende_siparisleri, perakende_siparis_kalemleri to authenticated, service_role;
revoke all on perakende_siparisleri, perakende_siparis_kalemleri from anon;

-- ---------- Herkese açık katalog (giriş gerekmez) ----------
-- Sadece satıştaki, liste fiyatı olan ürünler. Maliyet/tedarikçi/toptan fiyat yok.
create or replace function magaza_katalog() returns table (
  urun_id uuid, kod text, ad_tr text, ad_sq text, aciklama_tr text, aciklama_sq text, kategori_tr text, kategori_sq text,
  fiyat_eur numeric, stok_durumu text, gorsel_yol text, uyumlu_modeller text)
language sql stable security definer set search_path = public as $$
  select u.id, u.kod, u.ad_tr, u.ad_sq, u.aciklama_tr, u.aciklama_sq, k.ad_tr, k.ad_sq,
         u.liste_fiyat_eur,
         case when coalesce(sd.depo, 0) <= 0 then 'yok' when sd.depo < greatest(sd.min_stok, 1) then 'az' else 'var' end,
         md.yol,
         (select string_agg(mm.marka || ' ' || mm.model, ', ' order by mm.marka, mm.model)
            from urun_uyumlari uu join motor_modelleri mm on mm.id = uu.model_id where uu.urun_id = u.id)
  from urunler u
  left join kategoriler k on k.id = u.kategori_id
  left join stok_durumu sd on sd.urun_id = u.id
  left join medya md on md.id = u.ana_gorsel_id
  where u.aktif and coalesce(u.liste_fiyat_eur, 0) > 0
  order by k.sira nulls last, u.ad_tr
$$;
revoke execute on function magaza_katalog from public;
grant execute on function magaza_katalog to anon, authenticated, service_role;

-- ---------- Sipariş ver (giriş gerekmez) ----------
-- p_kalemler: [{"urun_id": "...", "adet": 2}]
create or replace function perakende_siparis_ver(p_ad text, p_telefon text, p_sehir text, p_adres text,
  p_kalemler jsonb, p_notlar text default '', p_dil text default 'sq') returns text
language plpgsql security definer set search_path = public as $$
declare sid uuid; skod text; e jsonb; u urunler; depo int; tel text; adet int; bekleyen int;
begin
  tel := regexp_replace(coalesce(p_telefon, ''), '[^0-9+]', '', 'g');
  if tel !~ '^\+?[0-9]{8,15}$' then raise exception 'Telefon numarası geçersiz'; end if;
  if length(trim(coalesce(p_ad, ''))) < 2 then raise exception 'Ad soyad eksik'; end if;
  if length(trim(coalesce(p_sehir, ''))) < 2 then raise exception 'Şehir eksik'; end if;
  if length(trim(coalesce(p_adres, ''))) < 5 then raise exception 'Adres eksik'; end if;
  if jsonb_typeof(p_kalemler) <> 'array' or jsonb_array_length(p_kalemler) = 0 then raise exception 'Sepet boş'; end if;
  if jsonb_array_length(p_kalemler) > 30 then raise exception 'Sepette çok fazla ürün var'; end if;
  -- Kötüye kullanım sınırı: aynı telefondan açık (teyit edilmemiş) en fazla 3 sipariş
  select count(*) into bekleyen from perakende_siparisleri where telefon = tel and durum = 'beklemede';
  if bekleyen >= 3 then raise exception 'Bu telefonla bekleyen siparişler var; sizi arayacağız'; end if;

  insert into perakende_siparisleri (ad, telefon, sehir, adres, notlar, dil)
  values (left(trim(p_ad), 100), tel, left(trim(p_sehir), 60), left(trim(p_adres), 300), left(coalesce(trim(p_notlar), ''), 500),
          case when p_dil = 'tr' then 'tr' else 'sq' end)
  returning id, kod into sid, skod;

  for e in select * from jsonb_array_elements(p_kalemler) loop
    adet := (e->>'adet')::int;
    if adet is null or adet < 1 or adet > 20 then raise exception 'Adet geçersiz'; end if;
    select * into u from urunler where id = (e->>'urun_id')::uuid and aktif and coalesce(liste_fiyat_eur, 0) > 0;
    if u.id is null then raise exception 'Ürün satışta değil'; end if;
    if exists (select 1 from perakende_siparis_kalemleri where siparis_id = sid and urun_id = u.id) then
      raise exception 'Aynı ürün sepette iki kez var';
    end if;
    select coalesce(sd.depo, 0) into depo from stok_durumu sd where sd.urun_id = u.id;
    if coalesce(depo, 0) < adet then raise exception 'Stokta yeterli yok: %', coalesce(nullif(u.ad_sq, ''), u.ad_tr); end if;
    insert into perakende_siparis_kalemleri (siparis_id, urun_id, adet, birim_fiyat_eur) values (sid, u.id, adet, u.liste_fiyat_eur);
  end loop;

  insert into onay_kuyrugu (tur, baslik, ozet, kaynak_tablo, kaynak_id, departman, olusturan)
  values ('perakende_siparisi', 'Kapıda ödeme siparişi ' || skod || ' — ' || left(trim(p_ad), 100) || ' (' || left(trim(p_sehir), 60) || ')',
          (select string_agg(k.adet || ' × ' || x.ad_tr, ', ') || ' · toplam ' || sum(k.adet * k.birim_fiyat_eur) || ' €'
             from perakende_siparis_kalemleri k join urunler x on x.id = k.urun_id where k.siparis_id = sid),
          'perakende_siparisleri', sid, 'satis', 'magaza');
  return skod;
end $$;
revoke execute on function perakende_siparis_ver from public;
grant execute on function perakende_siparis_ver to anon, authenticated, service_role;

-- ---------- Yönetici adımları ----------
create or replace function perakende_siparis_onayla(p_id uuid, p_not text default '') returns void
language plpgsql security definer set search_path = public as $$
declare ps perakende_siparisleri;
begin
  perform yonetici_sart();
  select * into ps from perakende_siparisleri where id = p_id for update;
  if ps.id is null then raise exception 'Sipariş bulunamadı'; end if;
  if ps.durum <> 'beklemede' then raise exception 'Sipariş zaten %', ps.durum; end if;
  update perakende_siparisleri set durum = 'onaylandi', yonetici_notu = coalesce(nullif(p_not, ''), yonetici_notu) where id = p_id;
  update onay_kuyrugu set durum = 'onaylandi', karar_veren = auth.uid(), karar_zamani = now(), karar_notu = coalesce(p_not, '')
  where kaynak_tablo = 'perakende_siparisleri' and kaynak_id = p_id and durum = 'beklemede';
end $$;

-- Teslim edildi ve para alındı → peşin satış (kanal: web): stok düşer, kasaya girer
create or replace function perakende_siparis_teslim(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare ps perakende_siparisleri; kal jsonb; sid uuid;
begin
  perform yonetici_sart();
  select * into ps from perakende_siparisleri where id = p_id for update;
  if ps.id is null then raise exception 'Sipariş bulunamadı'; end if;
  if ps.durum <> 'onaylandi' then raise exception 'Önce sipariş teyit edilmeli (durum: %)', ps.durum; end if;
  select jsonb_agg(jsonb_build_object('urun_id', urun_id, 'adet', adet, 'birim_fiyat', birim_fiyat_eur)) into kal
  from perakende_siparis_kalemleri where siparis_id = p_id;
  sid := satis_olustur(kal, 'pesin', 'web', null, 'EUR', current_date,
                       ps.kod || ' kapıda ödeme · ' || ps.ad || ' · ' || ps.sehir, 'magaza', true, false);
  update perakende_siparisleri set durum = 'teslim_edildi', satis_id = sid where id = p_id;
  return (select kod from satislar where id = sid);
end $$;

create or replace function perakende_siparis_iptal(p_id uuid, p_not text) returns void
language plpgsql security definer set search_path = public as $$
declare ps perakende_siparisleri;
begin
  perform yonetici_sart();
  select * into ps from perakende_siparisleri where id = p_id for update;
  if ps.id is null then raise exception 'Sipariş bulunamadı'; end if;
  if ps.durum not in ('beklemede', 'onaylandi') then raise exception 'Sipariş zaten %', ps.durum; end if;
  if length(trim(coalesce(p_not, ''))) = 0 then raise exception 'İptal nedeni yazın'; end if;
  update perakende_siparisleri set durum = 'iptal', yonetici_notu = p_not where id = p_id;
  update onay_kuyrugu set durum = 'reddedildi', karar_veren = auth.uid(), karar_zamani = now(), karar_notu = p_not
  where kaynak_tablo = 'perakende_siparisleri' and kaynak_id = p_id and durum = 'beklemede';
end $$;

revoke execute on function perakende_siparis_onayla, perakende_siparis_teslim, perakende_siparis_iptal from public, anon;
grant execute on function perakende_siparis_onayla, perakende_siparis_teslim, perakende_siparis_iptal to authenticated, service_role;

-- onay_karar: perakende siparişi dalı (12. migration'daki fonksiyonun tamamı + yeni dal)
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
  elsif q.kaynak_tablo = 'perakende_siparisleri' then
    if p_onay then perform perakende_siparis_onayla(q.kaynak_id, p_not);
    else perform perakende_siparis_iptal(q.kaynak_id, coalesce(nullif(trim(p_not), ''), 'Reddedildi')); end if;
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
