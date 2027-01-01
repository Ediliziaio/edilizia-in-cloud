-- Registro delle email inviate: via due indici identici ad altri due
-- ────────────────────────────────────────────────────────────────
-- email_delivery_log aveva due coppie di indici con la stessa definizione, nati da migrazioni diverse: ogni email scritta
-- li aggiornava tutti e quattro (12 MB in più, 01/01/2027). Resta, per ogni coppia, quello più usato.
set local lock_timeout = '3s';
drop index if exists public.email_delivery_log_azienda_destinatario_idx; -- uguale a email_delivery_log_destinatario_idx
drop index if exists public.idx_email_delivery_log_company_sent_at;      -- uguale a email_delivery_log_azienda_data_idx
