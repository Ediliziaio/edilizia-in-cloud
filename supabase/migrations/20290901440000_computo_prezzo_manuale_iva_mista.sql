-- IVA mista 10%/22% scritta a mano sul prezzo manuale, come la commessa (quotes.prezzo_manuale_iva_mista):
-- jsonb {version:1, input_mode:"net"|"gross", quota_10:number, quota_22:number}, vedi src/lib/orders/ivaMista.ts.
alter table public.bgn_progetti add column if not exists prezzo_manuale_iva_mista jsonb;
alter table public.clm_progetti add column if not exists prezzo_manuale_iva_mista jsonb;
alter table public.ele_progetti add column if not exists prezzo_manuale_iva_mista jsonb;
alter table public.idr_progetti add column if not exists prezzo_manuale_iva_mista jsonb;
alter table public.pav_progetti add column if not exists prezzo_manuale_iva_mista jsonb;
alter table public.pis_progetti add column if not exists prezzo_manuale_iva_mista jsonb;
alter table public.rst_progetti add column if not exists prezzo_manuale_iva_mista jsonb;
alter table public.tet_progetti add column if not exists prezzo_manuale_iva_mista jsonb;
