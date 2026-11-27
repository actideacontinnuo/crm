-- Revierte 001_marketing_parrilla.up.sql (se pierden las fechas/horas programadas).
drop index if exists idx_mkt_piezas_fecha;
alter table mkt_piezas drop column if exists origen_sugerido;
alter table mkt_piezas drop column if exists sugerencia;
alter table mkt_piezas drop column if exists canal;
alter table mkt_piezas drop column if exists hora_publicacion;
alter table mkt_piezas drop column if exists fecha_publicacion;
