-- CEX Moto — 02.12.2026 ikinci güncelleme: açılış (devir) borcu. SQL Editor'e yapıştırıp Run. Tek işlem; tekrar çalışsa zarar vermez.
begin;
-- =====================================================================
-- 14. Açılış (devir) borcu ve kod sayaçları
--   - musteriler.acilis_borc_eur: sistemden önceki veresiye borcu (Excel devri 02.12.2026).
--     Müşteri bakiyesine eklenir; tahsilat girildikçe düşer. Stoğa ve kâra dokunmaz.
--   - Devirde ürün kodları eski PRD numarasından gelir (PRD-001 → 101 … PRD-039 → 139),
--     müşteri kodları eski MUS kodlarıyla aynı kalır. Yeni kayıtlar bunların üstünden devam eder.
-- Tekrar çalışsa zarar vermez.
-- =====================================================================
alter table musteriler add column if not exists acilis_borc_eur numeric(12,2) not null default 0 check (acilis_borc_eur >= 0);

create or replace view musteri_bakiyeleri with (security_invoker = true) as
with borc as (
  select musteri_id, sum(ciro_eur) as borc_eur from satis_detay where tur in ('veresiye', 'konsinye_satis') group by musteri_id
), odenen as (
  select musteri_id, sum(round(tutar / kur, 2)) as odenen_eur from tahsilatlar group by musteri_id
), kons as (
  select kd.musteri_id, sum(kd.adet)::int as konsinye_adet,
         sum(round(kd.adet * bayi_fiyati(u.toptan_fiyat_eur, u.liste_fiyat_eur, m.indirim_orani), 2)) as konsinye_deger_eur
  from konsinye_durumu kd join urunler u on u.id = kd.urun_id join musteriler m on m.id = kd.musteri_id
  group by kd.musteri_id
)
select m.id as musteri_id, m.kod, m.ad, m.tip, m.konsinye_limit_eur,
       m.acilis_borc_eur + coalesce(b.borc_eur, 0) - coalesce(o.odenen_eur, 0) as kalan_borc_eur,
       coalesce(k.konsinye_adet, 0) as konsinye_adet,
       coalesce(k.konsinye_deger_eur, 0) as konsinye_deger_eur,
       m.acilis_borc_eur + coalesce(b.borc_eur, 0) - coalesce(o.odenen_eur, 0) + coalesce(k.konsinye_deger_eur, 0) as risk_eur,
       case when m.konsinye_limit_eur > 0
            then round((m.acilis_borc_eur + coalesce(b.borc_eur, 0) - coalesce(o.odenen_eur, 0) + coalesce(k.konsinye_deger_eur, 0)) / m.konsinye_limit_eur, 4)
       end as limit_kullanimi
from musteriler m
left join borc b on b.musteri_id = m.id
left join odenen o on o.musteri_id = m.id
left join kons k on k.musteri_id = m.id;

select setval('urun_kod_seq', greatest(39, coalesce((select max(kod::int) - 100 from urunler where kod ~ '^[0-9]+$'), 0)));
select setval('musteri_kod_seq', greatest(18, coalesce((select max(substr(kod, 5)::int) from musteriler where kod ~ '^MUS-[0-9]+$'), 0)));
commit;
select 'tamam' as sonuc;
