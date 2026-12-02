-- Le tabelle figlie (order_items, invoice_lines, order_installments, task_comments…: 28
-- tabelle senza company_id) chiamano commercial_ancestor_access(NULL, to_jsonb(riga)):
-- con l'azienda NULL la scorciatoia di 20290801130000 non scattava e il cammino completo
-- restava, 2,4 ms per riga. Su Demo Azienda 2: 1.974 voci commessa = 5,8 s, oltre il
-- statement_timeout di 8 s una volta sommato al resto -> HTTP 500 «Errore nel caricamento
-- commesse». Qui l'azienda si ricava dalla riga (un solo salto al documento padre, con
-- risposta in cache nella transazione) e, se il governo commerciale non e' configurato,
-- resta la sola appartenenza all'azienda.
-- Verificato il 02/12/2026: zero differenze su 6 utenti a caso x 8 tabelle figlie x 120
-- righe fra il cammino completo e la scorciatoia; 1.974 voci da 5.840 ms a 186 ms.

create or replace function private.commercial_azienda_della_riga(p_row jsonb)
returns uuid language plpgsql stable security definer set search_path to '' as $fn$
DECLARE campo text; rid uuid; comp uuid; k text; v text;
BEGIN
  IF p_row->>'company_id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN
    RETURN (p_row->>'company_id')::uuid;
  END IF;
  FOREACH campo IN ARRAY ARRAY['order_id','quote_id','invoice_id','opportunity_id','commercial_opportunity_id','appointment_id','task_id','survey_id','document_id'] LOOP
    IF coalesce(p_row->>campo,'') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN CONTINUE; END IF;
    rid:=(p_row->>campo)::uuid;
    k:='commercial.p'||left(campo,3)||replace(rid::text,'-','');
    v:=current_setting(k,true);
    IF v IS NOT NULL AND v<>'' THEN
      IF v='-' THEN CONTINUE; END IF;
      RETURN v::uuid;
    END IF;
    CASE campo
      WHEN 'order_id' THEN SELECT x.company_id INTO comp FROM public.orders x WHERE x.id=rid;
      WHEN 'quote_id' THEN SELECT x.company_id INTO comp FROM public.quotes x WHERE x.id=rid;
      WHEN 'invoice_id' THEN SELECT x.company_id INTO comp FROM public.invoices x WHERE x.id=rid;
      WHEN 'opportunity_id' THEN SELECT x.company_id INTO comp FROM public.marketing_opportunities x WHERE x.id=rid;
      WHEN 'commercial_opportunity_id' THEN SELECT x.company_id INTO comp FROM public.marketing_opportunities x WHERE x.id=rid;
      WHEN 'appointment_id' THEN SELECT x.company_id INTO comp FROM public.appointments x WHERE x.id=rid;
      WHEN 'task_id' THEN SELECT x.company_id INTO comp FROM public.tasks x WHERE x.id=rid;
      WHEN 'survey_id' THEN SELECT x.company_id INTO comp FROM public.surveys x WHERE x.id=rid;
      WHEN 'document_id' THEN SELECT x.company_id INTO comp FROM public.marketing_documents x WHERE x.id=rid;
    END CASE;
    PERFORM set_config(k, coalesce(comp::text,'-'), true);
    IF comp IS NOT NULL THEN RETURN comp; END IF;
  END LOOP;
  RETURN NULL;
END $fn$;

revoke all on function private.commercial_azienda_della_riga(jsonb) from public;

comment on function private.commercial_azienda_della_riga(jsonb) is
  'Azienda di una riga: la sua, o quella del documento padre (un solo salto, in cache nella transazione).';

create or replace function public.commercial_ancestor_access(p_company_id uuid, p_row jsonb, p_action text default 'view'::text)
returns boolean language plpgsql stable security definer set search_path to '' as $fn$
DECLARE comp uuid;
BEGIN
  IF NOT private.commercial_governo_attivo(p_company_id) THEN
    comp:=coalesce(p_company_id, private.commercial_azienda_della_riga(p_row));
    IF comp IS NOT NULL THEN
      RETURN private.commercial_member(auth.uid(), comp);
    END IF;
  END IF;
  RETURN private.commercial_ancestor_allowed(auth.uid(), p_company_id, p_row, p_action);
END $fn$;
