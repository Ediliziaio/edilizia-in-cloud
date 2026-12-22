-- Campi personalizzati: si salvano davvero su tutte le schede che li mostrano.
--
-- Applicata il 22/12/2026 con apply_migration e riallineata alla versione 20291230130500.
--
-- 1. Dal 20290801123600 private.commercial_database_scope conosce solo contatto, opportunita', appuntamento,
--    preventivo classico, ordine, fattura, attivita' e sopralluogo. Per ogni altro tipo risponde «non valido», e
--    la regola restrittiva commercial_field_scope (piu' il trigger a_commercial_database_field_guard) rifiuta il
--    valore a chiunque: cliente, dipendente, magazzino, variazione, giornale lavori, DUVRI e preventivi di modulo.
--    I permessi veri restano dove sono: cf_can_access (permesso del modulo + RLS della riga madre).
-- 2. Quattro schede nuove: fornitore, subappaltatore, impianto, assistenza.
-- 3. Chi lavora su un modulo deve poter leggere le definizioni di quel modulo: prima servivano i permessi del
--    CRM (permessi_distinti_lettura), e la scheda diceva «Nessun campo personalizzato».
-- 4. Sulla commessa il valore non si salvava comunque: cf_can_access e cf_validate_value leggevano tutta la riga di
--    orders, dove il ruolo authenticated ha il permesso per colonna.
-- 5. Un campo gia' compilato non cambia scheda, tipo o scelte: il controllo valeva solo per il cliente, e altrove
--    contava i valori con i permessi di chi modifica (chi non vede i fornitori ne vedeva zero).

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION public.cf_target(p_type text) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
 SELECT CASE p_type
 WHEN 'customer' THEN jsonb_build_array('profiles','can_view_customers','can_edit_customers','customer')
 WHEN 'appointment' THEN jsonb_build_array('appointments','can_view_calendar','can_view_calendar','appointment')
 WHEN 'task' THEN jsonb_build_array('tasks','can_view_marketing_activities','can_view_marketing_activities','task')
 WHEN 'employee' THEN jsonb_build_array('employees','can_view_settings_people','can_edit_settings_people','employee')
 WHEN 'warehouse' THEN jsonb_build_array('warehouse_stock','can_view_warehouse','can_edit_warehouse','warehouse')
 WHEN 'ordini_variazione' THEN jsonb_build_array('ordini_variazione','can_view_orders','can_edit_orders','ordini_variazione')
 WHEN 'giornale_lavori' THEN jsonb_build_array('giornale_lavori','can_view_giornale_lavori','can_edit_giornale_lavori','giornale_lavori')
 WHEN 'duvri_document' THEN jsonb_build_array('duvri_documents','can_view_sicurezza_cantiere','can_view_sicurezza_cantiere','duvri_document')
 WHEN 'order' THEN jsonb_build_array('orders','can_view_orders','can_edit_orders','order')
 WHEN 'quote' THEN jsonb_build_array('quotes','can_view_preventivi','can_edit_preventivi','quote')
 WHEN 'quote_sr' THEN jsonb_build_array('sr_progetti','can_view_preventivi','can_edit_preventivi','quote')
 WHEN 'quote_fv' THEN jsonb_build_array('fv_progetti','can_view_preventivi','can_edit_preventivi','quote')
 WHEN 'quote_bgn' THEN jsonb_build_array('bgn_progetti','can_view_preventivi','can_edit_preventivi','quote')
 WHEN 'quote_rst' THEN jsonb_build_array('rst_progetti','can_view_preventivi','can_edit_preventivi','quote')
 WHEN 'quote_tet' THEN jsonb_build_array('tet_progetti','can_view_preventivi','can_edit_preventivi','quote')
 WHEN 'quote_clm' THEN jsonb_build_array('clm_progetti','can_view_preventivi','can_edit_preventivi','quote')
 WHEN 'quote_idr' THEN jsonb_build_array('idr_progetti','can_view_preventivi','can_edit_preventivi','quote')
 WHEN 'quote_ele' THEN jsonb_build_array('ele_progetti','can_view_preventivi','can_edit_preventivi','quote')
 WHEN 'quote_pav' THEN jsonb_build_array('pav_progetti','can_view_preventivi','can_edit_preventivi','quote')
 WHEN 'quote_pis' THEN jsonb_build_array('pis_progetti','can_view_preventivi','can_edit_preventivi','quote')
 WHEN 'supplier' THEN jsonb_build_array('suppliers','can_view_settings_suppliers','can_edit_settings_suppliers','supplier')
 WHEN 'subappaltatore' THEN jsonb_build_array('subappaltatori_sicurezza','can_view_subappaltatori','can_view_subappaltatori','subappaltatore')
 WHEN 'impianto' THEN jsonb_build_array('impianti_cliente','can_view_manutenzione','can_view_manutenzione','impianto')
 WHEN 'ticket' THEN jsonb_build_array('tickets','can_view_tickets','can_edit_tickets','ticket')
 ELSE NULL END
$$;

CREATE OR REPLACE FUNCTION private.commercial_database_scope(p_company uuid,p_table text,p_row jsonb,p_depth integer DEFAULT 0,p_seen text[] DEFAULT '{}') RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE s jsonb;part jsonb;d jsonb;f text;tab text;rid uuid;token text;k text;seen text[]:=p_seen;kind text;own_exists boolean;
BEGIN
 IF p_table='entity_custom_field_values' THEN
  f:=CASE p_row->>'entity_type' WHEN 'contact' THEN 'contact_id' WHEN 'opportunity' THEN 'opportunity_id' WHEN 'appointment' THEN 'appointment_id' WHEN 'quote' THEN 'quote_id' WHEN 'order' THEN 'order_id' WHEN 'invoice' THEN 'invoice_id' WHEN 'task' THEN 'task_id' WHEN 'survey' THEN 'survey_id' END;
  IF f IS NULL THEN
   -- Schede fuori dal commerciale (dipendente, magazzino, giornale lavori, preventivi di modulo...):
   -- vale la riga madre, con le sue eventuali limitazioni. Un tipo che cf_target non conosce resta vietato.
   tab:=public.cf_target(p_row->>'entity_type')->>0;rid:=private.commercial_uuid(p_row->>'entity_id');
   IF tab IS NULL OR rid IS NULL OR to_regclass('public.'||tab) IS NULL THEN RETURN jsonb_build_object('valid',false);END IF;
   EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE id=$1',tab) INTO d USING rid;
   IF d IS NULL OR d->>'company_id' IS DISTINCT FROM p_company::text OR d->>'deleted_at' IS NOT NULL THEN RETURN jsonb_build_object('valid',false);END IF;
   -- Un collegamento a un documento della stessa azienda finito nel cestino (la commessa di un'assistenza ancora
   -- viva) non deve svuotare la scheda. Chi la vede lo decide la RLS della riga madre, in cf_can_access.
   -- Un collegamento a un'altra azienda, o a una riga che non esiste, resta e fa rifiutare il valore.
    FOREACH f IN ARRAY ARRAY['opportunity_id','commercial_opportunity_id','appointment_id','quote_id','order_id','invoice_id','task_id','contact_id'] LOOP
     rid:=private.commercial_uuid(d->>f);IF rid IS NULL THEN CONTINUE;END IF;
     k:=CASE f WHEN 'opportunity_id' THEN 'marketing_opportunities' WHEN 'commercial_opportunity_id' THEN 'marketing_opportunities' WHEN 'appointment_id' THEN 'appointments' WHEN 'quote_id' THEN 'quotes' WHEN 'order_id' THEN 'orders' WHEN 'invoice_id' THEN 'invoices' WHEN 'task_id' THEN 'tasks' WHEN 'contact_id' THEN 'marketing_contacts' END;
     EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE id=$1 AND company_id=$2',k) INTO part USING rid,p_company;
     IF part IS NOT NULL AND private.commercial_database_scope(p_company,k,part,p_depth+1,array_append(seen,k||':'||rid::text))->>'valid'<>'true' THEN
      -- La riservatezza di pipeline e calendario resta: vale anche per le automazioni, che non passano dalla RLS.
      d:=(d-f)||jsonb_build_object('commercial_pipeline_id',coalesce(d->>'commercial_pipeline_id',part->>'commercial_pipeline_id',p_row->>'commercial_pipeline_id'),
       'commercial_calendar_id',coalesce(d->>'commercial_calendar_id',part->>'commercial_calendar_id',p_row->>'commercial_calendar_id'));
     END IF;
    END LOOP;
   RETURN private.commercial_database_scope(p_company,tab,d,p_depth+1,array_append(seen,tab||':'||(p_row->>'entity_id')));
  END IF;p_row:=p_row||jsonb_build_object(f,p_row->'entity_id');
 END IF;
 IF p_depth>12 OR p_row IS NULL OR coalesce((p_row->>'commercial_unresolved')::boolean,false) THEN RETURN jsonb_build_object('valid',false);END IF;
 IF private.commercial_uuid(p_row->>'company_id') IS NOT NULL AND private.commercial_uuid(p_row->>'company_id')<>p_company THEN RETURN jsonb_build_object('valid',false);END IF;
 kind:=CASE p_table WHEN 'marketing_contacts' THEN 'contact' WHEN 'marketing_opportunities' THEN 'opportunity' WHEN 'appointments' THEN 'appointment' WHEN 'quotes' THEN 'quote' WHEN 'orders' THEN 'order' WHEN 'invoices' THEN 'invoice' WHEN 'tasks' THEN 'task' END;
 IF kind IS NOT NULL AND p_row->>'id' IS NOT NULL THEN EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I WHERE id=$1)',p_table) INTO own_exists USING private.commercial_uuid(p_row->>'id');END IF;
 IF coalesce(own_exists,false) THEN
  part:=private.commercial_record_scope(p_company,kind,private.commercial_uuid(p_row->>'id'));
  IF part->>'valid'<>'true' THEN RETURN part;END IF;s:=part->'scope';
 END IF;
 d:=CASE WHEN p_table=ANY(ARRAY['marketing_contact_activities','contact_messages','email_inbox','email_outbox','email_logs','email_delivery_log','sms_logs','sms_messages','whatsapp_messages','company_openwa_jobs','company_openwa_messages','notifications','lifecycle_notifications']) THEN coalesce(p_row->'metadata'->'_commercial_scope',p_row->'payload'->'_commercial_scope','{}') ELSE '{}' END;
 IF s IS NULL OR s='null'::jsonb THEN s:=jsonb_build_object('pipeline_id',coalesce(p_row->>'commercial_pipeline_id',d->>'pipeline_id'),'calendar_id',coalesce(p_row->>'commercial_calendar_id',d->>'calendar_id'),'opportunity_id',coalesce(p_row->>'commercial_opportunity_id',d->>'opportunity_id'));END IF;
 FOREACH f IN ARRAY ARRAY['opportunity_id','commercial_opportunity_id','appointment_id','quote_id','order_id','invoice_id','task_id','survey_id','document_id','quote_section_id','survey_section_id','contact_id','matched_contact_id'] LOOP
  rid:=private.commercial_uuid(p_row->>f);IF rid IS NULL THEN CONTINUE;END IF;
  tab:=CASE f WHEN 'opportunity_id' THEN 'marketing_opportunities' WHEN 'commercial_opportunity_id' THEN 'marketing_opportunities' WHEN 'appointment_id' THEN 'appointments' WHEN 'quote_id' THEN 'quotes' WHEN 'order_id' THEN 'orders' WHEN 'invoice_id' THEN 'invoices' WHEN 'task_id' THEN 'tasks' WHEN 'survey_id' THEN 'surveys' WHEN 'document_id' THEN 'marketing_documents' WHEN 'quote_section_id' THEN 'quote_sections' WHEN 'survey_section_id' THEN 'survey_sections' WHEN 'contact_id' THEN 'marketing_contacts' WHEN 'matched_contact_id' THEN 'marketing_contacts' END;
  token:=tab||':'||rid::text;IF token=ANY(seen) THEN CONTINUE;END IF;seen:=array_append(seen,token);
  IF to_regclass('public.'||tab) IS NULL THEN RETURN jsonb_build_object('valid',false);END IF;
  EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE id=$1',tab) INTO d USING rid;
  IF d IS NULL THEN RETURN jsonb_build_object('valid',false);END IF;
  part:=private.commercial_database_scope(p_company,tab,d,p_depth+1,seen);IF part->>'valid'<>'true' THEN RETURN part;END IF;
  FOREACH k IN ARRAY ARRAY['pipeline_id','calendar_id','opportunity_id'] LOOP
   IF s->>k IS NOT NULL AND part->'scope'->>k IS NOT NULL AND s->>k<>part->'scope'->>k THEN RETURN jsonb_build_object('valid',false);END IF;
   IF s->>k IS NULL AND part->'scope'->>k IS NOT NULL THEN s:=jsonb_set(s,ARRAY[k],part->'scope'->k);END IF;
  END LOOP;
 END LOOP;
 IF s->>'pipeline_id' IS NULL AND s->>'calendar_id' IS NULL THEN s:='null'::jsonb;END IF;
 RETURN jsonb_build_object('valid',true,'scope',s);
