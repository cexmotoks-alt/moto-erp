-- =====================================================================
-- 31. Araç kasasında yol yardımın kendi yeri:
--   - Özet: bugünkü ve bu ayki peşin yol yardım geliri ayrı görünür.
--   - Kasa defteri türe göre süzülebilir (ör. sadece yol yardım).
-- Tekrar çalışsa zarar vermez.
-- =====================================================================

drop function if exists arac_kasa_ozet();
create or replace function arac_kasa_ozet() returns table (bakiye_eur numeric, bugun_satis_eur numeric, bugun_tahsilat_eur numeric,
  son_teslim timestamptz, bugun_yol_yardim_eur numeric, ay_yol_yardim_eur numeric, ay_yol_yardim_adet int)
language sql stable security definer set search_path = public as $$
  select arac_kasa_bakiye_al(),
         coalesce((select sum(tutar) from arac_kasa_hareketleri where tur = 'satis' and tarih >= date_trunc('day', now())), 0),
         coalesce((select sum(tutar) from arac_kasa_hareketleri where tur = 'tahsilat' and tarih >= date_trunc('day', now())), 0),
         (select max(tarih) from arac_kasa_hareketleri where tur = 'teslim'),
         coalesce((select sum(tutar_eur) from yol_yardimlari where odeme = 'pesin' and durum = 'tamam' and tarih >= date_trunc('day', now())), 0),
         coalesce((select sum(tutar_eur) from yol_yardimlari where odeme = 'pesin' and durum = 'tamam' and tarih >= date_trunc('month', now())), 0),
         (select count(*)::int from yol_yardimlari where durum = 'tamam' and tarih >= date_trunc('month', now()))
  where arac_gorur_mu()
$$;
revoke execute on function arac_kasa_ozet from public, anon;
grant execute on function arac_kasa_ozet to authenticated, service_role;

drop function if exists arac_kasa_defteri(int);
create or replace function arac_kasa_defteri(p_adet int default 30, p_kaynak text default null) returns table (
  id bigint, tarih timestamptz, yon text, tur text, tutar numeric, aciklama text, bakiye numeric)
language sql stable security definer set search_path = public as $$
  select d.id, d.tarih, d.yon, d.tur, d.tutar, d.aciklama, d.bakiye from (
    select h.id, h.tarih, h.yon::text, h.tur, h.tutar, h.aciklama, h.kaynak_tablo,
           sum(case when h.yon = 'giris' then h.tutar else -h.tutar end) over (order by h.tarih, h.id) as bakiye
    from arac_kasa_hareketleri h
  ) d where arac_gorur_mu() and (p_kaynak is null or d.kaynak_tablo = p_kaynak)
  order by d.tarih desc, d.id desc limit least(greatest(coalesce(p_adet, 30), 1), 200)
$$;
revoke execute on function arac_kasa_defteri from public, anon;
grant execute on function arac_kasa_defteri to authenticated, service_role;
