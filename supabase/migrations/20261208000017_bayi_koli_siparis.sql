-- Moto ERP — 17. Bayi siparişi KOLİ ile: bayi en az 1 koli alır, tane satış yok.
-- Kalem: {"urun_id": "...", "koli": 2}  → adet = koli × ürünün koli adedi (koli adedi tanımsızsa 1).
-- Eski biçim {"urun_id", "adet"} hâlâ kabul edilir ama adet koli adedinin katı olmalı.
create or replace function bayi_siparis_ver(p_kalemler jsonb, p_tur text default 'konsinye', p_notlar text default '') returns text
language plpgsql security definer set search_path = public as $$
declare m musteriler; sid uuid; skod text; e jsonb; u urunler; kat int; koli int; adet int;
begin
  select * into m from musteriler where id = bayi_sart();
  if jsonb_typeof(p_kalemler) <> 'array' or jsonb_array_length(p_kalemler) = 0 then raise exception 'Sepet boş'; end if;
  if p_tur not in ('konsinye', 'pesin', 'veresiye') then raise exception 'Geçersiz sipariş türü'; end if;
  insert into bayi_siparisleri (musteri_id, tur, notlar) values (m.id, p_tur, left(coalesce(p_notlar, ''), 500)) returning id, kod into sid, skod;
  for e in select * from jsonb_array_elements(p_kalemler) loop
    select * into u from urunler where id = (e->>'urun_id')::uuid and aktif;
    if u.id is null then raise exception 'Ürün satışta değil'; end if;
    kat := greatest(coalesce(u.koli_adet, 1), 1);
    if e ? 'koli' then
      koli := (e->>'koli')::int;
      if koli is null or koli < 1 or koli > 500 then raise exception 'Koli sayısı geçersiz: %', u.ad_tr; end if;
      adet := koli * kat;
    else
      adet := (e->>'adet')::int;
      if adet is null or adet < kat or adet % kat <> 0 then
        raise exception 'En az 1 koli ve koli katı sipariş verilir (% → koli içi %)', u.ad_tr, kat;
      end if;
    end if;
    if adet > 10000 then raise exception 'Adet çok yüksek: %', u.ad_tr; end if;
    if exists (select 1 from bayi_siparis_kalemleri where siparis_id = sid and urun_id = u.id) then
      raise exception 'Aynı ürün sepette iki kez var: %', u.ad_tr;
    end if;
    insert into bayi_siparis_kalemleri (siparis_id, urun_id, adet, birim_fiyat_eur)
    values (sid, u.id, adet, bayi_fiyati(u.toptan_fiyat_eur, u.liste_fiyat_eur, m.indirim_orani));
  end loop;
  insert into onay_kuyrugu (tur, baslik, ozet, kaynak_tablo, kaynak_id, departman, olusturan)
  values ('bayi_siparisi', 'Bayi siparişi ' || skod || ' — ' || m.ad,
          (select string_agg((k.adet / greatest(coalesce(x.koli_adet, 1), 1)) || ' koli (' || k.adet || ' adet) × ' || x.ad_tr, ', ')
             from bayi_siparis_kalemleri k join urunler x on x.id = k.urun_id where k.siparis_id = sid),
          'bayi_siparisleri', sid, 'satis', 'bayi:' || m.kod);
  return skod;
end $$;
revoke execute on function bayi_siparis_ver from public, anon;
grant execute on function bayi_siparis_ver to authenticated, service_role;
