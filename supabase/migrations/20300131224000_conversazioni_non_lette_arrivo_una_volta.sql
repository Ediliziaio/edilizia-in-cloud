-- Il numero dei messaggi non letti, chiesto ogni 30 secondi: 2,8 secondi per un dipendente di un'azienda con aree
-- riservate. Il permesso si controllava riga per riga su TUTTI i messaggi WhatsApp, anche quelli spediti, e in tre
-- letture separate. Ora i messaggi in arrivo si leggono una volta sola. Stesse regole di lettura, stesso conteggio.
-- Cambia solo la versione che gira coi permessi di chi legge: il nome contiene il numero della funzione pubblica.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DO $migrazione$
DECLARE
  f oid := to_regprocedure('private.commercial_rls_rpc_' || to_regprocedure('public.conversazioni_non_lette(uuid)')::oid || '(uuid)');
  corpo text;
  nuovo text;
BEGIN
  IF f IS NULL THEN RAISE EXCEPTION 'Funzione dei messaggi non letti non trovata'; END IF;
  SELECT prosrc INTO corpo FROM pg_proc WHERE oid = f;
  IF strpos(corpo, 'wa_arrivo') > 0 THEN RETURN; END IF;
  IF (length(corpo) - length(replace(corpo, 'FROM whatsapp_messages wa', ''))) / length('FROM whatsapp_messages wa') <> 3
     OR strpos(corpo, 'WITH msg AS (') = 0 THEN
    RAISE EXCEPTION 'Il conteggio dei messaggi non letti è cambiato: rivedere la migrazione';
  END IF;
  nuovo := replace(corpo, 'FROM whatsapp_messages wa', 'FROM wa_arrivo wa');
  nuovo := replace(nuovo, 'WITH msg AS (', $sql$WITH wa_arrivo AS MATERIALIZED (
    SELECT w.* FROM public.whatsapp_messages w WHERE w.company_id = p_company_id AND w.direction = 'inbound'
  ), msg AS ($sql$);
  EXECUTE replace(pg_get_functiondef(f), corpo, nuovo);
END
$migrazione$;
