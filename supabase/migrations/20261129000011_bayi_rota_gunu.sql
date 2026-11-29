-- =====================================================================
-- Moto ERP — 11. Bayinin rota günü (mal götürme / ziyaret günü): 1 = Pazartesi ... 7 = Pazar
-- =====================================================================
alter table musteriler add column if not exists rota_gunu smallint check (rota_gunu between 1 and 7);
