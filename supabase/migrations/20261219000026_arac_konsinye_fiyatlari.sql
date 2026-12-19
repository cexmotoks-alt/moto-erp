-- =====================================================================
-- 26. Araç elemanı bayilerin konsinye fiyatlarını görür.
--   Seçilen bayi için: depoda/araçta/bayide olan her ürünün bayiye özel konsinye fiyatı,
--   bayideki konsinye adedi ve değeri. Maliyet ve tedarikçi bilgisi yoktur.
-- Tekrar çalışsa zarar vermez.
-- =====================================================================

create or replace function arac_konsinye_fiyatlari(p_musteri uuid) returns table (
  urun_id uuid, kod text, ad_tr text, fiyat_eur numeric, bayide int, aracta int, depoda int)
language sql stable security definer set search_path = public as $$
  select a.urun_id, a.kod::text, a.ad_tr::text, bayi_urun_fiyati(m.id, a.urun_id),
         coalesce(kd.adet, 0)::int, a.arac::int, a.depo::int
  from musteriler m
  cross join arac_stogu a
  left join konsinye_durumu kd on kd.musteri_id = m.id and kd.urun_id = a.urun_id
  where m.id = p_musteri and m.tip = 'bayi' and arac_gorur_mu()
    and (a.depo > 0 or coalesce(kd.adet, 0) > 0)
  order by coalesce(kd.adet, 0) > 0 desc, a.ad_tr
$$;
revoke execute on function arac_konsinye_fiyatlari from public, anon;
grant execute on function arac_konsinye_fiyatlari to authenticated, service_role;
