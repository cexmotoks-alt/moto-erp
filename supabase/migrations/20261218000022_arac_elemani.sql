-- =====================================================================
-- 22. Araç elemanı rolü ('arac').
--   - Araç elemanı SADECE araç bölümünü kullanır: araca yükler, depoya geri koyar,
--     araçtan satar (peşin/veresiye), araçtan bayiye konsinye verir.
--   - Maliyet, kasa, tedarikçi, müşteri borcu gibi hiçbir tabloyu okuyamaz; ekran verisi
--     yalnızca aşağıdaki fonksiyonlardan gelir (ürün adı, adet, satış fiyatı, müşteri adı).
--   - Limit aşımını araç elemanı geçemez ("yine de kaydet" sadece yöneticide çalışır).
--   - Araç işlemleri içindeki iç adımlar (satış, onay, konsinye) yönetici kontrolünü,
--     sadece bu işlem süresince ve sadece araç işlemi içinden geçer.
-- Tekrar çalışsa zarar vermez.
-- =====================================================================

alter type rol add value if not exists 'arac';

-- Araç işlemi yapabilir mi? (yönetici veya araç elemanı)
create or replace function arac_yetkili_mi() returns boolean
language sql stable security definer set search_path = public as $$
  select yonetici_mi() or coalesce(benim_rolum()::text = 'arac', false)
$$;

-- Araç ekranını görebilir mi? (yönetici, ortak, araç elemanı)
create or replace function arac_gorur_mu() returns boolean
language sql stable security definer set search_path = public as $$
  select personel_mi() or coalesce(benim_rolum()::text = 'arac', false)
$$;

create or replace function arac_yetki_sart() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not arac_yetkili_mi() then
    raise exception 'YETKİ YOK: bu işlemi sadece yönetici veya araç elemanı yapabilir' using errcode = '42501';
  end if;
end $$;

-- Yönetici kontrolü: araç işleminin içindeyken araç elemanını da kabul eder.
-- İşaret, araç fonksiyonları tarafından sadece o işlem (transaction) için ve o kullanıcı için konur.
create or replace function yonetici_sart() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if yonetici_mi() then return; end if;
  if coalesce(current_setting('moto.arac_islem', true), '') = coalesce(auth.uid()::text, '-')
     and benim_rolum()::text = 'arac' then
    return;
  end if;
  raise exception 'YETKİ YOK: bu işlemi sadece yönetici yapabilir' using errcode = '42501';
end $$;

create or replace function arac_islem_ac() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform arac_yetki_sart();
  perform set_config('moto.arac_islem', coalesce(auth.uid()::text, ''), true);
end $$;

create or replace function arac_islem_kapat() returns void
language sql security definer set search_path = public as $$
  select set_config('moto.arac_islem', '', true);
$$;

revoke execute on function arac_islem_ac from public, anon, authenticated;
revoke execute on function arac_islem_kapat from public, anon, authenticated;
revoke execute on function arac_yeterli_mi from public, anon, authenticated;
revoke execute on function arac_dus from public, anon, authenticated;

-- ---------- Ekran verisi ----------
create or replace function arac_stok_listesi() returns table (
  urun_id uuid, kod text, ad_tr text, aktif boolean, depo int, arac int, depoda_kalan int)
language sql stable security definer set search_path = public as $$
  select a.urun_id, a.kod::text, a.ad_tr::text, a.aktif, a.depo::int, a.arac::int, a.depoda_kalan::int
  from arac_stogu a
  where (a.depo > 0 or a.arac > 0) and arac_gorur_mu()
  order by a.ad_tr
$$;
revoke execute on function arac_stok_listesi from public, anon;
grant execute on function arac_stok_listesi to authenticated, service_role;

create or replace function arac_musteri_listesi() returns table (id uuid, ad text, tip text)
language sql stable security definer set search_path = public as $$
  select m.id, m.ad::text, m.tip::text from musteriler m
  where m.aktif and arac_gorur_mu()
  order by m.tip, m.ad
$$;
revoke execute on function arac_musteri_listesi from public, anon;
grant execute on function arac_musteri_listesi to authenticated, service_role;

create or replace function arac_fiyatlari() returns table (musteri_id uuid, urun_id uuid, fiyat_eur numeric)
language sql stable security definer set search_path = public as $$
  select null::uuid, a.urun_id, u.liste_fiyat_eur
  from arac_stogu a join urunler u on u.id = a.urun_id where a.arac > 0 and arac_gorur_mu()
  union all
  select m.id, a.urun_id, bayi_urun_fiyati(m.id, a.urun_id)
  from arac_stogu a cross join musteriler m where a.arac > 0 and m.tip = 'bayi' and m.aktif and arac_gorur_mu()
