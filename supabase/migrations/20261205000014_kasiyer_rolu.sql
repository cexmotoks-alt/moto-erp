-- =====================================================================
-- 14. Dükkan çalışanı rolü: "kasiyer"
--   Sadece dükkan kasası ekranını kullanır (barkod okut → peşin satış).
--   Tablolara doğrudan erişemez; maliyet, tedarikçi, kasa bakiyesi görmez.
--   (Enum değeri kendi dosyasında eklenir; aynı işlemde kullanılamadığı için.)
-- =====================================================================
alter type rol add value if not exists 'kasiyer';
