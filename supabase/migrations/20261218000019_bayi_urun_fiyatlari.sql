-- =====================================================================
-- 19. Bayiye özel ürün fiyatı (konsinye / bayi fiyatı).
--   - Bir bayi için bir ürüne özel fiyat girilmişse bayi fiyatı odur; yoksa eski kural (toptan fiyat,
--     o da yoksa liste × (1 − bayi indirimi)).
--   - Kullanıldığı yerler: konsinye değeri ve limit (musteri_bakiyeleri, konsinye_gonder),
--     bayi kataloğu ve bayi siparişi.
--   - İlk veriler Sheets konsinye sekmelerinden gelir (scripts/sheets-konsinye-esitle.ts).
-- Tekrar çalışsa zarar vermez.
-- =====================================================================

create table if not exists bayi_urun_fiyatlari (
  musteri_id uuid not null references musteriler(id) on delete restrict,
  urun_id uuid not null references urunler(id) on delete restrict,
  fiyat_eur numeric(12,2) not null check (fiyat_eur >= 0),
  aciklama text not null default '',
  guncelleme timestamptz not null default now(),
  primary key (musteri_id, urun_id)
);
alter table bayi_urun_fiyatlari enable row level security;
drop policy if exists yonetici_hepsi on bayi_urun_fiyatlari;
drop policy if exists ortak_okur on bayi_urun_fiyatlari;
create policy yonetici_hepsi on bayi_urun_fiyatlari for all to authenticated using (yonetici_mi()) with check (yonetici_mi());
create policy ortak_okur on bayi_urun_fiyatlari for select to authenticated using (benim_rolum() = 'ortak');
grant select, insert, update, delete on bayi_urun_fiyatlari to authenticated, service_role;
revoke all on bayi_urun_fiyatlari from anon;
drop trigger if exists bayi_urun_fiyatlari_kayit on bayi_urun_fiyatlari;
create trigger bayi_urun_fiyatlari_kayit after insert or update or delete on bayi_urun_fiyatlari for each row execute function islem_kaydet();

-- Tek kural: bu bayinin bu ürün için ödeyeceği birim fiyat
create or replace function bayi_urun_fiyati(p_musteri uuid, p_urun uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select f.fiyat_eur from bayi_urun_fiyatlari f where f.musteri_id = p_musteri and f.urun_id = p_urun),
    (select bayi_fiyati(u.toptan_fiyat_eur, u.liste_fiyat_eur, m.indirim_orani)
       from urunler u, musteriler m where u.id = p_urun and m.id = p_musteri))
$$;
revoke execute on function bayi_urun_fiyati from public, anon;
grant execute on function bayi_urun_fiyati to authenticated, service_role;

create or replace view musteri_bakiyeleri with (security_invoker = true) as
with borc as (
  select musteri_id, sum(ciro_eur) as borc_eur from satis_detay where tur in ('veresiye', 'konsinye_satis') group by musteri_id
), odenen as (
  select musteri_id, sum(round(tutar / kur, 2)) as odenen_eur from tahsilatlar group by musteri_id
), kons as (
  select kd.musteri_id, sum(kd.adet)::int as konsinye_adet,
         sum(round(kd.adet * bayi_urun_fiyati(m.id, u.id), 2)) as konsinye_deger_eur
  from konsinye_durumu kd join urunler u on u.id = kd.urun_id join musteriler m on m.id = kd.musteri_id
  group by kd.musteri_id
)
select m.id as musteri_id, m.kod, m.ad, m.tip, m.konsinye_limit_eur,
       coalesce(b.borc_eur, 0) - coalesce(o.odenen_eur, 0) as kalan_borc_eur,
       coalesce(k.konsinye_adet, 0) as konsinye_adet,
       coalesce(k.konsinye_deger_eur, 0) as konsinye_deger_eur,
       coalesce(b.borc_eur, 0) - coalesce(o.odenen_eur, 0) + coalesce(k.konsinye_deger_eur, 0) as risk_eur,
       case when m.konsinye_limit_eur > 0
            then round((coalesce(b.borc_eur, 0) - coalesce(o.odenen_eur, 0) + coalesce(k.konsinye_deger_eur, 0)) / m.konsinye_limit_eur, 4)
       end as limit_kullanimi