EXCEPTION WHEN invalid_text_representation THEN RETURN jsonb_build_object('valid',false);
END $$;

CREATE OR REPLACE FUNCTION public.cf_can_access(p_company uuid,p_type text,p_id uuid,p_write boolean) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE target jsonb; ok boolean;
BEGIN
 target := public.cf_target(p_type);
 IF target IS NULL OR auth.uid() IS NULL THEN RETURN false; END IF;
 IF p_write AND public.utente_sola_lettura(p_company) THEN RETURN false; END IF;
 IF NOT public.has_permission_for_company(auth.uid(),target->>(CASE WHEN p_write THEN 2 ELSE 1 END),p_company) THEN RETURN false; END IF;
 -- The parent record's own RLS (including assignment restrictions) still applies.
 -- Lo stato serve solo ai preventivi. to_jsonb(riga) pretende il permesso su OGNI colonna: su orders non
 -- ce l'ha nessuno (importi riservati), e il controllo rifiutava con 42501 anche i titolari.
 EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I r WHERE r.id=$1 AND r.company_id=$2'||CASE WHEN p_write AND target->>3='quote' THEN
  ' AND coalesce(to_jsonb(r)->>''stato'',to_jsonb(r)->>''status'',''bozza'') NOT IN (''firmato'',''emesso'',''annullato'',''accettato'',''signed'',''accepted'')' ELSE '' END||')',target->>0)
  INTO ok USING p_id,p_company;
 RETURN ok;
