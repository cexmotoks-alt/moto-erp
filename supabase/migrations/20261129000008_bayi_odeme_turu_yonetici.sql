-- =====================================================================
-- Moto ERP — 8. Bayi siparişinde ödeme türünü (nakit / veresiye / konsinye) bayi değil YÖNETİCİ seçer
-- Tür kalem bazındadır: hangi bayinin hangi malı nasıl gideceğine yönetici onayda karar verir.
-- =====================================================================
alter table bayi_siparis_kalemleri add column if not exists tur text check (tur in ('konsinye', 'pesin', 'veresiye'));

-- Yönetici onaydan önce her kaleme türü atar: {"<kalem-id>": "pesin|veresiye|konsinye"}
create or replace function bayi_kalem_turleri_ata(p_siparis uuid, p_turler jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare d text; e record;
begin
  perform yonetici_sart();
  select durum::text into d from bayi_siparisleri where id = p_siparis for update;
  if d is null then raise exception 'Sipariş bulunamadı'; end if;
  if d <> 'beklemede' then raise exception 'Sipariş zaten %', d; end if;
  for e in select key, value from jsonb_each_text(p_turler) loop
    if e.value not in ('konsinye', 'pesin', 'veresiye') then raise exception 'Geçersiz ödeme türü: %', e.value; end if;
    update bayi_siparis_kalemleri set tur = e.value where id = e.key::uuid and siparis_id = p_siparis;
  end loop;
end $$;
revoke execute on function bayi_kalem_turleri_ata from public, anon;
grant execute on function bayi_kalem_turleri_ata to authenticated, service_role;

-- Onay: türü seçilmemiş kalem varsa reddeder; konsinye kalemler konsinyeye, nakit ve veresiye kalemler ayrı satışa gider
create or replace function bayi_siparis_onayla(p_id uuid, p_limit_onay boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare bs bayi_siparisleri; kal jsonb; sid uuid; son uuid; t text;
begin
  perform yonetici_sart();
  select * into bs from bayi_siparisleri where id = p_id for update;
  if bs.durum <> 'beklemede' then raise exception 'Sipariş zaten %', bs.durum; end if;
  if exists (select 1 from bayi_siparis_kalemleri where siparis_id = p_id and tur is null) then
    raise exception 'Her kalem için ödeme türünü seçin (nakit / veresiye / konsinye)';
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
