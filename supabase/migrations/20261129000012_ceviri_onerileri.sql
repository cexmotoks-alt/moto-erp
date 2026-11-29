-- =====================================================================
-- Moto ERP — 12. Arnavutça çeviri önerisi: görev Türkçe ad/açıklamadan öneri hazırlar,
-- Onay kuyruğuna düşer; yönetici onaylayınca ürünün BOŞ Arnavutça alanları dolar (dolu alana dokunulmaz).
-- =====================================================================
create table if not exists ceviri_onerileri (
  id uuid primary key default gen_random_uuid(),
  urun_id uuid not null references urunler(id) on delete cascade,
  ad_sq text not null default '',
  aciklama_sq text not null default '',
  olusturma timestamptz not null default now()
);
alter table ceviri_onerileri enable row level security;
drop policy if exists yonetici_hepsi on ceviri_onerileri;
drop policy if exists ortak_okur on ceviri_onerileri;
create policy yonetici_hepsi on ceviri_onerileri for all to authenticated using (yonetici_mi()) with check (yonetici_mi());
create policy ortak_okur on ceviri_onerileri for select to authenticated using (benim_rolum() = 'ortak');
drop trigger if exists ceviri_onerileri_kayit on ceviri_onerileri;
create trigger ceviri_onerileri_kayit after insert or update or delete on ceviri_onerileri for each row execute function islem_kaydet();
grant select, insert, update, delete on ceviri_onerileri to authenticated, service_role;
revoke all on ceviri_onerileri from anon;

-- onay_karar: çeviri önerisi onayı (7. migration'daki fonksiyonun tamamı + yeni dal)
create or replace function onay_karar(p_id uuid, p_onay boolean, p_not text default '', p_limit_onay boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare q onay_kuyrugu; n int;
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
    get diagnostics n = row_count;
    if n = 0 then raise exception 'İçerik kaydı bulunamadı; onay uygulanamadı'; end if;
  elsif q.kaynak_tablo = 'kampanyalar' then
    update kampanyalar set durum = case when p_onay then 'onayli' else 'iptal' end where id = q.kaynak_id;
    get diagnostics n = row_count;
    if n = 0 then raise exception 'Kampanya kaydı bulunamadı; onay uygulanamadı'; end if;
  elsif q.kaynak_tablo = 'ilanlar' then
    if p_onay then
      if not exists (select 1 from ilanlar i join urunler u on u.id = i.urun_id where i.id = q.kaynak_id and u.aktif) then
        raise exception 'Ürün satışta değil: ilan onaylanamaz';
      end if;
      update ilanlar set durum = 'yayinda', son_kontrol = now() where id = q.kaynak_id;
    end if;
  elsif q.kaynak_tablo = 'medya' then
    update medya set onayli = p_onay where id = q.kaynak_id;
    get diagnostics n = row_count;
    if n = 0 then raise exception 'Görsel kaydı bulunamadı; onay uygulanamadı'; end if;
  elsif q.kaynak_tablo = 'ceviri_onerileri' then
    if p_onay then
      -- sadece BOŞ Arnavutça alanlar dolar; elle yazılmış metin ezilmez
      update urunler u set ad_sq = case when u.ad_sq = '' then c.ad_sq else u.ad_sq end,
                           aciklama_sq = case when u.aciklama_sq = '' then c.aciklama_sq else u.aciklama_sq end
      from ceviri_onerileri c where c.id = q.kaynak_id and u.id = c.urun_id;
      get diagnostics n = row_count;
      if n = 0 then raise exception 'Çeviri önerisi ya da ürün bulunamadı; onay uygulanamadı'; end if;
    end if;
  elsif q.kaynak_tablo is not null then
    raise exception 'Bilinmeyen kayıt türü (%): onay uygulanamadı', q.kaynak_tablo;
  end if;
  update onay_kuyrugu set durum = case when p_onay then 'onaylandi'::onay_durumu else 'reddedildi'::onay_durumu end,
    karar_veren = auth.uid(), karar_notu = coalesce(p_not, ''), karar_zamani = now()
  where id = p_id and durum = 'beklemede';
end $$;
