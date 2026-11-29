-- =====================================================================
-- Moto ERP — 9. Satış şekillerini toplu kaydetme (tablo ekranı)
-- p_genel: {"<urun-id>": "pesin|veresiye|konsinye"}  — ürünün genel bayi satış şekli
-- p_kurallar: [{"musteri_id": "..", "urun_id": "..", "tur": "pesin|veresiye|konsinye|''"}]  — bayiye özel; boş tur = kural kalkar
-- =====================================================================
create or replace function satis_sekli_toplu(p_genel jsonb default '{}'::jsonb, p_kurallar jsonb default '[]'::jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare e record; k record; n int := 0;
begin
  perform yonetici_sart();
  for e in select key, value from jsonb_each_text(coalesce(p_genel, '{}'::jsonb)) loop
    if e.value not in ('konsinye', 'pesin', 'veresiye') then raise exception 'Geçersiz satış şekli: %', e.value; end if;
    update urunler set bayi_odeme_turu = e.value where id = e.key::uuid and bayi_odeme_turu <> e.value;
    if found then n := n + 1; end if;
  end loop;
  for k in select * from jsonb_to_recordset(coalesce(p_kurallar, '[]'::jsonb)) as x(musteri_id uuid, urun_id uuid, tur text) loop
    perform bayi_kural_kaydet(k.musteri_id, k.urun_id, k.tur);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function satis_sekli_toplu from public, anon;
grant execute on function satis_sekli_toplu to authenticated, service_role;
