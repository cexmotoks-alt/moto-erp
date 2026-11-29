-- =====================================================================
-- Moto ERP — 8. Bayiye satış şekli MALA bağlı: yönetici ürüne nakit / veresiye / konsinye der,
-- bayi katalogda ve siparişte görür, bayi seçemez. (Ör. x-y-z konsinye, a-b-c nakit.)
-- =====================================================================
alter table urunler add column if not exists bayi_odeme_turu text not null default 'konsinye' check (bayi_odeme_turu in ('konsinye', 'pesin', 'veresiye'));
alter table bayi_siparis_kalemleri add column if not exists tur text check (tur in ('konsinye', 'pesin', 'veresiye'));

-- Sipariş kalemi yazılırken türü üründen alır (bayi ya da arayüz değiştiremez)
create or replace function bayi_kalem_tur_ata() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.tur := (select bayi_odeme_turu from urunler where id = new.urun_id);
  return new;
end $$;
drop trigger if exists bayi_kalem_tur_ata on bayi_siparis_kalemleri;
create trigger bayi_kalem_tur_ata before insert on bayi_siparis_kalemleri for each row execute function bayi_kalem_tur_ata();

-- Mevcut (türsüz) kalemleri üründeki türle doldur
update bayi_siparis_kalemleri k set tur = u.bayi_odeme_turu from urunler u where u.id = k.urun_id and k.tur is null;

-- Bayi katalogu için: ürün -> satış şekli
create or replace function bayi_odeme_turleri() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(u.id, u.bayi_odeme_turu), '{}'::jsonb) from urunler u where u.aktif and bayi_sart() is not null
$$;
revoke execute on function bayi_odeme_turleri from public, anon;
grant execute on function bayi_odeme_turleri to authenticated, service_role;

-- Bayinin sipariş listesi: her kalemin türü görünür
create or replace function bayi_siparislerim() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', bs.id, 'kod', bs.kod, 'tarih', bs.tarih, 'tur', bs.tur, 'durum', bs.durum,
    'notlar', bs.notlar, 'yonetici_notu', bs.yonetici_notu,
    'kalemler', (select jsonb_agg(jsonb_build_object('kod', u.kod, 'ad_tr', u.ad_tr, 'ad_sq', u.ad_sq, 'adet', k.adet, 'birim_fiyat_eur', k.birim_fiyat_eur, 'tur', k.tur))
                 from bayi_siparis_kalemleri k join urunler u on u.id = k.urun_id where k.siparis_id = bs.id),
    'toplam_eur', (select sum(adet * birim_fiyat_eur) from bayi_siparis_kalemleri where siparis_id = bs.id))
    order by bs.tarih desc), '[]'::jsonb)
  from bayi_siparisleri bs where bs.musteri_id = bayi_sart()
$$;

-- Onay: konsinye kalemler konsinyeye, nakit ve veresiye kalemler ayrı satışa gider
create or replace function bayi_siparis_onayla(p_id uuid, p_limit_onay boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare bs bayi_siparisleri; kal jsonb; sid uuid; son uuid; t text;
begin
  perform yonetici_sart();
  select * into bs from bayi_siparisleri where id = p_id for update;
  if bs.durum <> 'beklemede' then raise exception 'Sipariş zaten %', bs.durum; end if;
  if exists (select 1 from bayi_siparis_kalemleri where siparis_id = p_id and tur is null) then
    raise exception 'Bu siparişte satış şekli (nakit / veresiye / konsinye) belirsiz kalem var';
  end if;
  foreach t in array array['konsinye', 'pesin', 'veresiye'] loop
    if t = 'konsinye' then
      select jsonb_agg(jsonb_build_object('urun_id', urun_id, 'adet', adet)) into kal from bayi_siparis_kalemleri where siparis_id = p_id and tur = t;
      if kal is not null then perform konsinye_gonder(bs.musteri_id, kal, p_limit_onay, bs.kod); end if;
    else
      select jsonb_agg(jsonb_build_object('urun_id', urun_id, 'adet', adet, 'birim_fiyat', birim_fiyat_eur)) into kal
      from bayi_siparis_kalemleri where siparis_id = p_id and tur = t;
      if kal is not null then
        sid := satis_olustur(kal, t::satis_turu, 'bayi', bs.musteri_id, 'EUR', current_date, bs.kod, 'bayi_paneli', true, p_limit_onay);
        son := sid;
      end if;
    end if;
  end loop;
  update bayi_siparisleri set durum = 'onaylandi', satis_id = son where id = p_id;
  update onay_kuyrugu set durum = 'onaylandi', karar_veren = auth.uid(), karar_zamani = now()
  where kaynak_tablo = 'bayi_siparisleri' and kaynak_id = p_id and durum = 'beklemede';
end $$;
