-- Due funzioni che plpgsql_check segnala rotte (19/12/2026). Nessuna delle due è
-- chiamata dall'app oggi, ma falliscono alla prima esecuzione vera:
--
-- 1) whatsapp_edile_draft_access: la variabile `plan_id` oscura la colonna
--    plan_feature_defaults.plan_id → 42702 «column reference "plan_id" is
--    ambiguous» per ogni azienda senza un override di funzione. Variabile
--    rinominata v_plan_id.
-- 2) assistenza_crea_scadenza: inseriva in scadenze.direction, che è una colonna
--    GENERATED ALWAYS (da `tipo`) → 428C9 «cannot insert a non-DEFAULT value».
--    Tolta dall'INSERT: con tipo 'incasso_cliente' vale già 'entrata'.

create or replace function public.whatsapp_edile_draft_access(p_company uuid, p_user uuid, p_module text, p_model text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
DECLARE roles text[]; spec jsonb; feature jsonb; v_plan_id uuid; slug text; enabled boolean;
BEGIN
  IF public.ai_is_service_role() IS DISTINCT FROM true THEN RAISE EXCEPTION 'Service execution required' USING ERRCODE='42501'; END IF;
  roles := public.silvio_context_actor_roles(p_company,p_user);
  IF NOT COALESCE(roles && ARRAY['super_admin','company_admin','company_staff','salesperson']::text[],false) THEN
    RAISE EXCEPTION 'Quote permission denied' USING ERRCODE='42501';
  END IF;
  IF NOT (roles && ARRAY['super_admin','company_admin','salesperson']::text[]) AND NOT EXISTS (
    SELECT 1 FROM public.staff_permissions s WHERE s.company_id=p_company AND s.user_id=p_user
      AND s.sola_lettura IS FALSE AND s.can_view_preventivi IS TRUE AND s.can_edit_preventivi IS TRUE
      AND s.only_assigned IS FALSE AND s.only_my_warehouse IS FALSE
  ) THEN RAISE EXCEPTION 'Quote permission denied' USING ERRCODE='42501'; END IF;
  spec := public.whatsapp_edile_draft_spec(p_module,p_model);
  SELECT to_jsonb(o) INTO feature FROM public.company_feature_overrides o
    WHERE o.company_id=p_company AND o.feature_key=spec->>'feature' AND o.is_enabled IS NOT NULL
      AND (o.expires_at IS NULL OR o.expires_at>now());
  IF feature IS NULL THEN
    SELECT c.subscription_plan_id,p.slug INTO v_plan_id,slug FROM public.companies c
      LEFT JOIN public.subscription_plans p ON p.id=c.subscription_plan_id WHERE c.id=p_company;
    SELECT to_jsonb(d) INTO feature FROM public.plan_feature_defaults d
      WHERE d.plan_id=v_plan_id AND d.feature_key=spec->>'feature';
  END IF;
  IF feature IS NOT NULL THEN
    enabled := COALESCE(feature->>'access_level'='enabled',false) OR COALESCE((feature->>'is_enabled')::boolean,false);
  ELSE
    SELECT COALESCE(f.default_value,false) OR COALESCE(to_jsonb(f.plans_included) ? slug,false)
      INTO enabled FROM public.platform_feature_flags f WHERE f.key=spec->>'feature';
  END IF;
  IF enabled IS DISTINCT FROM true THEN RAISE EXCEPTION 'Modulo non abilitato'; END IF;
  RETURN spec;
END $function$;

create or replace function public.assistenza_crea_scadenza(p_ticket uuid, p_importo numeric)
 returns uuid
 language plpgsql
 set search_path to ''
as $function$
declare
  v_ticket public.tickets%rowtype;
  v_id uuid;
  v_trovate integer;
  v_importo_esistente numeric;
begin
  if auth.uid() is null then raise exception 'Accesso richiesto' using errcode = '42501'; end if;
  if p_importo is null or round(p_importo,2) <= 0 or p_importo > 100000000 or p_importo::text in ('NaN','Infinity','-Infinity') then
    raise exception 'Inserisci un importo valido e positivo';
  end if;
  select * into v_ticket from public.tickets where id = p_ticket for update;
  if not found then raise exception 'Intervento non disponibile' using errcode = '42501'; end if;
  if v_ticket.a_pagamento is distinct from true or v_ticket.pagato is true then
    raise exception 'La scadenza è disponibile solo per interventi a pagamento non ancora incassati';
  end if;
  if round(coalesce(v_ticket.importo_finale,v_ticket.importo_preventivato,0),2) <> round(p_importo,2) then
    raise exception 'Salva prima l’importo dell’intervento';
  end if;
  if v_ticket.scadenza_id is not null then
    select id, amount into v_id, v_importo_esistente from public.scadenze where id = v_ticket.scadenza_id and company_id = v_ticket.company_id and ticket_id = v_ticket.id;
    if not found then raise exception 'La scadenza collegata non è disponibile: verifica prima di crearne un’altra'; end if;
    if v_importo_esistente <> round(p_importo,2) then raise exception 'Esiste già una scadenza con importo diverso: controllala nello scadenzario'; end if;
    return v_id;
  end if;
  if v_ticket.documento_fiscale_id is not null then
    raise exception 'Intervento già collegato a una fattura: gestisci le scadenze dalla fattura';
  end if;
  select count(*) into v_trovate from public.scadenze
    where company_id = v_ticket.company_id and ticket_id = v_ticket.id and notes = 'Generata dalla scheda assistenza';
  if v_trovate > 1 then raise exception 'Sono presenti più scadenze per questo intervento: verifica prima di procedere'; end if;
  if v_trovate = 1 then
    select id, amount into v_id, v_importo_esistente from public.scadenze where company_id = v_ticket.company_id and ticket_id = v_ticket.id and notes = 'Generata dalla scheda assistenza';
    if v_importo_esistente <> round(p_importo,2) then raise exception 'Esiste già una scadenza con importo diverso: controllala nello scadenzario'; end if;
  else
    insert into public.scadenze(company_id,ticket_id,order_id,contact_id,tipo,description,amount,due_date,status,notes)
    values(v_ticket.company_id,v_ticket.id,v_ticket.order_id,v_ticket.customer_id,'incasso_cliente',
      'Assistenza — ' || coalesce(v_ticket.subject,'intervento'),round(p_importo,2),
      (now() at time zone 'Europe/Rome')::date + 30,'da_pagare','Generata dalla scheda assistenza') returning id into v_id;
  end if;
  update public.tickets set scadenza_id = v_id where id = v_ticket.id and company_id = v_ticket.company_id;
  if not found then raise exception 'Non è stato possibile collegare la scadenza'; end if;
  return v_id;
end;
$function$;
