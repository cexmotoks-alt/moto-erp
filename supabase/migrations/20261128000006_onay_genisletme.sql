-- =====================================================================
-- Moto ERP — 6. Onay kuyruğu: içerik ve ilan taslaklarını da onaylar/reddeder
-- =====================================================================
create or replace function onay_karar(p_id uuid, p_onay boolean, p_not text default '', p_limit_onay boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare q onay_kuyrugu;
begin
  perform yonetici_sart();
  select * into q from onay_kuyrugu where id = p_id for update;
  if q.id is null then raise exception 'Onay kaydı bulunamadı'; end if;
  if q.durum <> 'beklemede' then raise exception 'Bu iş zaten %', q.durum; end if;
  if q.kaynak_tablo = 'satislar' then
    if p_onay then perform satis_onayla(q.kaynak_id, p_limit_onay); else perform satis_iptal(q.kaynak_id, p_not); end if;
  elsif q.kaynak_tablo = 'bayi_siparisleri' then
    if p_onay then perform bayi_siparis_onayla(q.kaynak_id, p_limit_onay); else perform bayi_siparis_reddet(q.kaynak_id, p_not); end if;
  elsif q.kaynak_tablo = 'icerikler' then
    update icerikler set durum = case when p_onay then 'onayli' else 'reddedildi' end where id = q.kaynak_id;
  elsif q.kaynak_tablo = 'kampanyalar' then
    update kampanyalar set durum = case when p_onay then 'onayli' else 'iptal' end where id = q.kaynak_id;
  elsif q.kaynak_tablo = 'ilanlar' then
    if p_onay then
      -- ilan sadece satıştaki (görselli, fiyatlı) ürün için onaylanabilir
      if not exists (select 1 from ilanlar i join urunler u on u.id = i.urun_id where i.id = q.kaynak_id and u.aktif) then
        raise exception 'Ürün satışta değil: ilan onaylanamaz';
      end if;
      update ilanlar set durum = 'yayinda', son_kontrol = now() where id = q.kaynak_id;
    end if;
  elsif q.kaynak_tablo = 'medya' then
    update medya set onayli = p_onay where id = q.kaynak_id;
  end if;
  update onay_kuyrugu set durum = case when p_onay then 'onaylandi'::onay_durumu else 'reddedildi'::onay_durumu end,
    karar_veren = auth.uid(), karar_notu = coalesce(p_not, ''), karar_zamani = now()
  where id = p_id and durum = 'beklemede';
end $$;
