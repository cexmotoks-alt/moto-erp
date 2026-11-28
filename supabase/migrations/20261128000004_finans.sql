-- =====================================================================
-- Moto ERP — 4. Finans işlemleri: döviz bozdurma (gerçek kur), vadeli ödeme kapatma,
-- elle kasa hareketi.
-- =====================================================================

-- "2.200 € bozdurdum, 123.000 TL aldım": kasadan EUR çıkar, TL girer, gerçek kur kaydedilir.
create or replace function doviz_bozdur(p_eur numeric, p_para para_birimi, p_alinan numeric,
  p_tarih date default current_date, p_aciklama text default '') returns numeric
language plpgsql security definer set search_path = public as $$
declare kur numeric;
begin
  perform yonetici_sart();
  if p_para = 'EUR' then raise exception 'EUR → EUR bozdurma olmaz'; end if;
  if p_eur <= 0 or p_alinan <= 0 then raise exception 'Tutarlar sıfırdan büyük olmalı'; end if;
  kur := round(p_alinan / p_eur, 6);
  insert into kurlar (tarih, para, eur_karsiligi, kaynak, aciklama) values (p_tarih, p_para, kur, 'bozdurma', coalesce(p_aciklama, ''));
  insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo)
  values (p_tarih, 'cikis', 'doviz', p_eur, 'EUR', 1, 'Döviz bozdurma → ' || p_para, 'doviz'),
         (p_tarih, 'giris', 'doviz', p_alinan, p_para, kur, 'Döviz bozdurma ← EUR', 'doviz');
  return kur;
end $$;

-- Vadeli/koşullu ödemeyi kapat: kasadan çıkar ve durumu ODENDI yap
create or replace function odeme_yap(p_odeme uuid, p_tarih date default current_date, p_kasadan boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare o odemeler; kur numeric;
begin
  perform yonetici_sart();
  select * into o from odemeler where id = p_odeme for update;
  if o.durum <> 'ACIK' then raise exception 'Ödeme zaten %', o.durum; end if;
  if p_kasadan then
    kur := kur_al(o.para, p_tarih);
    insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kaynak_id)
    values (p_tarih, 'cikis', case when o.sevkiyat_id is not null then 'nakliye' when o.siparis_id is not null then 'alim' else 'gider' end,
            o.tutar, o.para, kur, o.kod || ' ' || o.alacakli, 'odemeler', o.id);
  end if;
  update odemeler set durum = 'ODENDI', odeme_tarihi = p_tarih where id = p_odeme;
end $$;

-- Elle kasa hareketi (gider, sermaye, düzeltme...) — kur otomatik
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
  insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo)
  values (p_tarih, p_yon, p_kategori, p_tutar, p_para, kur_al(p_para, p_tarih), p_aciklama, 'elle') returning id into kid;
  return kid;
end $$;

revoke execute on function doviz_bozdur, odeme_yap, kasa_hareketi_ekle from public, anon;
grant execute on function doviz_bozdur, odeme_yap, kasa_hareketi_ekle to authenticated, service_role;
