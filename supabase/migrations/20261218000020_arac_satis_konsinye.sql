-- =====================================================================
-- 20. Araçtan satış ve araçtan bayiye konsinye.
--   - Araçtan satış: normal satış kaydıdır (kanal 'arac'), onaylı yazılır: depo düşer, peşinse kasaya girer,
--     veresiyeyse müşteri borcuna yazılır. Aynı anda araç stoğundan düşülür.
--   - Araçtan konsinye: normal konsinye gönderimidir (limit kontrolü dahil); araç stoğundan da düşülür.
--   - İkisi de tek işlemdir: biri olmazsa hiçbiri yazılmaz. Araçta yeterli yoksa reddedilir.
-- Tekrar çalışsa zarar vermez.
-- =====================================================================

alter type satis_kanali add value if not exists 'arac';

-- Araçta yeterli var mı? (kalemler: [{"urun_id","adet"}]) — her ürün için kilitler ve kontrol eder
create or replace function arac_yeterli_mi(p_kalemler jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare r record; arac int;
begin
  if jsonb_typeof(p_kalemler) <> 'array' or jsonb_array_length(p_kalemler) = 0 then raise exception 'En az bir ürün seçin'; end if;
  for r in select (x->>'urun_id')::uuid as urun_id, sum((x->>'adet')::int) as adet
           from jsonb_array_elements(p_kalemler) x group by 1 loop
    perform pg_advisory_xact_lock(hashtext('arac:' || r.urun_id::text));
    select coalesce(sum(degisim), 0) into arac from arac_stok_hareketleri where urun_id = r.urun_id;
    if r.adet is null or r.adet < 1 then raise exception 'Adet geçersiz'; end if;
    if r.adet > arac then
      raise exception 'Araçta o kadar yok: % (araçta %)', (select ad_tr from urunler where id = r.urun_id), arac;
    end if;
  end loop;
end $$;
revoke execute on function arac_yeterli_mi from public, anon;

create or replace function arac_dus(p_kalemler jsonb, p_aciklama text) returns void
language sql security definer set search_path = public as $$
  insert into arac_stok_hareketleri (urun_id, tur, degisim, aciklama)
  select (x->>'urun_id')::uuid, 'bosaltma', -(x->>'adet')::int, left(coalesce(p_aciklama, ''), 300)
  from jsonb_array_elements(p_kalemler) x;
$$;
revoke execute on function arac_dus from public, anon;

-- Kalem: [{"urun_id","adet","birim_fiyat"}] · tür: pesin | veresiye · döner: satış kodu
create or replace function arac_satis(p_kalemler jsonb, p_tur satis_turu default 'pesin', p_musteri uuid default null,
  p_notlar text default '', p_olusturan text default '', p_limit_onay boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare sid uuid; skod text;
begin
  perform yonetici_sart();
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
  return skod;
end $$;
revoke execute on function arac_satis from public, anon;
grant execute on function arac_satis to authenticated, service_role;

create or replace function arac_konsinye(p_musteri uuid, p_kalemler jsonb, p_limit_onay boolean default false, p_aciklama text default '') returns void
language plpgsql security definer set search_path = public as $$
declare ad text;
begin
  perform yonetici_sart();
  select m.ad into ad from musteriler m where m.id = p_musteri;
  perform arac_yeterli_mi(p_kalemler);
  perform konsinye_gonder(p_musteri, p_kalemler, p_limit_onay, coalesce(nullif(p_aciklama, ''), 'Araçtan'));
  perform arac_dus(p_kalemler, 'Konsinye: ' || coalesce(ad, ''));
end $$;
revoke execute on function arac_konsinye from public, anon;
grant execute on function arac_konsinye to authenticated, service_role;

-- Telefondaki fiyat önerisi: araçtaki ürünlerin liste fiyatı ve her bayi için bayi fiyatı
create or replace function arac_fiyatlari() returns table (musteri_id uuid, urun_id uuid, fiyat_eur numeric)
language sql stable security definer set search_path = public as $$
  select null::uuid, a.urun_id, u.liste_fiyat_eur
  from arac_stogu a join urunler u on u.id = a.urun_id where a.arac > 0 and personel_mi()
  union all
  select m.id, a.urun_id, bayi_urun_fiyati(m.id, a.urun_id)
  from arac_stogu a cross join musteriler m where a.arac > 0 and m.tip = 'bayi' and m.aktif and personel_mi()
$$;
revoke execute on function arac_fiyatlari from public, anon;
grant execute on function arac_fiyatlari to authenticated, service_role;
