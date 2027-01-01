-- Ritorno di 20300214080200_registro_email_indici_doppi: rimette i due indici doppi.
set local lock_timeout = '3s';
create index if not exists email_delivery_log_azienda_destinatario_idx on public.email_delivery_log using btree (company_id, lower(recipient), sent_at desc);
create index if not exists idx_email_delivery_log_company_sent_at on public.email_delivery_log using btree (company_id, sent_at desc);
