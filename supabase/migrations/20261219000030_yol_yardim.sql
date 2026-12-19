-- =====================================================================
-- 30. Yol yardım: yolda kalan motora sahada yapılan yardım (servis ücreti).
--   - Araç elemanı (veya yönetici) araç ekranından kaydeder: kişi, telefon, konum,
--     motor/plaka, sorun, yapılan iş, ücret ve ödeme şekli.
--   - Peşin → para ARAÇ KASASINA girer (ana kasaya teslimle geçer).
--   - Veresiye → sadece kayıtlı müşteri; müşterinin borcuna eklenir (limit kontrolü var,
--     limiti sadece yönetici geçer). Tahsilat normal araç tahsilatıyla yapılır.
--   - Ücretsiz → sadece kayıt.
--   - Yardımda araçtan parça kullanıldıysa parça ayrıca "Araçtan sat" ile satılır (stok düşsün).
--   - Kayıt silinmez; yanlış kayıt yönetici tarafından iptal edilir (para geri çıkar).
-- Tekrar çalışsa zarar vermez.
-- =====================================================================

create sequence if not exists yol_yardim_kod_seq;

create table if not exists yol_yardimlari (
  id uuid primary key default gen_random_uuid(),
  kod text not null unique default ('YY-' || lpad(nextval('yol_yardim_kod_seq')::text, 4, '0')),
  tarih timestamptz not null default now(),
  musteri_id uuid references musteriler(id),
  kisi text not null default '',
  telefon text not null default '',
  konum text not null default '',
  motor text not null default '',
  sorun text not null default '',
  yapilan text not null default '',
  tutar_eur numeric(12,2) not null default 0 check (tutar_eur >= 0),
  odeme text not null check (odeme in ('pesin', 'veresiye', 'ucretsiz')),
  durum text not null default 'tamam' check (durum in ('tamam', 'iptal')),
  olusturan text not null default '',
  iptal_nedeni text not null default '',
  kullanici uuid default auth.uid()
);
create index if not exists yol_yardimlari_musteri on yol_yardimlari (musteri_id);

alter table yol_yardimlari enable row level security;
drop policy if exists yonetici_okur on yol_yardimlari;
drop policy if exists ortak_okur on yol_yardimlari;
-- yazma sadece fonksiyonlarla; doğrudan okuma yönetici ve ortak
create policy yonetici_okur on yol_yardimlari for select to authenticated using (yonetici_mi());
create policy ortak_okur on yol_yardimlari for select to authenticated using (benim_rolum() = 'ortak');
grant select on yol_yardimlari to authenticated;
grant select, insert, update on yol_yardimlari to service_role;
revoke all on yol_yardimlari from anon;
revoke insert, update, delete on yol_yardimlari from authenticated;
drop trigger if exists yol_yardimlari_kayit on yol_yardimlari;
create trigger yol_yardimlari_kayit after insert or update or delete on yol_yardimlari for each row execute function islem_kaydet();
drop trigger if exists yol_yardimlari_silme_yasak on yol_yardimlari;
create trigger yol_yardimlari_silme_yasak before delete on yol_yardimlari for each row execute function silme_yasak();

-- Araç kasasına yeni hareket türü
alter table arac_kasa_hareketleri drop constraint if exists arac_kasa_hareketleri_tur_check;
alter table arac_kasa_hareketleri add constraint arac_kasa_hareketleri_tur_check
  check (tur in ('satis', 'tahsilat', 'yol_yardim', 'teslim', 'iptal', 'duzeltme'));

