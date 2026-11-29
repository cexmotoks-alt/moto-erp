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
-- =====================================================================
-- Moto ERP — 11. Bayinin rota günü (mal götürme / ziyaret günü): 1 = Pazartesi ... 7 = Pazar
-- =====================================================================
alter table musteriler add column if not exists rota_gunu smallint check (rota_gunu between 1 and 7);