from musteriler m
left join borc b on b.musteri_id = m.id
left join odenen o on o.musteri_id = m.id
left join kons k on k.musteri_id = m.id;

create or replace function konsinye_gonder(p_musteri uuid, p_kalemler jsonb, p_limit_onay boolean default false, p_aciklama text default '') returns void
language plpgsql security definer set search_path = public as $$
declare e jsonb; deger numeric := 0; ind numeric;
begin
  perform yonetici_sart();
  select indirim_orani into ind from musteriler where id = p_musteri and tip = 'bayi';
  if ind is null then raise exception 'Konsinye sadece bayiye gönderilir'; end if;
  select coalesce(sum((x->>'adet')::int * bayi_urun_fiyati(p_musteri, u.id)), 0) into deger
  from jsonb_array_elements(p_kalemler) x join urunler u on u.id = (x->>'urun_id')::uuid;
  perform limit_kontrol(p_musteri, deger, p_limit_onay);
  for e in select * from jsonb_array_elements(p_kalemler) loop
    insert into stok_hareketleri (urun_id, tur, depo_degisim, konsinye_degisim, musteri_id, kaynak_tablo, aciklama)
    values ((e->>'urun_id')::uuid, 'konsinye_cikis', -(e->>'adet')::int, (e->>'adet')::int, p_musteri, 'konsinye', coalesce(p_aciklama, ''));
  end loop;
end $$;

create or replace function bayi_katalog() returns table (
  urun_id uuid, kod text, ad_tr text, ad_sq text, aciklama_tr text, aciklama_sq text, kategori_tr text, kategori_sq text,
  liste_fiyat_eur numeric, bayi_fiyat_eur numeric, stok_durumu text, gorsel_yol text, uyumlu_modeller text, koli_adet int,
  ana_kategori_tr text, ana_kategori_sq text)
language sql stable security definer set search_path = public as $$
  select u.id, u.katalog_kodu, u.ad_tr, u.ad_sq, u.aciklama_tr, u.aciklama_sq, k.ad_tr, k.ad_sq,
         u.liste_fiyat_eur, bayi_urun_fiyati(m.id, u.id),
         case when sd.depo <= 0 then 'yok' when sd.depo < greatest(sd.min_stok, 1) then 'az' else 'var' end,
         md.yol,
         (select string_agg(mm.marka || ' ' || mm.model, ', ' order by mm.marka, mm.model)
            from urun_uyumlari uu join motor_modelleri mm on mm.id = uu.model_id where uu.urun_id = u.id),
         u.koli_adet,
         ak.ad_tr, ak.ad_sq
  from urunler u
  join musteriler m on m.id = bayi_sart()
  left join kategoriler k on k.id = u.kategori_id
  left join kategoriler ak on ak.id = kok_kategori(u.kategori_id)
  left join stok_durumu sd on sd.urun_id = u.id
  left join medya md on md.id = u.ana_gorsel_id
  where u.aktif
  order by ak.sira nulls last, k.sira nulls last, u.ad_tr
$$;
revoke execute on function bayi_katalog from public, anon;
grant execute on function bayi_katalog to authenticated, service_role;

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
    values (sid, u.id, adet, bayi_urun_fiyati(m.id, u.id));
  end loop;
  insert into onay_kuyrugu (tur, baslik, ozet, kaynak_tablo, kaynak_id, departman, olusturan)
  values ('bayi_siparisi', 'Bayi siparişi ' || skod || ' — ' || m.ad,
          (select string_agg((k.adet / greatest(coalesce(x.koli_adet, 1), 1)) || ' koli (' || k.adet || ' adet) × ' || x.ad_tr, ', ')
             from bayi_siparis_kalemleri k join urunler x on x.id = k.urun_id where k.siparis_id = sid),
          'bayi_siparisleri', sid, 'satis', 'bayi:' || m.kod);
  return skod;
end $$;
