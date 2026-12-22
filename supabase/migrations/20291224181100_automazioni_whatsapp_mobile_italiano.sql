-- Bozza per i soli invii automatici WhatsApp a cellulari italiani.
-- Conserva firma, proprietario, regole di accesso e tutti i controlli sulla coda.
DO $patch$
DECLARE
  definition text := pg_get_functiondef('public.commercial_message_send_context(uuid,text,uuid,uuid,uuid,text,uuid)'::regprocedure);
  before_sql text := $before$IF contact IS NULL OR target NOT IN(private.commercial_message_digits(contact->>'phone'),private.commercial_message_digits(contact->>'telefono_normalized')) THEN$before$;
  after_sql text := $after$IF contact IS NULL OR (
    target NOT IN(private.commercial_message_digits(contact->>'phone'),private.commercial_message_digits(contact->>'telefono_normalized'))
    AND NOT coalesce((
      p_channel='whatsapp' AND p_contact_id=cid
      AND lower(btrim(contact->>'country')) IN ('italia','italy','it')
      AND (contact->>'phone') ~ '^3[0-9]{9}$'
      AND target='39'||(contact->>'phone')
      AND nullif(btrim(contact->>'telefono_normalized'),'') IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.marketing_contacts other
        WHERE other.company_id=p_company_id AND other.id<>cid
          AND (private.commercial_message_digits(other.phone) IN (target, contact->>'phone','00'||target)
            OR private.commercial_message_digits(other.telefono_normalized) IN (target, contact->>'phone','00'||target))
      )
    ),false)
  ) THEN$after$;
BEGIN
  IF position(after_sql in definition)>0 THEN RETURN; END IF;
  IF position(before_sql in definition)=0 OR position(before_sql in split_part(definition,'ELSIF p_reply_to_id',1))=0
     OR array_length(string_to_array(split_part(definition,'ELSIF p_reply_to_id',1),before_sql),1)<>2 THEN
    RAISE EXCEPTION 'Verificare la versione della funzione di autorizzazione';
  END IF;
  EXECUTE overlay(definition placing after_sql from position(before_sql in definition) for length(before_sql));
END
$patch$;
