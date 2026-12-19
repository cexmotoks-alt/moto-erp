-- CEX Moto: araç ilk yüklemesi (ilk sayım) — Supabase SQL Editor'e yapıştırıp Run
begin;
-- =====================================================================
-- 27. Araç ilk yüklemesi (ilk sayım).
--   - Bir ürün araca İLK kez yüklenirken eleman, sistemdeki depo adedinden fazlasını
--     koyabilir ve depoda kalan adedi de girer.
--   - Depo stoğu sayıma göre güncellenir: depo = araca konan + depoda kalan
--     (fark "sayim" hareketi olarak yazılır, açıklamada "Araç ilk sayım").
--   - Ürün bir kez araca yüklendikten sonra normal kural geçerlidir (depodakinden fazla yüklenemez).
-- Tekrar çalışsa zarar vermez.
-- =====================================================================

-- Ekran listesi: "ilk" = bu ürün araca hiç yüklenmedi. İlk ürünler depo 0 olsa da listelenir.
drop function if exists arac_stok_listesi();
create function arac_stok_listesi() returns table (
  urun_id uuid, kod text, ad_tr text, aktif boolean, depo int, arac int, depoda_kalan int, ilk boolean)
language sql stable security definer set search_path = public as $$
  select a.urun_id, a.kod::text, a.ad_tr::text, a.aktif, a.depo::int, a.arac::int, a.depoda_kalan::int,
         not exists (select 1 from arac_stok_hareketleri h where h.urun_id = a.urun_id) as ilk
  from arac_stogu a
  where arac_gorur_mu()
    and (a.depo > 0 or a.arac > 0 or not exists (select 1 from arac_stok_hareketleri h where h.urun_id = a.urun_id))
  order by a.ad_tr
$$;
revoke execute on function arac_stok_listesi from public, anon;
grant execute on function arac_stok_listesi to authenticated, service_role;

-- Kalem: [{"urun_id": "...", "adet": 6, "depoda": 4}, ...]
--   "depoda" olan kalem = ilk yükleme (sayım); olmayan kalem normal yükleme kuralıyla işlenir.
-- Dönüş: araca yüklenen toplam adet.
create or replace function arac_ilk_yukleme(p_kalemler jsonb, p_aciklama text default '') returns int
language plpgsql security definer set search_path = public as $$
declare e jsonb; u urunler; adet int; depoda int; toplam int := 0;
begin
  perform arac_islem_ac();
  if jsonb_typeof(p_kalemler) <> 'array' or jsonb_array_length(p_kalemler) = 0 then raise exception 'En az bir ürün seçin'; end if;
  for e in select * from jsonb_array_elements(p_kalemler) loop
    if not (e ? 'depoda') then
      toplam := toplam + arac_hareket('yukleme', jsonb_build_array(e), p_aciklama);
      continue;
    end if;
    select * into u from urunler where id = (e->>'urun_id')::uuid;
    if u.id is null then raise exception 'Ürün bulunamadı'; end if;
    adet := coalesce((e->>'adet')::int, 0);
    depoda := (e->>'depoda')::int;
    if adet < 0 or adet > 10000 then raise exception 'Adet geçersiz: %', u.ad_tr; end if;
    if depoda is null or depoda < 0 or depoda > 100000 then raise exception 'Depoda kalan adet geçersiz: %', u.ad_tr; end if;
    perform pg_advisory_xact_lock(hashtext('arac:' || u.id::text));
    if exists (select 1 from arac_stok_hareketleri where urun_id = u.id) then
      raise exception 'İlk sayım bir kez yapılır: % araca daha önce yüklendi', u.ad_tr;
    end if;
    perform sayim_duzelt(u.id, adet + depoda,
      left(format('Araç ilk sayım: araçta %s, depoda %s. %s', adet, depoda, coalesce(p_aciklama, '')), 300));
    if adet > 0 then
      insert into arac_stok_hareketleri (urun_id, tur, degisim, aciklama)
      values (u.id, 'yukleme', adet, left('İlk yükleme. ' || coalesce(p_aciklama, ''), 300));
      toplam := toplam + adet;
    end if;
  end loop;
  perform arac_islem_kapat();
  return toplam;
end $$;
revoke execute on function arac_ilk_yukleme from public, anon;
grant execute on function arac_ilk_yukleme to authenticated, service_role;
commit;
