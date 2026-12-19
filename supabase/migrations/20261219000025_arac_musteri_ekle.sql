-- =====================================================================
-- 25. Araç elemanı yeni müşteri kaydı açar.
--   - Ad, tür (perakende/bayi), telefon, şehir, not. Kod otomatik (MUS-xxx).
--   - Ticari şartlar (indirim, veresiye/konsinye limiti) 0 başlar; yönetici belirler.
--     Limit 0 olduğu için yeni müşteriye veresiye/konsinye, yönetici limit girene kadar yapılamaz.
--   - Aynı ad + telefonla ikinci kayıt açılmaz.
-- Tekrar çalışsa zarar vermez.
-- =====================================================================

create or replace function arac_musteri_ekle(p_ad text, p_tip text default 'perakende', p_telefon text default '',
  p_sehir text default '', p_not text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare mid uuid; v_ad text := trim(coalesce(p_ad, '')); tel text := trim(coalesce(p_telefon, '')); kim text;
begin
  perform arac_yetki_sart();
  if length(v_ad) < 2 then raise exception 'Müşteri adını yazın'; end if;
  if p_tip not in ('perakende', 'bayi') then raise exception 'Müşteri türü perakende veya bayi olmalı'; end if;
  perform pg_advisory_xact_lock(hashtext('musteri_ekle'));
  if exists (select 1 from musteriler m where lower(m.ad) = lower(v_ad)
             and (tel = '' or m.telefon = '' or regexp_replace(m.telefon, '\D', '', 'g') = regexp_replace(tel, '\D', '', 'g'))) then
    raise exception 'Bu adla kayıtlı müşteri zaten var: %. Listeden seçin.', v_ad;
  end if;
  select coalesce(nullif(p.ad, ''), 'araç elemanı') into kim from profiller p where p.id = auth.uid();
  insert into musteriler (ad, tip, telefon, sehir, notlar)
  values (left(v_ad, 120), p_tip::musteri_tipi, left(tel, 40), left(trim(coalesce(p_sehir, '')), 80),
          trim('Araçtan açıldı (' || coalesce(kim, 'yönetici') || '). ' || coalesce(p_not, '')))
  returning id into mid;
  return mid;
end $$;
revoke execute on function arac_musteri_ekle from public, anon;
grant execute on function arac_musteri_ekle to authenticated, service_role;
