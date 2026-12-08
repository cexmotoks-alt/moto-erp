-- Moto ERP — 16. Kataloglarda alt kategori: ürünün kendi kategorisinin yanında ANA kategorisi de döner.
-- Mağaza ve bayi ekranı önce ana kategoriyi (Kask), sonra alt kategoriyi (Full face kask) düğme olarak gösterir.

-- Bir kategorinin en üstteki (kök) kategorisi
create or replace function kok_kategori(p_id uuid) returns uuid
language sql stable set search_path = public as $$
  with recursive yol as (
    select id, ust_id from kategoriler where id = p_id
    union all
    select c.id, c.ust_id from kategoriler c join yol y on c.id = y.ust_id)
  select id from yol where ust_id is null limit 1
$$;

drop function if exists magaza_katalog();
create function magaza_katalog() returns table (
  urun_id uuid, kod text, ad_tr text, ad_sq text, aciklama_tr text, aciklama_sq text, kategori_tr text, kategori_sq text,
  fiyat_eur numeric, stok_durumu text, gorsel_yol text, uyumlu_modeller text, ana_kategori_tr text, ana_kategori_sq text)
language sql stable security definer set search_path = public as $$
  select u.id, u.kod, u.ad_tr, u.ad_sq, u.aciklama_tr, u.aciklama_sq, k.ad_tr, k.ad_sq,
         u.liste_fiyat_eur,
         case when coalesce(sd.depo, 0) <= 0 then 'yok' when sd.depo < greatest(sd.min_stok, 1) then 'az' else 'var' end,
         md.yol,
         (select string_agg(mm.marka || ' ' || mm.model, ', ' order by mm.marka, mm.model)
            from urun_uyumlari uu join motor_modelleri mm on mm.id = uu.model_id where uu.urun_id = u.id),
         ak.ad_tr, ak.ad_sq
  from urunler u
  left join kategoriler k on k.id = u.kategori_id
  left join kategoriler ak on ak.id = kok_kategori(u.kategori_id)
  left join stok_durumu sd on sd.urun_id = u.id
  left join medya md on md.id = u.ana_gorsel_id
  where u.aktif and coalesce(u.liste_fiyat_eur, 0) > 0
  order by ak.sira nulls last, k.sira nulls last, u.ad_tr
$$;
revoke execute on function magaza_katalog from public;
grant execute on function magaza_katalog to anon, authenticated, service_role;

drop function if exists bayi_katalog();
create function bayi_katalog() returns table (
  urun_id uuid, kod text, ad_tr text, ad_sq text, aciklama_tr text, aciklama_sq text, kategori_tr text, kategori_sq text,
  liste_fiyat_eur numeric, bayi_fiyat_eur numeric, stok_durumu text, gorsel_yol text, uyumlu_modeller text, koli_adet int,
  ana_kategori_tr text, ana_kategori_sq text)
language sql stable security definer set search_path = public as $$
  select u.id, u.katalog_kodu, u.ad_tr, u.ad_sq, u.aciklama_tr, u.aciklama_sq, k.ad_tr, k.ad_sq,
         u.liste_fiyat_eur, bayi_fiyati(u.toptan_fiyat_eur, u.liste_fiyat_eur, m.indirim_orani),
         case when sd.depo <= 0 then 'yok' when sd.depo < greatest(sd.min_stok, 1) then 'az' else 'var' end,
         md.yol,
         (select string_agg(mm.marka || ' ' || mm.model, ', ' order by mm.marka, mm.model)
            from urun_uyumlari uu join motor_modelleri mm on mm.id = uu.model_id where uu.urun_id = u.id),
         u.koli_adet,
         ak.ad_tr, ak.ad_sq
  from urunler u
  join musteriler m on m.id = bayi_sart()
  left join kategoriler k on k.id = u.kategori_id
  left join kategoriler ak on ak.id = kok_kategori(u.kategori_id)
  left join stok_durumu sd on sd.urun_id = u.id
  left join medya md on md.id = u.ana_gorsel_id
  where u.aktif
  order by ak.sira nulls last, k.sira nulls last, u.ad_tr
$$;
revoke execute on function bayi_katalog from public, anon;
grant execute on function bayi_katalog to authenticated, service_role;