$$;
revoke execute on function arac_fiyatlari from public, anon;
grant execute on function arac_fiyatlari to authenticated, service_role;

-- ---------- İşlemler ----------
create or replace function arac_hareket(p_tur text, p_kalemler jsonb, p_aciklama text default '') returns int
language plpgsql security definer set search_path = public as $$
declare e jsonb; u urunler; adet int; depo int; arac int; toplam int := 0;
begin
  perform arac_yetki_sart();
  if p_tur not in ('yukleme', 'bosaltma') then raise exception 'Geçersiz araç hareketi'; end if;
  if jsonb_typeof(p_kalemler) <> 'array' or jsonb_array_length(p_kalemler) = 0 then raise exception 'En az bir ürün seçin'; end if;
  for e in select * from jsonb_array_elements(p_kalemler) loop
    select * into u from urunler where id = (e->>'urun_id')::uuid;
    if u.id is null then raise exception 'Ürün bulunamadı'; end if;
    adet := (e->>'adet')::int;
    if adet is null or adet < 1 or adet > 10000 then raise exception 'Adet geçersiz: %', u.ad_tr; end if;
    perform pg_advisory_xact_lock(hashtext('arac:' || u.id::text));
    select coalesce(sum(depo_degisim), 0) into depo from stok_hareketleri where urun_id = u.id;
    select coalesce(sum(degisim), 0) into arac from arac_stok_hareketleri where urun_id = u.id;
    if p_tur = 'yukleme' and arac + adet > depo then
      raise exception 'Depoda yeterli yok: % (depoda %, araçta zaten %)', u.ad_tr, depo, arac;
    end if;
    if p_tur = 'bosaltma' and adet > arac then
      raise exception 'Araçta o kadar yok: % (araçta %)', u.ad_tr, arac;
    end if;
    insert into arac_stok_hareketleri (urun_id, tur, degisim, aciklama)
    values (u.id, p_tur, case when p_tur = 'yukleme' then adet else -adet end, left(coalesce(p_aciklama, ''), 300));
    toplam := toplam + adet;
  end loop;
  return toplam;
end $$;
revoke execute on function arac_hareket from public, anon;
grant execute on function arac_hareket to authenticated, service_role;

create or replace function arac_satis(p_kalemler jsonb, p_tur satis_turu default 'pesin', p_musteri uuid default null,
  p_notlar text default '', p_olusturan text default '', p_limit_onay boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare sid uuid; skod text;
begin
  perform arac_islem_ac();
  if not yonetici_mi() then p_limit_onay := false; end if; -- limiti sadece yönetici geçer
  if p_tur not in ('pesin', 'veresiye') then raise exception 'Araçtan satış peşin veya veresiye olur'; end if;
  if p_tur = 'veresiye' and p_musteri is null then raise exception 'Veresiye satışta müşteri seçilmeli'; end if;
  if exists (select 1 from jsonb_array_elements(p_kalemler) x where coalesce((x->>'birim_fiyat')::numeric, -1) < 0) then
    raise exception 'Her ürünün satış fiyatını yazın';
  end if;
  perform arac_yeterli_mi(p_kalemler);
  sid := satis_olustur(p_kalemler, p_tur, 'arac'::satis_kanali, p_musteri, 'EUR', current_date,
                       coalesce(p_notlar, ''), coalesce(p_olusturan, ''), true, p_limit_onay);
  select kod into skod from satislar where id = sid;
  perform arac_dus(p_kalemler, 'Satış ' || skod);
  perform arac_islem_kapat();
  return skod;
end $$;
revoke execute on function arac_satis from public, anon;
grant execute on function arac_satis to authenticated, service_role;

create or replace function arac_konsinye(p_musteri uuid, p_kalemler jsonb, p_limit_onay boolean default false, p_aciklama text default '') returns void
language plpgsql security definer set search_path = public as $$
declare ad text;
begin
  perform arac_islem_ac();
  if not yonetici_mi() then p_limit_onay := false; end if;
  select m.ad into ad from musteriler m where m.id = p_musteri;
  perform arac_yeterli_mi(p_kalemler);
  perform konsinye_gonder(p_musteri, p_kalemler, p_limit_onay, coalesce(nullif(p_aciklama, ''), 'Araçtan'));
  perform arac_dus(p_kalemler, 'Konsinye: ' || coalesce(ad, ''));
  perform arac_islem_kapat();
end $$;
revoke execute on function arac_konsinye from public, anon;
grant execute on function arac_konsinye to authenticated, service_role;
