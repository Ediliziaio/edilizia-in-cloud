-- Il computo metrico creato da WhatsApp (07/12/2026).
--
-- Florin: «i modelli veri sono o il computo oppure i vari modelli attivi». Il bot creava
-- preventivi classici (quotes + «Offerta completa»); ora salva il computo nativo, che compare
-- in Preventivi come tipo «Computo» (computo_preventivo_drafts, come l'editor dell'app).
--
-- Il salvataggio dell'app (computo_preventivo_salva_progressivo) pretende auth.uid(): il bot
-- lavora col service role. Qui si agisce a nome di chi scrive (claims del JWT, come
-- bot_applica_piano_cantiere) e si richiama LA STESSA funzione: stessi controlli (accesso
-- all'azienda, «modifica preventivi», sola lettura, utente bloccato o cliente esterno), stesso
-- divieto dei costi privati nel payload. L'id è quello del messaggio WhatsApp: un secondo
-- tentativo ritrova il computo già salvato invece di crearne un altro.

CREATE OR REPLACE FUNCTION public.whatsapp_salva_computo(
  p_utente uuid, p_azienda uuid, p_id uuid, p_payload jsonb, p_totale numeric
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
SET lock_timeout TO '3s'
AS $function$
DECLARE
  esistente public.computo_preventivo_drafts;
  esito jsonb;
BEGIN
  IF p_utente IS NULL OR p_azienda IS NULL OR p_id IS NULL THEN
    RAISE EXCEPTION 'Utente, azienda e identificativo obbligatori' USING ERRCODE = '22023';
  END IF;
  IF p_totale IS NOT NULL AND (p_totale < 0 OR p_totale >= 1000000000000) THEN
    RAISE EXCEPTION 'Totale non valido' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_catalog.set_config('request.jwt.claims',
    pg_catalog.jsonb_build_object('sub', p_utente, 'role', 'authenticated')::text, true);

  SELECT * INTO esistente FROM public.computo_preventivo_drafts WHERE id = p_id AND company_id = p_azienda;
  IF FOUND THEN
    IF esistente.created_by IS DISTINCT FROM p_utente THEN
      RAISE EXCEPTION 'Computo non disponibile' USING ERRCODE = '42501';
    END IF;
    RETURN pg_catalog.jsonb_build_object('id', p_id, 'revision', esistente.revision, 'gia_salvato', true,
      'titolo', esistente.title, 'voci', esistente.items_count, 'totale', esistente.total);
  END IF;

  esito := public.computo_preventivo_salva_progressivo(p_azienda, p_id, 0, p_payload, p_totale, NULL);
  RETURN esito || pg_catalog.jsonb_build_object('gia_salvato', false);
END
$function$;

REVOKE ALL ON FUNCTION public.whatsapp_salva_computo(uuid, uuid, uuid, jsonb, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_salva_computo(uuid, uuid, uuid, jsonb, numeric) TO service_role;
