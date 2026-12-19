-- =====================================================================
-- 29. Araç ekranından sayım.
--   - Araç ekranında "Sayım" bölümü: her ürün için araçtaki ve depoda kalan GERÇEK adet girilir.
--   - Depo stoğu = araçtaki + depoda kalan olur (fark "sayim" hareketi, açıklama "Araç sayımı").
--   - Araç adedi girilen sayıya getirilir (fark yükleme/boşaltma hareketi olarak yazılır).
--   - Araç elemanı sayımı sadece ayarlar.arac_sayim_acik = true iken yapabilir; yönetici her zaman.
--     Kapatmak için: update ayarlar set deger = 'false' where anahtar = 'arac_sayim_acik';
-- Tekrar çalışsa zarar vermez.
-- =====================================================================

insert into ayarlar (anahtar, deger, aciklama)
values ('arac_sayim_acik', 'true', 'Araç elemanı araç ekranından sayım yapabilir mi')
on conflict (anahtar) do nothing;

create or replace function arac_sayim_acik_mi() returns boolean
language sql stable security definer set search_path = public as $$
  select arac_yetkili_mi() and (yonetici_mi()
    or coalesce((select deger = 'true'::jsonb from ayarlar where anahtar = 'arac_sayim_acik'), false))
$$;
revoke execute on function arac_sayim_acik_mi from public, anon;
grant execute on function arac_sayim_acik_mi to authenticated, service_role;

-- Kalem: [{"urun_id": "...", "arac": 6, "depoda": 4}, ...]  →  değişen ürün sayısı
create or replace function arac_sayim(p_kalemler jsonb, p_aciklama text default '') returns int
language plpgsql security definer set search_path = public as $$
declare e jsonb; u urunler; arac_yeni int; depoda int; arac_simdi int; depo_simdi int; fark int; n int := 0;
begin
  perform arac_islem_ac();
  if not arac_sayim_acik_mi() then raise exception 'YETKİ YOK: araç sayımı şu an kapalı (yönetici açar)' using errcode = '42501'; end if;
  if jsonb_typeof(p_kalemler) <> 'array' or jsonb_array_length(p_kalemler) = 0 then raise exception 'Sayımda değişen ürün yok'; end if;
  for e in select * from jsonb_array_elements(p_kalemler) loop
    select * into u from urunler where id = (e->>'urun_id')::uuid;
    if u.id is null then raise exception 'Ürün bulunamadı'; end if;
    arac_yeni := (e->>'arac')::int;
    depoda := (e->>'depoda')::int;
    if arac_yeni is null or arac_yeni < 0 or arac_yeni > 10000 then raise exception 'Araçtaki adet geçersiz: %', u.ad_tr; end if;
    if depoda is null or depoda < 0 or depoda > 100000 then raise exception 'Depoda kalan adet geçersiz: %', u.ad_tr; end if;
    perform pg_advisory_xact_lock(hashtext('arac:' || u.id::text));
    select coalesce(sum(degisim), 0) into arac_simdi from arac_stok_hareketleri where urun_id = u.id;
    select coalesce(sum(depo_degisim), 0) into depo_simdi from stok_hareketleri where urun_id = u.id;
    if arac_simdi = arac_yeni and depo_simdi = arac_yeni + depoda then continue; end if;
    perform sayim_duzelt(u.id, arac_yeni + depoda,
      left(format('Araç sayımı: araçta %s, depoda %s. %s', arac_yeni, depoda, coalesce(p_aciklama, '')), 300));
    fark := arac_yeni - arac_simdi;
    if fark <> 0 then
      insert into arac_stok_hareketleri (urun_id, tur, degisim, aciklama)
      values (u.id, case when fark > 0 then 'yukleme' else 'bosaltma' end, fark, left('Sayım. ' || coalesce(p_aciklama, ''), 300));
    end if;
    n := n + 1;
  end loop;
  perform arac_islem_kapat();
  return n;
end $$;
revoke execute on function arac_sayim from public, anon;
grant execute on function arac_sayim to authenticated, service_role;

-- Ekran listesi: sayımda tüm satıştaki ürünler de görünsün (stok 0 olsa da)
create or replace function arac_stok_listesi() returns table (
  urun_id uuid, kod text, ad_tr text, aktif boolean, depo int, arac int, depoda_kalan int, ilk boolean)
language sql stable security definer set search_path = public as $$
  select a.urun_id, a.kod::text, a.ad_tr::text, a.aktif, a.depo::int, a.arac::int, a.depoda_kalan::int,
         (a.aktif and not exists (select 1 from arac_stok_hareketleri h where h.urun_id = a.urun_id)) as ilk
  from arac_stogu a
  where arac_gorur_mu() and (a.depo > 0 or a.arac > 0 or a.aktif)
  order by a.ad_tr
$$;
