-- =====================================================================
-- 17. Standart bozuk para ve gün içi fişli harcama (kullanıcı kararı 05.12.2026)
--   - Çekmecede bırakılan bozuk para STANDART bir tutardır (ayarlar.cekmece_bozuk_para).
--     Yönetici belirler; çalışan görür. Gün sonunda çalışan bu tutarı bırakır, kalanı aktarılır.
--     (Çalışan yine de çekmecede "olması gereken" toplamı görmez: kör sayım.)
--   - Gün içinde harcama çekmeceden (günlük kasa) yapılır. Fiş varsa fotoğrafı eklenir; fişi olmayan
--     giderde açıklama yeterli (kullanıcı kararı). Yönetici listede fişsizleri ayrıca görür.
--     Fişler gizli depoda ("fisler"): çalışan sadece yükler, sadece yönetici görür.
--   - Çekmecede para yetmezse çalışana tutar gösterilmeden reddedilir.
-- Tekrar çalışsa zarar vermez.
-- =====================================================================

insert into ayarlar (anahtar, deger, aciklama)
values ('cekmece_bozuk_para', '0', 'Gün sonunda dükkan çekmecesinde bırakılan standart bozuk para (€)')
on conflict (anahtar) do nothing;

create or replace function bozuk_para_al() returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select (deger #>> '{}')::numeric from ayarlar where anahtar = 'cekmece_bozuk_para'), 0)
$$;

create or replace function bozuk_para_ayarla(p_tutar numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform yonetici_sart();
  if p_tutar is null or p_tutar < 0 then raise exception 'Tutar eksi olamaz'; end if;
  insert into ayarlar (anahtar, deger, aciklama) values ('cekmece_bozuk_para', to_jsonb(round(p_tutar, 2)), 'Gün sonunda dükkan çekmecesinde bırakılan standart bozuk para (€)')
  on conflict (anahtar) do update set deger = excluded.deger;
end $$;

-- Kasa ekranının çalışana gösterebileceği ayarlar (bakiye YOK)
create or replace function magaza_ayarlari() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform magaza_sart();
  return jsonb_build_object('bozuk_para_eur', bozuk_para_al());
end $$;

-- Çıkış kontrolü: günlük kasada para yetmezse çalışana tutar gösterilmez
create or replace function kasa_cikis_kontrol() returns trigger
language plpgsql security definer set search_path = public as $$
declare b numeric; g numeric;
begin
  if new.yon = 'cikis' then
    perform pg_advisory_xact_lock(hashtext('kasa_bakiye'));
    b := kasa_bakiye_al(new.para, new.kasa);
    if b < new.tutar then
      if new.kasa = 'gunluk' then
        if yonetici_mi() then
          raise exception 'Kasada yeterli % yok (günlük kasa / dükkan çekmecesi). Çekmecede: % %, istenen: % %. İşlem yapılmadı.',
            new.para, round(b, 2), new.para, round(new.tutar, 2), new.para;
        end if;
        raise exception 'Çekmecede bu harcama için yeterli para görünmüyor. İşlem yapılmadı; yöneticiye haber verin.';
      end if;
      g := kasa_bakiye_al(new.para, 'gunluk');
      raise exception 'Kasada yeterli % yok. Kasadaki: % %, istenen: % %.% İşlem yapılmadı.',
        new.para, round(b, 2), new.para, round(new.tutar, 2), new.para,
        case when g > 0 then format(' (%s %s dükkan çekmecesinde; önce gün sonu yapın.)', round(g, 2), new.para) else '' end;
    end if;
  end if;
  return new;
end $$;

-- ---------- Gün sonu: bırakılan = standart bozuk para (çalışan değiştiremez) ----------
create or replace function gun_sonu_yap(p_sayilan numeric, p_birakilan numeric default null, p_notlar text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare bek numeric; fark numeric; akt numeric; v_ad text; gid uuid; gkod text; birak numeric;
begin
  perform magaza_sart();
  if p_sayilan is null or p_sayilan < 0 then raise exception 'Sayılan tutar eksi olamaz'; end if;
  if yonetici_mi() and p_birakilan is not null then
    birak := p_birakilan;
    if birak < 0 or birak > p_sayilan then raise exception 'Çekmecede bırakılan tutar 0 ile sayılan tutar arasında olmalı'; end if;
  else
    birak := least(bozuk_para_al(), p_sayilan);
  end if;
  perform pg_advisory_xact_lock(hashtext('kasa_bakiye'));
  bek := kasa_bakiye_al('EUR', 'gunluk');
  fark := round(p_sayilan - bek, 2);
  akt := round(p_sayilan - birak, 2);
  select nullif(p.ad, '') into v_ad from profiller p where p.id = auth.uid();
  insert into gun_sonlari (olusturma, beklenen_eur, sayilan_eur, fark_eur, birakilan_eur, aktarilan_eur, yapan, notlar)
  values (clock_timestamp(), bek, p_sayilan, fark, birak, akt, coalesce(v_ad, case when auth.role() = 'service_role' then 'ops' else '' end), coalesce(p_notlar, ''))
  returning id, kod into gid, gkod;
  if fark <> 0 then
    insert into kasa_hareketleri (yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kaynak_id, kasa)
    values (case when fark > 0 then 'giris'::kasa_yonu else 'cikis'::kasa_yonu end, 'duzeltme', abs(fark), 'EUR', 1,
            gkod || ' sayım farkı (' || case when fark > 0 then 'fazla' else 'eksik' end || ')', 'gun_sonlari', gid, 'gunluk');
  end if;
  if akt > 0 then
    insert into kasa_hareketleri (yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kaynak_id, kasa)
    values ('cikis', 'aktarim', akt, 'EUR', 1, gkod || ' günlük kasadan toplam kasaya', 'gun_sonlari', gid, 'gunluk'),
           ('giris', 'aktarim', akt, 'EUR', 1, gkod || ' günlük kasadan toplam kasaya', 'gun_sonlari', gid, 'merkez');
  end if;
  return jsonb_build_object('kod', gkod, 'aktarilan_eur', akt, 'birakilan_eur', birak,
                            'fark_eur', case when yonetici_mi() then fark end, 'beklenen_eur', case when yonetici_mi() then bek end);
end $$;

-- ---------- Gün içi fişli harcama (çekmeceden) ----------
create sequence if not exists gunluk_gider_kod_seq;
create table if not exists gunluk_giderler (
  id uuid primary key default gen_random_uuid(),
  kod text not null unique default ('GDR-' || lpad(nextval('gunluk_gider_kod_seq')::text, 4, '0')),
  tarih date not null default current_date,
  tutar_eur numeric(12,2) not null check (tutar_eur > 0),
  aciklama text not null check (length(trim(aciklama)) > 0),
  fis_yol text,   -- gizli "fisler" deposundaki fotoğraf; fişi olmayan giderde boş
  yapan text not null default '',
  olusturma timestamptz not null default now()
);
alter table gunluk_giderler enable row level security;
drop policy if exists yonetici_hepsi on gunluk_giderler;
drop policy if exists ortak_okur on gunluk_giderler;
create policy yonetici_hepsi on gunluk_giderler for all to authenticated using (yonetici_mi()) with check (yonetici_mi());
create policy ortak_okur on gunluk_giderler for select to authenticated using (benim_rolum() = 'ortak');
grant select, insert, update, delete on gunluk_giderler to authenticated, service_role;
grant usage, select on sequence gunluk_gider_kod_seq to authenticated, service_role;
revoke all on gunluk_giderler from anon;
drop trigger if exists gunluk_giderler_kayit on gunluk_giderler;
create trigger gunluk_giderler_kayit after insert or update or delete on gunluk_giderler for each row execute function islem_kaydet();
drop trigger if exists gunluk_giderler_silme_yasak on gunluk_giderler;
create trigger gunluk_giderler_silme_yasak before delete on gunluk_giderler for each row execute function silme_yasak();

create or replace function gunluk_gider_ekle(p_tutar numeric, p_aciklama text, p_fis_yol text default null) returns text
language plpgsql security definer set search_path = public as $$
declare v_ad text; gid uuid; gkod text; var_mi boolean;
begin
  perform magaza_sart();
  if p_tutar is null or p_tutar <= 0 then raise exception 'Tutar sıfırdan büyük olmalı'; end if;
  if coalesce(trim(p_aciklama), '') = '' then raise exception 'Ne için harcandığını yazın'; end if;
  p_fis_yol := nullif(trim(coalesce(p_fis_yol, '')), '');
  if p_fis_yol is not null then
    if p_fis_yol not like 'fisler/%' then raise exception 'Fiş dosyası geçersiz'; end if;
    if to_regclass('storage.objects') is not null then
      execute 'select exists (select 1 from storage.objects where bucket_id = ''fisler'' and name = $1)' into var_mi using p_fis_yol;
      if not var_mi then raise exception 'Fiş fotoğrafı yüklenemedi, tekrar deneyin'; end if;
    end if;
  end if;
  select nullif(p.ad, '') into v_ad from profiller p where p.id = auth.uid();
  insert into gunluk_giderler (tutar_eur, aciklama, fis_yol, yapan)
  values (round(p_tutar, 2), trim(p_aciklama), p_fis_yol, coalesce(v_ad, case when auth.role() = 'service_role' then 'ops' else '' end))
  returning id, kod into gid, gkod;
  insert into kasa_hareketleri (yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kaynak_id, kasa)
  values ('cikis', 'dukkan_gider', round(p_tutar, 2), 'EUR', 1, gkod || case when p_fis_yol is null then ' (fişsiz) ' else ' (fişli) ' end || trim(p_aciklama), 'gunluk_giderler', gid, 'gunluk');
  return gkod;
end $$;

-- Gizli fiş deposu: çalışan ve yönetici yükler, sadece yönetici görür
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('fisler', 'fisler', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'])
    on conflict (id) do nothing;
    execute 'drop policy if exists fisler_magaza_yukler on storage.objects';
    execute 'drop policy if exists fisler_yonetici_gorur on storage.objects';
    execute $p$create policy fisler_magaza_yukler on storage.objects for insert to authenticated
      with check (bucket_id = 'fisler' and (public.yonetici_mi() or public.kasiyer_mi()))$p$;
    execute $p$create policy fisler_yonetici_gorur on storage.objects for select to authenticated
      using (bucket_id = 'fisler' and public.yonetici_mi())$p$;
  end if;
end $$;

revoke execute on function bozuk_para_al, bozuk_para_ayarla, magaza_ayarlari, gun_sonu_yap, gunluk_gider_ekle from public, anon;
grant execute on function bozuk_para_al, bozuk_para_ayarla, magaza_ayarlari, gun_sonu_yap, gunluk_gider_ekle to authenticated, service_role;
