-- =====================================================================
-- Moto ERP — 3. Ürün görselleri deposu ve varsayılan ayarlar
-- =====================================================================

-- Varsayılan maliyet parametreleri (TAHMİN: gerçek faturalar geldikçe güncellenir)
insert into ayarlar (anahtar, deger, aciklama) values
  ('navlun_orani', '{"TR": 0.08, "CN": 0.15, "DIGER": 0.12}', 'Navlun, mal bedelinin yüzdesi (tahmin)'),
  ('banka_orani', '{"TR": 0.01, "CN": 0.03, "DIGER": 0.02}', 'Banka/ödeme masrafı oranı (tahmin)'),
  ('kdv_uygula', 'false', 'Kullanıcı kararı: ürün maliyet/fiyatına KDV eklenmez'),
  ('kdv_orani', '0.18', 'Kosova KDV oranı'),
  ('varsayilan_marj', '0.35', 'Fiyat önerisinde hedef brüt marj'),
  ('tahsilat_gunleri', '[5, 20]', 'Bayi tahsilat günleri'),
  ('sirket', '{"ad": "Moto ERP Demo", "sehir": "Prishtinë", "ulke": "XK", "telefon": ""}', 'Şirket bilgileri (görsel ve metinlerde kullanılır)')
on conflict (anahtar) do nothing;

-- Ürün görselleri: herkese açık okuma (bayi paneli, Meta katalog feed'i ve sosyal medya için
-- doğrudan bağlantı gerekir). Yazma/silme sadece yönetici.
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('medya', 'medya', true, 15728640, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do nothing;

    execute $p$create policy medya_yonetici_yazar on storage.objects for insert to authenticated
      with check (bucket_id = 'medya' and public.yonetici_mi())$p$;
    execute $p$create policy medya_yonetici_gunceller on storage.objects for update to authenticated
      using (bucket_id = 'medya' and public.yonetici_mi())$p$;
    execute $p$create policy medya_yonetici_siler on storage.objects for delete to authenticated
      using (bucket_id = 'medya' and public.yonetici_mi())$p$;
  end if;
end $$;
