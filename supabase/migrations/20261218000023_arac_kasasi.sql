-- =====================================================================
-- 23. Araç kasası: araçtan yapılan peşin satışın parası ayrı bir kasada durur.
--   - Araçtan peşin satış → araç kasasına giriş (ana kasa değişmez).
--   - Ana kasaya teslim (yönetici kaydeder): araç kasasından çıkar, ana kasaya 'arac_teslim' olarak girer.
--   - Araç kasası eksiye düşemez. Kayıt silinmez.
--   - Araçtan satış iptal edilirse para araç kasasındaysa oradan, teslim edildiyse ana kasadan geri çıkar.
--   - Araç elemanı araç kasasını ve müşteri borçlarını görür (ana kasayı, maliyeti görmez).
-- Tekrar çalışsa zarar vermez.
-- =====================================================================

create table if not exists arac_kasa_hareketleri (
  id bigserial primary key,
  tarih timestamptz not null default now(),
  yon kasa_yonu not null,
  tur text not null check (tur in ('satis', 'teslim', 'iptal', 'duzeltme')),
  tutar numeric(12,2) not null check (tutar > 0),
  aciklama text not null default '',
  kaynak_tablo text,
  kaynak_id uuid,
  kullanici uuid default auth.uid()
);
create index if not exists arac_kasa_hareketleri_kaynak on arac_kasa_hareketleri (kaynak_tablo, kaynak_id);

alter table arac_kasa_hareketleri enable row level security;
drop policy if exists yonetici_okur on arac_kasa_hareketleri;
drop policy if exists ortak_okur on arac_kasa_hareketleri;
-- yazma sadece fonksiyonlarla; doğrudan okuma yönetici ve ortak
create policy yonetici_okur on arac_kasa_hareketleri for select to authenticated using (yonetici_mi());
create policy ortak_okur on arac_kasa_hareketleri for select to authenticated using (benim_rolum() = 'ortak');
grant select on arac_kasa_hareketleri to authenticated;
grant select, insert on arac_kasa_hareketleri to service_role;
revoke all on arac_kasa_hareketleri from anon;
drop trigger if exists arac_kasa_hareketleri_kayit on arac_kasa_hareketleri;
create trigger arac_kasa_hareketleri_kayit after insert or update or delete on arac_kasa_hareketleri for each row execute function islem_kaydet();
drop trigger if exists arac_kasa_hareketleri_silme_yasak on arac_kasa_hareketleri;
create trigger arac_kasa_hareketleri_silme_yasak before delete on arac_kasa_hareketleri for each row execute function silme_yasak();

create or replace function arac_kasa_bakiye_al() returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(case when yon = 'giris' then tutar else -tutar end), 0) from arac_kasa_hareketleri
$$;
revoke execute on function arac_kasa_bakiye_al from public, anon, authenticated;

-- Araç kasası eksiye düşemez
create or replace function arac_kasa_cikis_kontrol() returns trigger
language plpgsql security definer set search_path = public as $$
declare b numeric;
begin
  if new.yon = 'cikis' then
    perform pg_advisory_xact_lock(hashtext('arac_kasa'));
    b := arac_kasa_bakiye_al();
    if b < new.tutar then
      raise exception 'Araç kasasında yeterli para yok. Araç kasasındaki: % €, istenen: % €. İşlem yapılmadı.', round(b, 2), round(new.tutar, 2);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists arac_kasa_cikis_kontrol on arac_kasa_hareketleri;
create trigger arac_kasa_cikis_kontrol before insert on arac_kasa_hareketleri for each row execute function arac_kasa_cikis_kontrol();

-- Ana kasaya yeni kategori: araç kasasından teslim
alter table kasa_hareketleri drop constraint if exists kasa_hareketleri_kategori_check;
alter table kasa_hareketleri add constraint kasa_hareketleri_kategori_check check (kategori in
  ('satis', 'tahsilat', 'alim', 'nakliye', 'gumruk', 'gider', 'doviz', 'sermaye', 'duzeltme', 'diger', 'arac_teslim'));

-- ---------- Ekran: araç kasası ve müşteri borçları ----------
create or replace function arac_kasa_ozet() returns table (bakiye_eur numeric, bugun_satis_eur numeric, son_teslim timestamptz)
language sql stable security definer set search_path = public as $$
  select arac_kasa_bakiye_al(),
         coalesce((select sum(tutar) from arac_kasa_hareketleri where tur = 'satis' and tarih >= date_trunc('day', now())), 0),
         (select max(tarih) from arac_kasa_hareketleri where tur = 'teslim')
  where arac_gorur_mu()
$$;
revoke execute on function arac_kasa_ozet from public, anon;
grant execute on function arac_kasa_ozet to authenticated, service_role;

create or replace function arac_kasa_defteri(p_adet int default 30) returns table (
  id bigint, tarih timestamptz, yon text, tur text, tutar numeric, aciklama text, bakiye numeric)
