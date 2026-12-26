-- Le quattro regole di lettura dei permessi per azione che guardano l'id della propria riga, provate e
-- classificate (26/12/2026). v_regole_che_pretendono_la_riga deve restare vuota: senza queste righe le segnala.
-- Provate con INSERT ... RETURNING su 16 profili, ad azioni spente e accese: stesso esito di prima, e
-- RETURNING non rifiuta mai ciò che l'INSERT accetta. Idempotente: scrive solo quattro righe di registro.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

insert into public.regole_riga_appena_creata_consentite (tabella, regola, motivo)
select v.tabella, v.regola, v.motivo
from (values
  ('order_work_phases', 'authorization_field_phase_read',
   'Vale solo per chi non è ufficio (authorization_field_office_reader). Creare una fase richiede can_edit_orders, che rende ufficio: chi crea non è mai filtrato qui.'),
  ('orders', 'authorization_field_site_read',
   'Come order_work_phases: creare una commessa richiede can_edit_orders, che rende ufficio, e la regola non si applica all''ufficio.'),
  ('documenti_fiscali', 'authorization_billing_read',
   'authorization_billing_other_read non rilegge il documento: usa azienda, tipo e commessa della riga; l''id serve solo a cercare i collegamenti in fattura_ordine. Con can_view_billing.1 non negata è vera subito.'),
  ('invoices', 'authorization_billing_imported_read',
   'Come documenti_fiscali: usa azienda, cliente e commessa della riga e non rilegge invoices.')
) as v(tabella, regola, motivo)
where not exists (
  select 1 from public.regole_riga_appena_creata_consentite a
  where a.tabella = v.tabella and a.regola = v.regola
);