-- Müşteri borcu: veresiye yol yardım ücreti de borca girer (sütunlar aynı)
create or replace view musteri_bakiyeleri with (security_invoker = true) as
with borc as (
  select x.musteri_id, sum(x.eur) as borc_eur from (
    select musteri_id, ciro_eur as eur from satis_detay where tur in ('veresiye', 'konsinye_satis')
    union all
    select musteri_id, tutar_eur from yol_yardimlari where odeme = 'veresiye' and durum = 'tamam' and musteri_id is not null
  ) x group by x.musteri_id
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

-- ---------- Kayıt ----------
create or replace function arac_yol_yardim(p_kisi text, p_telefon text, p_konum text, p_motor text, p_sorun text,
  p_yapilan text, p_tutar numeric, p_odeme text default 'pesin', p_musteri uuid default null,
  p_olusturan text default '', p_limit_onay boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare y yol_yardimlari; ad text; tutar numeric := round(coalesce(p_tutar, 0), 2); kisi text;
begin
  perform arac_yetki_sart();
  if not yonetici_mi() then p_limit_onay := false; end if; -- limiti sadece yönetici geçer
  if p_odeme not in ('pesin', 'veresiye', 'ucretsiz') then raise exception 'Ödeme şekli geçersiz'; end if;
  if coalesce(trim(p_yapilan), '') = '' and coalesce(trim(p_sorun), '') = '' then
    raise exception 'Sorunu veya yapılan işi yazın';
  end if;
  if tutar < 0 or tutar > 100000 then raise exception 'Ücret geçersiz'; end if;
  if p_odeme = 'ucretsiz' then tutar := 0; end if;
  if p_odeme in ('pesin', 'veresiye') and tutar <= 0 then raise exception 'Ücreti yazın (ücret alınmadıysa "Ücretsiz" seçin)'; end if;
  if p_musteri is not null then
    select m.ad into ad from musteriler m where m.id = p_musteri and m.aktif and not m.kargo;
    if ad is null then raise exception 'Müşteri bulunamadı'; end if;
  end if;
  if p_odeme = 'veresiye' then
    if p_musteri is null then raise exception 'Veresiyede kayıtlı müşteri seçilmeli'; end if;
    perform pg_advisory_xact_lock(hashtext('tahsilat:' || p_musteri::text));
    perform limit_kontrol(p_musteri, tutar, p_limit_onay);
  end if;
  kisi := left(coalesce(nullif(trim(p_kisi), ''), ad, ''), 120);
  insert into yol_yardimlari (musteri_id, kisi, telefon, konum, motor, sorun, yapilan, tutar_eur, odeme, olusturan)
  values (p_musteri, kisi, left(trim(coalesce(p_telefon, '')), 40), left(trim(coalesce(p_konum, '')), 200),
          left(trim(coalesce(p_motor, '')), 120), left(trim(coalesce(p_sorun, '')), 500), left(trim(coalesce(p_yapilan, '')), 500),
          tutar, p_odeme, left(coalesce(p_olusturan, ''), 120))
  returning * into y;
  if p_odeme = 'pesin' then
    insert into arac_kasa_hareketleri (yon, tur, tutar, aciklama, kaynak_tablo, kaynak_id)
    values ('giris', 'yol_yardim', tutar, trim('Yol yardım ' || y.kod || ' ' || kisi), 'yol_yardimlari', y.id);
  end if;
  return y.kod;
end $$;
revoke execute on function arac_yol_yardim from public, anon;
grant execute on function arac_yol_yardim to authenticated, service_role;

-- ---------- İptal (sadece yönetici) ----------
create or replace function yol_yardim_iptal(p_id uuid, p_neden text) returns void
language plpgsql security definer set search_path = public as $$
declare y yol_yardimlari; ak numeric;
begin
  if not yonetici_mi() then raise exception 'YETKİ YOK: yol yardım kaydını yönetici iptal eder' using errcode = '42501'; end if;
  if coalesce(trim(p_neden), '') = '' then raise exception 'İptal nedeni yazın'; end if;
  perform pg_advisory_xact_lock(hashtext('arac_kasa'));
  select * into y from yol_yardimlari where id = p_id for update;
  if y.id is null then raise exception 'Kayıt bulunamadı'; end if;
  if y.durum = 'iptal' then raise exception 'Kayıt zaten iptal'; end if;
  select coalesce(sum(tutar), 0) into ak from arac_kasa_hareketleri
  where kaynak_tablo = 'yol_yardimlari' and kaynak_id = p_id and yon = 'giris';
  if ak > 0 then
    -- para araç kasasında hâlâ varsa oradan, teslim edildiyse ana kasadan geri çıkar
    if arac_kasa_bakiye_al() >= ak then
      insert into arac_kasa_hareketleri (yon, tur, tutar, aciklama, kaynak_tablo, kaynak_id)
      values ('cikis', 'iptal', ak, 'İptal: ' || y.kod, 'yol_yardimlari', p_id);
    else
      insert into kasa_hareketleri (tarih, yon, kategori, tutar, para, kur, aciklama, kaynak_tablo, kaynak_id)
      values (current_date, 'cikis', 'duzeltme', ak, 'EUR', 1, 'İptal (yol yardım, teslim edilmişti): ' || y.kod, 'yol_yardimlari', p_id);
    end if;
  end if;
  update yol_yardimlari set durum = 'iptal', iptal_nedeni = left(trim(p_neden), 300) where id = p_id;
end $$;
revoke execute on function yol_yardim_iptal from public, anon;
grant execute on function yol_yardim_iptal to authenticated, service_role;

-- ---------- Ekran: son yol yardımları ----------
create or replace function arac_yol_yardim_listesi(p_adet int default 30) returns table (
  id uuid, kod text, tarih timestamptz, kisi text, telefon text, konum text, motor text, sorun text, yapilan text,
  tutar_eur numeric, odeme text, durum text, musteri_ad text)
language sql stable security definer set search_path = public as $$
  select y.id, y.kod, y.tarih, y.kisi, y.telefon, y.konum, y.motor, y.sorun, y.yapilan, y.tutar_eur, y.odeme, y.durum, m.ad::text
  from yol_yardimlari y left join musteriler m on m.id = y.musteri_id
  where arac_gorur_mu()
  order by y.tarih desc limit least(greatest(coalesce(p_adet, 30), 1), 200)
$$;
revoke execute on function arac_yol_yardim_listesi from public, anon;
grant execute on function arac_yol_yardim_listesi to authenticated, service_role;
