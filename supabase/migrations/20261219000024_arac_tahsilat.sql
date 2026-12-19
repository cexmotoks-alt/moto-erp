-- =====================================================================
-- 24. Araçtan tahsilat: araç elemanı (veya yönetici) sahada müşteriden borç tahsil eder.
--   - Müşterinin borcundan düşer (tahsilatlar), para ARAÇ KASASINA girer (ana kasa değişmez).
--   - Ana kasaya, araç kasası teslimiyle geçer.
--   - Açık borçtan fazla tahsilat araçtan alınamaz (avans/fazla ödeme yönetici ekranından).
--   - Sadece EUR.
-- Tekrar çalışsa zarar vermez.
-- =====================================================================

alter table arac_kasa_hareketleri drop constraint if exists arac_kasa_hareketleri_tur_check;
alter table arac_kasa_hareketleri add constraint arac_kasa_hareketleri_tur_check
  check (tur in ('satis', 'tahsilat', 'teslim', 'iptal', 'duzeltme'));

create or replace function arac_tahsilat(p_musteri uuid, p_tutar numeric, p_aciklama text default '') returns numeric
language plpgsql security definer set search_path = public as $$
declare tid uuid; ad text; borc numeric; tutar numeric := round(coalesce(p_tutar, 0), 2);
begin
  perform arac_yetki_sart();
  select m.ad into ad from musteriler m where m.id = p_musteri and m.aktif and not m.kargo;
  if ad is null then raise exception 'Müşteri seçin'; end if;
  if tutar <= 0 then raise exception 'Tahsilat tutarı sıfırdan büyük olmalı'; end if;
  perform pg_advisory_xact_lock(hashtext('tahsilat:' || p_musteri::text));
  select coalesce(b.kalan_borc_eur, 0) into borc from musteri_bakiyeleri b where b.musteri_id = p_musteri;
  if tutar > round(coalesce(borc, 0), 2) then
    raise exception 'Tahsilat borçtan fazla: % borcu % €, yazılan % €', ad, round(coalesce(borc, 0), 2), tutar;
  end if;
  insert into tahsilatlar (musteri_id, tarih, tutar, para, kur, aciklama)
  values (p_musteri, current_date, tutar, 'EUR', 1, trim('Araçtan tahsilat ' || coalesce(p_aciklama, ''))) returning id into tid;
  insert into arac_kasa_hareketleri (yon, tur, tutar, aciklama, kaynak_tablo, kaynak_id)
  values ('giris', 'tahsilat', tutar, trim('Tahsilat: ' || ad || ' ' || coalesce(p_aciklama, '')), 'tahsilatlar', tid);
  return round(coalesce(borc, 0), 2) - tutar;
end $$;
revoke execute on function arac_tahsilat from public, anon;
grant execute on function arac_tahsilat to authenticated, service_role;

-- Özet: bugünkü tahsilat da görünsün
drop function if exists arac_kasa_ozet();
create or replace function arac_kasa_ozet() returns table (bakiye_eur numeric, bugun_satis_eur numeric, bugun_tahsilat_eur numeric, son_teslim timestamptz)
language sql stable security definer set search_path = public as $$
  select arac_kasa_bakiye_al(),
         coalesce((select sum(tutar) from arac_kasa_hareketleri where tur = 'satis' and tarih >= date_trunc('day', now())), 0),
         coalesce((select sum(tutar) from arac_kasa_hareketleri where tur = 'tahsilat' and tarih >= date_trunc('day', now())), 0),
         (select max(tarih) from arac_kasa_hareketleri where tur = 'teslim')
  where arac_gorur_mu()
$$;
revoke execute on function arac_kasa_ozet from public, anon;
grant execute on function arac_kasa_ozet to authenticated, service_role;