language sql stable security definer set search_path = public as $$
  select * from (
    select h.id, h.tarih, h.yon::text, h.tur, h.tutar, h.aciklama,
           sum(case when h.yon = 'giris' then h.tutar else -h.tutar end) over (order by h.tarih, h.id) as bakiye
    from arac_kasa_hareketleri h
  ) d where arac_gorur_mu()
  order by d.tarih desc, d.id desc limit least(greatest(coalesce(p_adet, 30), 1), 200)
$$;
revoke execute on function arac_kasa_defteri from public, anon;
grant execute on function arac_kasa_defteri to authenticated, service_role;

-- Müşteri borçları (araç elemanı da görür): açık veresiye borcu ve bayideki konsinye mal
create or replace function arac_musteri_borclari() returns table (
  musteri_id uuid, ad text, tip text, kalan_borc_eur numeric, konsinye_adet int, konsinye_deger_eur numeric)
language sql stable security definer set search_path = public as $$
  select b.musteri_id, b.ad::text, b.tip::text, round(b.kalan_borc_eur, 2), b.konsinye_adet, round(b.konsinye_deger_eur, 2)
  from musteri_bakiyeleri b join musteriler m on m.id = b.musteri_id
  where m.aktif and not m.kargo and (abs(b.kalan_borc_eur) >= 0.01 or b.konsinye_adet > 0) and arac_gorur_mu()
  order by b.kalan_borc_eur desc, b.ad
$$;
revoke execute on function arac_musteri_borclari from public, anon;
grant execute on function arac_musteri_borclari to authenticated, service_role;

-- ---------- Ana kasaya teslim (yönetici kaydeder: "teslim aldım") ----------
create or replace function arac_kasa_teslim(p_tutar numeric, p_aciklama text default '') returns numeric
language plpgsql security definer set search_path = public as $$
declare hid bigint;
begin
  perform pg_advisory_xact_lock(hashtext('arac_kasa'));
  if not yonetici_mi() then
    raise exception 'YETKİ YOK: teslimi ana kasayı tutan yönetici kaydeder' using errcode = '42501';
  end if;
  if p_tutar is null or p_tutar <= 0 then raise exception 'Teslim tutarı sıfırdan büyük olmalı'; end if;
  insert into arac_kasa_hareketleri (yon, tur, tutar, aciklama, kaynak_tablo)
  values ('cikis', 'teslim', round(p_tutar, 2), trim('Ana kasaya teslim ' || coalesce(p_aciklama, '')), 'kasa_hareketleri')
  returning id into hid;
  insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo)
  values (current_date, 'giris', 'arac_teslim', round(p_tutar, 2), 'EUR', 1, trim('Araç kasasından teslim ' || coalesce(p_aciklama, '')), 'arac_kasa_hareketleri');
  return arac_kasa_bakiye_al();
end $$;
revoke execute on function arac_kasa_teslim from public, anon;
grant execute on function arac_kasa_teslim to authenticated, service_role;

-- ---------- Satış onayı / iptali: araç kasası bağlantısı ----------
create or replace function satis_onayla(p_satis uuid, p_limit_onay boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s satislar; k record; mal numeric; toplam numeric := 0; toplam_eur numeric := 0;
begin
  perform yonetici_sart();
  select * into s from satislar where id = p_satis for update;
  if s.id is null then raise exception 'Satış bulunamadı'; end if;
  if s.durum <> 'taslak' then raise exception 'Satış zaten %', s.durum; end if;
  if not exists (select 1 from satis_kalemleri where satis_id = p_satis) then raise exception 'Satışta kalem yok'; end if;

  select sum(adet * birim_fiyat), sum(round(adet * birim_fiyat / s.kur, 2)) into toplam, toplam_eur
  from satis_kalemleri where satis_id = p_satis;

  if s.tur = 'veresiye' then
    perform limit_kontrol(s.musteri_id, toplam_eur, p_limit_onay);
  end if;

  for k in select sk.*, u.aktif, u.ad_tr from satis_kalemleri sk join urunler u on u.id = sk.urun_id where sk.satis_id = p_satis loop
    -- Araçtan satışta fotoğraf / liste fiyatı şartı yok (fiyat elle yazılır)
    if not k.aktif and s.kanal::text <> 'arac' then
      raise exception 'ÜRÜN AKTİF DEĞİL: % (görsel ve liste fiyatı olmadan satılamaz)', k.ad_tr;
    end if;
    mal := ortalama_maliyet(k.urun_id);
    update satis_kalemleri set birim_maliyet_eur = mal where id = k.id;
    if s.tur = 'konsinye_satis' then
      insert into stok_hareketleri (urun_id, tur, konsinye_degisim, musteri_id, birim_maliyet_eur, kaynak_tablo, kaynak_id, aciklama)
      values (k.urun_id, 'konsinye_satis', -k.adet, s.musteri_id, mal, 'satislar', s.id, s.kod);
    else
      insert into stok_hareketleri (urun_id, tur, depo_degisim, musteri_id, birim_maliyet_eur, kaynak_tablo, kaynak_id, aciklama)
      values (k.urun_id, 'satis', -k.adet, s.musteri_id, mal, 'satislar', s.id, s.kod);
    end if;
  end loop;

  if s.tur = 'pesin' and s.kanal::text = 'arac' then
    -- araçtan peşin satış: para araç kasasına girer (ana kasaya teslimle geçer)
    insert into arac_kasa_hareketleri (yon, tur, tutar, aciklama, kaynak_tablo, kaynak_id)
    values ('giris', 'satis', round(toplam / s.kur, 2), 'Satış ' || s.kod, 'satislar', s.id);
  elsif s.tur = 'pesin' then
    insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kaynak_id)
    values (s.tarih, 'giris', 'satis', toplam, s.para, s.kur, 'Satış ' || s.kod, 'satislar', s.id);
  end if;

  update satislar set durum = 'onayli', onay_zamani = now() where id = p_satis;
  update onay_kuyrugu set durum = 'onaylandi', karar_veren = auth.uid(), karar_zamani = now()
  where kaynak_tablo = 'satislar' and kaynak_id = p_satis and durum = 'beklemede';
  return jsonb_build_object('satis', s.kod, 'toplam', toplam, 'para', s.para, 'toplam_eur', toplam_eur);
