-- Marketing · parrilla de contenido mensual (punto 5 de la confirmación del 17-nov-2026).
-- Solo AGREGA columnas e índice a mkt_piezas; no cambia ni borra datos existentes.
alter table mkt_piezas add column if not exists fecha_publicacion date;          -- día sugerido/elegido para publicar
alter table mkt_piezas add column if not exists hora_publicacion  text;          -- 'HH:MM' (hora de México)
alter table mkt_piezas add column if not exists canal             text not null default 'instagram';
alter table mkt_piezas add column if not exists sugerencia        text;          -- por qué se sugiere esa fecha/hora
alter table mkt_piezas add column if not exists origen_sugerido   text;          -- 'propia' (foto/video de Actidea) | 'ia' (Higgsfield)
create index if not exists idx_mkt_piezas_fecha on mkt_piezas(fecha_publicacion) where deleted_at is null;
