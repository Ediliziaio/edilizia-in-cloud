-- Foto di scontrino dal bot WhatsApp (07/12/2026): «Ho avuto un problema».
--
-- Il codice classifica i messaggi anche come «scontrino» e «attivita_ufficio»
-- (operationalTriage.ts, dal 21/11), ma il vincolo su whatsapp_messages.ai_intent
-- ammetteva solo i tipi di prima: l'aggiornamento della foto dello scontrino
-- tornava 400 (scontrino_non_aggiornato) e il bot si fermava. Si aggiungono i due
-- valori. NOT VALID + VALIDATE: le righe esistenti rispettano già il vincolo più
-- stretto, e la validazione non blocca le scritture.

SET lock_timeout = '3s';

ALTER TABLE public.whatsapp_messages DROP CONSTRAINT IF EXISTS whatsapp_messages_ai_intent_check;
ALTER TABLE public.whatsapp_messages ADD CONSTRAINT whatsapp_messages_ai_intent_check
  CHECK (ai_intent = ANY (ARRAY['rapportino','ddt','foto_cantiere','presenze','segnalazione','scontrino','attivita_ufficio','domanda','conferma','annulla','unknown']::text[])) NOT VALID;
ALTER TABLE public.whatsapp_messages VALIDATE CONSTRAINT whatsapp_messages_ai_intent_check;
