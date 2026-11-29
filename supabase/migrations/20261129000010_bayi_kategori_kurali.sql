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
