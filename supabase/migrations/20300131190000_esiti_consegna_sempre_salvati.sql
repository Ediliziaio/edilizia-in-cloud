-- Un messaggio di un'automazione rifiutato da Meta restava in chat come se fosse partito.
-- commercial_message_causal_guard lascia passare gli aggiornamenti che toccano solo l'esito della consegna,
-- ma nell'elenco delle colonne mancava il MOTIVO del rifiuto: whatsapp_messages.delivery_error. Il webhook li scrive
-- insieme, quindi l'aggiornamento veniva trattato come un messaggio nuovo e, con l'automazione già conclusa,
-- respinto («Message source revoked»): 162 su 162 al 28/12/2026, tutti «failed» in whatsapp_operations.
-- Si perdeva anche l'avviso di canale fermo. Stesso buco per gli SMS (error_detail, error_message, cost_eur).
-- Testo, destinatario, contatto, azienda e origine restano controllati come prima.
SET LOCAL lock_timeout = '3s';
DO $$
DECLARE
  corpo text := pg_get_functiondef('private.commercial_message_causal_guard()'::regprocedure);
  nuovo text;
BEGIN
  IF strpos(corpo, '''delivery_error''') > 0 THEN RETURN; END IF;
  nuovo := replace(corpo, '''sent_at'',''last_error'']',
    '''sent_at'',''last_error'',''delivery_error'',''error_detail'',''error_message'',''cost_eur'']');
  IF (length(nuovo) - length(corpo)) <> 2 * length(',''delivery_error'',''error_detail'',''error_message'',''cost_eur''') THEN
    RAISE EXCEPTION 'commercial_message_causal_guard non è quella attesa';
  END IF;
  EXECUTE nuovo;
END $$;