end $$;

create or replace function satis_iptal(p_satis uuid, p_neden text) returns void
language plpgsql security definer set search_path = public as $$
declare s satislar; h record; ak numeric;
begin
  perform yonetici_sart();
  select * into s from satislar where id = p_satis for update;
  if s.durum = 'iptal' then raise exception 'Satış zaten iptal'; end if;
  if s.durum = 'onayli' then
    for h in select * from stok_hareketleri where kaynak_tablo = 'satislar' and kaynak_id = p_satis loop
      insert into stok_hareketleri (urun_id, tur, depo_degisim, konsinye_degisim, musteri_id, birim_maliyet_eur, kaynak_tablo, kaynak_id, aciklama)
      values (h.urun_id, case when h.tur = 'konsinye_satis' then 'konsinye_iade'::hareket_turu else 'musteri_iade'::hareket_turu end,
              -h.depo_degisim, -h.konsinye_degisim, h.musteri_id, h.birim_maliyet_eur, 'satislar', p_satis, 'İptal: ' || s.kod);
    end loop;
    insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kaynak_id)
    select current_date, 'cikis', 'duzeltme', tutar, para, kur, 'İptal: ' || s.kod, 'satislar', p_satis
    from kasa_hareketleri where kaynak_tablo = 'satislar' and kaynak_id = p_satis and yon = 'giris';
    -- araç kasasına girmiş para: araç kasasında hâlâ varsa oradan, teslim edildiyse ana kasadan geri çıkar
    select coalesce(sum(tutar), 0) into ak from arac_kasa_hareketleri
    where kaynak_tablo = 'satislar' and kaynak_id = p_satis and yon = 'giris';
    if ak > 0 then
      if arac_kasa_bakiye_al() >= ak then
        insert into arac_kasa_hareketleri (yon, tur, tutar, aciklama, kaynak_tablo, kaynak_id)
        values ('cikis', 'iptal', ak, 'İptal: ' || s.kod, 'satislar', p_satis);
      else
        insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kaynak_id)
        values (current_date, 'cikis', 'duzeltme', ak, 'EUR', 1, 'İptal (araç satışı, teslim edilmişti): ' || s.kod, 'satislar', p_satis);
      end if;
    end if;
  end if;
  update satislar set durum = 'iptal', notlar = trim(notlar || ' | İPTAL: ' || coalesce(p_neden, '')) where id = p_satis;
  update onay_kuyrugu set durum = 'reddedildi', karar_veren = auth.uid(), karar_zamani = now(), karar_notu = coalesce(p_neden, '')
  where kaynak_tablo = 'satislar' and kaynak_id = p_satis and durum = 'beklemede';
end $$;

-- Elle kasa hareketi: araç teslimi elle girilemez
create or replace function kasa_hareketi_ekle(p_yon kasa_yonu, p_kategori text, p_tutar numeric, p_para para_birimi default 'EUR',
  p_aciklama text default '', p_tarih date default current_date) returns uuid
language plpgsql security definer set search_path = public as $$
declare kid uuid;
begin
  perform yonetici_sart();
  if p_kategori in ('satis', 'tahsilat', 'alim', 'arac_teslim') then
    raise exception 'Satış, tahsilat, alım ve araç teslimi kendi ekranından girilir (stok ve bakiye bağlantısı için)';
  end if;
  if coalesce(trim(p_aciklama), '') = '' then raise exception 'Açıklama zorunlu'; end if;
  if p_tutar is null or p_tutar <= 0 then raise exception 'Tutar sıfırdan büyük olmalı'; end if;
  if p_yon = 'cikis' then perform kasa_yeterli_mi(p_para, p_tutar); end if;
  insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo)
  values (p_tarih, p_yon, p_kategori, p_tutar, p_para, kur_al(p_para, p_tarih), p_aciklama, 'elle') returning id into kid;
  return kid;
end $$;
