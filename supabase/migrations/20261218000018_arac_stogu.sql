-- =====================================================================
-- 18. Araç stoğu: depodaki malın ne kadarının dağıtım aracında olduğu.
--   - Araç, depo stoğunun BİR PARÇASIDIR: araca yüklemek depo adedini değiştirmez,
--     satış/konsinye/maliyet hesapları aynen çalışır. Araç adedi depo adedini aşamaz (yüklerken).
--   - Hareketler: yukleme (+), bosaltma (−; depoya geri koydum / araçtan sattım / verdim).
--   - Kayıt silinmez; yanlış yükleme "boşalt" ile geri alınır.
-- Tekrar çalışsa zarar vermez.
-- =====================================================================

create table if not exists arac_stok_hareketleri (
  id bigserial primary key,
  tarih timestamptz not null default now(),
  urun_id uuid not null references urunler(id) on delete restrict,
  tur text not null check (tur in ('yukleme', 'bosaltma')),
  degisim int not null check (degisim <> 0),
  aciklama text not null default '',
  kullanici uuid default auth.uid(),
  check ((tur = 'yukleme') = (degisim > 0))
);
create index if not exists arac_stok_hareketleri_urun on arac_stok_hareketleri (urun_id);

alter table arac_stok_hareketleri enable row level security;
drop policy if exists yonetici_hepsi on arac_stok_hareketleri;
drop policy if exists ortak_okur on arac_stok_hareketleri;
create policy yonetici_hepsi on arac_stok_hareketleri for all to authenticated using (yonetici_mi()) with check (yonetici_mi());
create policy ortak_okur on arac_stok_hareketleri for select to authenticated using (benim_rolum() = 'ortak');
grant select, insert, update, delete on arac_stok_hareketleri to authenticated, service_role;
grant usage, select on sequence arac_stok_hareketleri_id_seq to authenticated, service_role;
revoke all on arac_stok_hareketleri from anon;
drop trigger if exists arac_stok_hareketleri_kayit on arac_stok_hareketleri;
create trigger arac_stok_hareketleri_kayit after insert or update or delete on arac_stok_hareketleri for each row execute function islem_kaydet();
drop trigger if exists arac_stok_hareketleri_silme_yasak on arac_stok_hareketleri;
create trigger arac_stok_hareketleri_silme_yasak before delete on arac_stok_hareketleri for each row execute function silme_yasak();

-- Ürün başına: depo (sistem) ve araçtaki adet
create or replace view arac_stogu with (security_invoker = true) as
select sd.urun_id, sd.kod, sd.ad_tr, sd.ad_sq, sd.kategori_id, sd.aktif, sd.depo,
       coalesce(a.adet, 0)::int as arac,
       greatest(sd.depo - coalesce(a.adet, 0), 0)::int as depoda_kalan
from stok_durumu sd
left join (select urun_id, sum(degisim) as adet from arac_stok_hareketleri group by urun_id) a on a.urun_id = sd.urun_id;
grant select on arac_stogu to authenticated, service_role;
revoke all on arac_stogu from anon;

-- Kalem: [{"urun_id": "...", "adet": 3}, ...]  →  yüklenen/boşaltılan toplam adet
create or replace function arac_hareket(p_tur text, p_kalemler jsonb, p_aciklama text default '') returns int
language plpgsql security definer set search_path = public as $$
declare e jsonb; u urunler; adet int; depo int; arac int; toplam int := 0;
begin
  perform yonetici_sart();
  if p_tur not in ('yukleme', 'bosaltma') then raise exception 'Geçersiz araç hareketi'; end if;
  if jsonb_typeof(p_kalemler) <> 'array' or jsonb_array_length(p_kalemler) = 0 then raise exception 'En az bir ürün seçin'; end if;
  for e in select * from jsonb_array_elements(p_kalemler) loop
    select * into u from urunler where id = (e->>'urun_id')::uuid;
    if u.id is null then raise exception 'Ürün bulunamadı'; end if;
    adet := (e->>'adet')::int;
    if adet is null or adet < 1 or adet > 10000 then raise exception 'Adet geçersiz: %', u.ad_tr; end if;
    -- aynı ürün iki kez gelirse sırayla işlenir; kontrol her seferinde güncel toplamla yapılır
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