END $$;

CREATE OR REPLACE FUNCTION public.cf_validate_value() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE d public.marketing_custom_fields%ROWTYPE; co uuid; kind text; target jsonb; parent_company uuid; parent_state text; n numeric; v jsonb;
BEGIN
 IF TG_TABLE_NAME='marketing_contact_field_values' THEN
   kind := 'contact'; SELECT company_id INTO co FROM public.marketing_contacts WHERE id=NEW.contact_id;
 ELSIF TG_TABLE_NAME='marketing_opportunity_field_values' THEN
   kind := 'opportunity'; SELECT company_id INTO co FROM public.marketing_opportunities WHERE id=NEW.opportunity_id;
 ELSE
   co := NEW.company_id; target := public.cf_target(NEW.entity_type);
   IF target IS NULL THEN RAISE EXCEPTION 'Oggetto dei campi personalizzati non supportato' USING ERRCODE='23514'; END IF;
   kind := target->>3;
   EXECUTE format('SELECT r.company_id,'||CASE WHEN kind='quote' THEN 'coalesce(to_jsonb(r)->>''stato'',to_jsonb(r)->>''status'',''bozza'')' ELSE '''''::text' END||' FROM public.%I r WHERE r.id=$1',target->>0) INTO parent_company,parent_state USING NEW.entity_id;
   IF parent_company IS DISTINCT FROM co THEN RAISE EXCEPTION 'Record non disponibile per questa azienda' USING ERRCODE='23514'; END IF;
   IF kind='quote' AND parent_state IN ('firmato','emesso','annullato','accettato','signed','accepted') THEN RAISE EXCEPTION 'Documento consolidato: i campi aggiuntivi non sono modificabili' USING ERRCODE='23514'; END IF;
 END IF;
 IF co IS NULL THEN RAISE EXCEPTION 'Record non accessibile' USING ERRCODE='23514'; END IF;
 IF auth.uid() IS NOT NULL AND public.utente_sola_lettura(co) THEN RAISE EXCEPTION 'Accesso in sola lettura' USING ERRCODE='42501'; END IF;
 SELECT * INTO d FROM public.marketing_custom_fields WHERE id=NEW.field_id AND company_id=co AND object_type=kind AND deleted_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Definizione non attiva, oggetto o azienda non corrispondenti' USING ERRCODE='23514'; END IF;
 IF NEW.value IS NULL OR NEW.value='' THEN
   IF d.is_required THEN RAISE EXCEPTION 'Campo obbligatorio: %',d.name USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
 IF length(NEW.value)>20000 THEN RAISE EXCEPTION 'Valore troppo lungo' USING ERRCODE='23514'; END IF;
 IF d.field_type IN ('number','currency','percent') THEN
   IF NEW.value !~ '^[+-]?([0-9]+([.,][0-9]+)?|[.,][0-9]+)$' THEN RAISE EXCEPTION 'Numero non valido' USING ERRCODE='23514'; END IF;
   n := replace(NEW.value,',','.')::numeric;
   IF d.field_type='percent' AND (n<0 OR n>100) THEN RAISE EXCEPTION 'Percentuale fuori intervallo' USING ERRCODE='23514'; END IF;
   NEW.value := n::text;
 ELSIF d.field_type='checkbox' AND NEW.value NOT IN ('true','false') THEN RAISE EXCEPTION 'Booleano non valido' USING ERRCODE='23514';
 ELSIF d.field_type='date' THEN
   IF NEW.value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR to_char(NEW.value::date,'YYYY-MM-DD')<>NEW.value THEN RAISE EXCEPTION 'Data non valida' USING ERRCODE='23514'; END IF;
 ELSIF d.field_type='time' AND NEW.value !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN RAISE EXCEPTION 'Ora non valida' USING ERRCODE='23514';
 ELSIF d.field_type='email' AND NEW.value !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' THEN RAISE EXCEPTION 'Email non valida' USING ERRCODE='23514';
 ELSIF d.field_type='url' AND NEW.value !~* '^https?://[^[:space:]]+$' THEN RAISE EXCEPTION 'Indirizzo web non valido' USING ERRCODE='23514';
 ELSIF d.field_type IN ('select','radio') AND NOT (NEW.value=ANY(coalesce(d.options,'{}'))) THEN RAISE EXCEPTION 'Scelta non prevista' USING ERRCODE='23514';
 ELSIF d.field_type='multiselect' THEN
   v := NEW.value::jsonb;
   IF jsonb_typeof(v)<>'array' THEN RAISE EXCEPTION 'Serve un elenco di scelte' USING ERRCODE='23514'; END IF;
   IF jsonb_array_length(v)>100 OR EXISTS(SELECT 1 FROM jsonb_array_elements(v) e WHERE jsonb_typeof(e)<>'string' OR NOT ((e#>>'{}')=ANY(coalesce(d.options,'{}')))) THEN RAISE EXCEPTION 'Scelta multipla non valida' USING ERRCODE='23514'; END IF;
 ELSIF d.field_type='file' THEN RAISE EXCEPTION 'Gli allegati si gestiscono in Documenti' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.cf_proteggi_definizione() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
begin
 if tg_op='DELETE' then
   if old.object_type='customer' and exists(select from public.entity_custom_field_values where field_id=old.id)
     then raise exception 'Il campo contiene ancora valori'; end if;
   return old;
 end if;
 if (new.object_type is distinct from old.object_type or new.field_type is distinct from old.field_type
     or coalesce(new.options,'{}') is distinct from coalesce(old.options,'{}'))
   and (exists(select from public.entity_custom_field_values where field_id=old.id)
     or exists(select from public.marketing_contact_field_values where field_id=old.id)
     or exists(select from public.marketing_opportunity_field_values where field_id=old.id))
   then raise exception 'Campo valorizzato non modificabile nel tipo' using errcode='23514'; end if;
 return new;
end $$;

DROP POLICY IF EXISTS cf_module_definitions_read ON public.marketing_custom_fields;
CREATE POLICY cf_module_definitions_read ON public.marketing_custom_fields FOR SELECT TO authenticated USING (
 object_type <> 'customer' AND public.cf_target(object_type) IS NOT NULL
 AND public.has_permission_for_company((SELECT auth.uid()), public.cf_target(object_type)->>1, company_id)
);

DROP POLICY IF EXISTS permessi_distinti_lettura ON public.marketing_custom_fields;
CREATE POLICY permessi_distinti_lettura ON public.marketing_custom_fields AS RESTRICTIVE FOR SELECT TO authenticated USING (
 NOT (company_id IN (SELECT unnest(public.aziende_con_permessi_dettagliati())))
 OR company_id IN (SELECT unnest(public.aziende_con_permesso('can_view_marketing_contacts')))
 OR company_id IN (SELECT unnest(public.aziende_con_permesso('can_view_marketing_opportunities')))
 OR company_id IN (SELECT unnest(public.aziende_con_permesso('can_view_settings_customization')))
 OR (public.cf_target(object_type) IS NOT NULL
     AND public.has_permission_for_company((SELECT auth.uid()), public.cf_target(object_type)->>1, company_id))
);
