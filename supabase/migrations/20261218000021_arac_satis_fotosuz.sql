-- =====================================================================
-- 21. Araçtan satış fotoğraf istemez.
--   Araç stoğundaki ürün fotoğrafsız / liste fiyatsız (aktif değil) olsa da araçtan
--   peşin veya veresiye satılabilir; fiyat zaten satışta elle yazılır.
--   Mağaza, bayi paneli ve diğer satışlarda kural aynen geçerlidir.
-- Tekrar çalışsa zarar vermez.
-- =====================================================================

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

  if s.tur = 'pesin' then
    insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kaynak_id)
    values (s.tarih, 'giris', 'satis', toplam, s.para, s.kur, 'Satış ' || s.kod, 'satislar', s.id);
  end if;

  update satislar set durum = 'onayli', onay_zamani = now() where id = p_satis;
  update onay_kuyrugu set durum = 'onaylandi', karar_veren = auth.uid(), karar_zamani = now()
  where kaynak_tablo = 'satislar' and kaynak_id = p_satis and durum = 'beklemede';
  return jsonb_build_object('satis', s.kod, 'toplam', toplam, 'para', s.para, 'toplam_eur', toplam_eur);
end $$;
