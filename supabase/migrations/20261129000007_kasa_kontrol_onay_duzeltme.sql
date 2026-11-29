-- =====================================================================
-- Moto ERP — 7. Kasa bakiye kontrolü, kasa defteri, onay kuyruğu düzeltmesi
-- (eski migration dosyaları değiştirilmez; bu dosya üstüne ekler)
-- =====================================================================

-- ---------- Kasa bakiyesi: çıkış öncesi kontrol ----------
create or replace function kasa_bakiye_al(p_para para_birimi) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(case when yon = 'giris' then tutar else -tutar end), 0) from kasa_hareketleri where para = p_para
$$;

-- Yetersizse işlemi durdurur (Türkçe mesaj). Aynı anda iki çıkış çakışmasın diye kilit alır.
create or replace function kasa_yeterli_mi(p_para para_birimi, p_tutar numeric) returns void
language plpgsql security definer set search_path = public as $$
declare b numeric;
begin
  perform pg_advisory_xact_lock(hashtext('kasa_bakiye'));
  b := kasa_bakiye_al(p_para);
  if b < p_tutar then
    raise exception 'Kasada yeterli % yok. Kasadaki: % %, istenen: % %. İşlem yapılmadı.',
      p_para, round(b, 2), p_para, round(p_tutar, 2), p_para;
  end if;
end $$;
revoke execute on function kasa_bakiye_al, kasa_yeterli_mi from public, anon;
grant execute on function kasa_bakiye_al, kasa_yeterli_mi to authenticated, service_role;

-- Döviz bozdurma: bozdurulan € kasada yoksa reddeder
create or replace function doviz_bozdur(p_eur numeric, p_para para_birimi, p_alinan numeric,
  p_tarih date default current_date, p_aciklama text default '') returns numeric
language plpgsql security definer set search_path = public as $$
declare kur numeric;
begin
  perform yonetici_sart();
  if p_para = 'EUR' then raise exception 'EUR → EUR bozdurma olmaz'; end if;
  if p_eur <= 0 or p_alinan <= 0 then raise exception 'Tutarlar sıfırdan büyük olmalı'; end if;
  perform kasa_yeterli_mi('EUR', p_eur);
  kur := round(p_alinan / p_eur, 6);
  insert into kurlar (tarih, para, eur_karsiligi, kaynak, aciklama) values (p_tarih, p_para, kur, 'bozdurma', coalesce(p_aciklama, ''));
  insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo)
  values (p_tarih, 'cikis', 'doviz', p_eur, 'EUR', 1, 'Döviz bozdurma → ' || p_para, 'doviz'),
         (p_tarih, 'giris', 'doviz', p_alinan, p_para, kur, 'Döviz bozdurma ← EUR', 'doviz');
  return kur;
end $$;

-- Vadeli/koşullu ödeme: kasadan ödenecekse bakiye yetmeli
create or replace function odeme_yap(p_odeme uuid, p_tarih date default current_date, p_kasadan boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare o odemeler; kur numeric;
begin
  perform yonetici_sart();
  select * into o from odemeler where id = p_odeme for update;
  if o.id is null then raise exception 'Ödeme bulunamadı'; end if;
  if o.durum <> 'ACIK' then raise exception 'Ödeme zaten %', o.durum; end if;
  if p_kasadan then
    perform kasa_yeterli_mi(o.para, o.tutar);
    kur := kur_al(o.para, p_tarih);
    insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kaynak_id)
    values (p_tarih, 'cikis', case when o.sevkiyat_id is not null then 'nakliye' when o.siparis_id is not null then 'alim' else 'gider' end,
            o.tutar, o.para, kur, o.kod || ' ' || o.alacakli, 'odemeler', o.id);
  end if;
  update odemeler set durum = 'ODENDI', odeme_tarihi = p_tarih where id = p_odeme;
end $$;

-- Elle kasa hareketi: çıkışsa bakiye yetmeli
create or replace function kasa_hareketi_ekle(p_yon kasa_yonu, p_kategori text, p_tutar numeric, p_para para_birimi default 'EUR',
  p_aciklama text default '', p_tarih date default current_date) returns uuid
language plpgsql security definer set search_path = public as $$
declare kid uuid;
begin
  perform yonetici_sart();
  if p_kategori in ('satis', 'tahsilat', 'alim') then
    raise exception 'Satış, tahsilat ve alım kendi ekranından girilir (stok ve bakiye bağlantısı için)';
  end if;
  if coalesce(trim(p_aciklama), '') = '' then raise exception 'Açıklama zorunlu'; end if;
  if p_tutar is null or p_tutar <= 0 then raise exception 'Tutar sıfırdan büyük olmalı'; end if;
  if p_yon = 'cikis' then perform kasa_yeterli_mi(p_para, p_tutar); end if;
  insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo)
  values (p_tarih, p_yon, p_kategori, p_tutar, p_para, kur_al(p_para, p_tarih), p_aciklama, 'elle') returning id into kid;
  return kid;
end $$;


-- Kasaya yazılan HER çıkış (mal kabul masrafı, hızlı alım, ödeme, gider...) bakiye yetmiyorsa reddedilir.
-- Böylece hangi ekrandan ya da komuttan gelirse gelsin kasa kontrolsüz düşmez.
create or replace function kasa_cikis_kontrol() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.yon = 'cikis' then perform kasa_yeterli_mi(new.para, new.tutar); end if;
  return new;
end $$;
drop trigger if exists kasa_cikis_kontrol on kasa_hareketleri;
create trigger kasa_cikis_kontrol before insert on kasa_hareketleri for each row execute function kasa_cikis_kontrol();

-- ---------- Kasa defteri: her para biriminin kendi akan bakiyesiyle ----------
create or replace view kasa_defteri with (security_invoker = true) as
select id, tarih, olusturma, kategori, aciklama, para, kur,
       case when yon = 'giris' then tutar end as giris,
       case when yon = 'cikis' then tutar end as cikis,
       sum(case when yon = 'giris' then tutar else -tutar end) over (partition by para order by tarih, olusturma, id) as bakiye
from kasa_hareketleri;
revoke all on kasa_defteri from anon;
grant select on kasa_defteri to authenticated, service_role;

-- ---------- Onay kuyruğu: bilinmeyen kayıt türü sessizce "onaylandı" olmasın ----------
-- (6. migration uygulanmamış veritabanında da içerik/ilan/görsel/kampanya onayı çalışsın diye tam fonksiyon)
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
  elsif q.kaynak_tablo is not null then
    raise exception 'Bilinmeyen kayıt türü (%): onay uygulanamadı', q.kaynak_tablo;
  end if;
  update onay_kuyrugu set durum = case when p_onay then 'onaylandi'::onay_durumu else 'reddedildi'::onay_durumu end,
    karar_veren = auth.uid(), karar_notu = coalesce(p_not, ''), karar_zamani = now()
  where id = p_id and durum = 'beklemede';
end $$;
