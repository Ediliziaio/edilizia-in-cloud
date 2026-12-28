-- Contatti CRM, chi ha i permessi per azione (28/12/2026).
-- 1. «Non contattare», consenso marketing e lingua non si salvavano: l'app manda anche la data
--    e il motivo, che non erano fra i campi ammessi, e la modifica veniva rifiutata intera.
-- 2. I campi personalizzati scritti creando un contatto andavano persi in silenzio. Ora arrivano
--    in _patch.valori_extra (stessa firma: le app già aperte continuano a funzionare) e si
--    salvano nella stessa transazione, con gli stessi controlli di crea_contatto_con_campi.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

UPDATE private.authorization_crm_resources r SET
  read_fields = r.read_fields || ARRAY(SELECT f FROM unnest(ARRAY['optout_at','optout_reason','marketing_consent','marketing_consent_at','marketing_consent_source','preferred_language']) f WHERE NOT f = ANY(r.read_fields)),
  edit_fields = r.edit_fields || ARRAY(SELECT f FROM unnest(ARRAY['optout_at','optout_reason','marketing_consent','marketing_consent_at','marketing_consent_source','preferred_language']) f WHERE NOT f = ANY(r.edit_fields))
WHERE r.resource = 'contacts';

CREATE OR REPLACE FUNCTION public.authorization_crm_contact_create(_company uuid,_patch jsonb)RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''AS $fn$
DECLARE decision jsonb;binding private.authorization_crm_resources;doc jsonb;cols text;vals text;actor uuid:=auth.uid();extra jsonb;mancante text;
BEGIN
 PERFORM private.authorization_crm_lock(_company);
 decision:=private.authorization_crm_context(_company,'contacts',2,jsonb_build_object('assigned_to',actor),false);
 IF decision IS NULL THEN RETURN NULL;END IF;
 IF decision->>'allowed'IS DISTINCT FROM'true'THEN RAISE EXCEPTION'CRM creation denied'USING ERRCODE='42501';END IF;
 SELECT * INTO binding FROM private.authorization_crm_resources WHERE resource='contacts';
 IF jsonb_typeof(_patch)IS DISTINCT FROM'object'THEN RAISE EXCEPTION'CRM fields unavailable'USING ERRCODE='22023';END IF;
 extra:=coalesce(nullif(_patch->'valori_extra','null'::jsonb),'{}'::jsonb);
 _patch:=_patch-'valori_extra';
 IF jsonb_typeof(extra)IS DISTINCT FROM'object'OR EXISTS(SELECT 1 FROM jsonb_object_keys(_patch)k WHERE NOT(k=ANY(binding.edit_fields)))THEN RAISE EXCEPTION'CRM fields unavailable'USING ERRCODE='22023';END IF;
 SELECT f.name INTO mancante FROM public.marketing_custom_fields f WHERE f.company_id=_company AND f.object_type='contact'AND f.deleted_at IS NULL AND f.is_required AND btrim(coalesce(extra->>f.id::text,''))IN('','[]')LIMIT 1;
 IF FOUND THEN RAISE EXCEPTION'Campo obbligatorio: %',mancante;END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(extra)k WHERE NOT EXISTS(SELECT 1 FROM public.marketing_custom_fields f WHERE f.company_id=_company AND f.id::text=k AND f.deleted_at IS NULL AND f.object_type='contact'))THEN RAISE EXCEPTION'Campo contatto non disponibile'USING ERRCODE='42501';END IF;
 -- A new leaf creates a plain contact owned by the actor; it cannot attach a
 -- private commercial source or assign a different collaborator implicitly.
 SELECT string_agg(format('%I',k),','),string_agg(format('(jsonb_populate_record(NULL::public.marketing_contacts,$1)).%I',k),',')INTO cols,vals FROM jsonb_object_keys(_patch)k;
 IF cols IS NULL THEN RAISE EXCEPTION'CRM contact fields required'USING ERRCODE='22023';END IF;
 EXECUTE format('INSERT INTO public.marketing_contacts(%s,company_id,assigned_to)VALUES(%s,$2,$3)RETURNING to_jsonb(marketing_contacts)',cols,vals)INTO doc USING _patch,_company,actor;
 IF NOT private.authorization_crm_source(_company,'contacts',(doc->>'id')::uuid,'edit')THEN RAISE EXCEPTION'CRM creation source denied'USING ERRCODE='42501';END IF;
 INSERT INTO public.marketing_contact_field_values(contact_id,field_id,value)SELECT(doc->>'id')::uuid,x.key::uuid,x.value FROM jsonb_each_text(extra)x;
 RETURN private.authorization_crm_project('contacts',doc);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_crm_contact_create(uuid,jsonb)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_crm_contact_create(uuid,jsonb)TO authenticated;
