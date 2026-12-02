-- Il controllo di ambito commerciale (commercial_ancestor_access / commercial_row_access)
-- gira per OGNI riga letta su 239 tabelle (818 + 120 clausole di policy) e cammina a
-- ritroso la catena dei documenti (ordine -> preventivo -> opportunita -> ...), due volte
-- per riga: 3,3 ms per riga solo per commercial_ancestor_access, misurati il 02/12/2026
-- su public.orders. Da quando il livello e' entrato in produzione (02/12/2026 09:38 UTC)
-- l'elenco commesse di Demo Azienda 2 passava da ~0,19 s a ~1,9 s e il gestionale si
-- caricava a fatica per tutti.
--
-- Finche' nessuna regola di ambito e' configurata (commercial_resource_policies vuota,
-- nessun calendario con booking_settings) quel cammino non puo' che rispondere «si'»:
-- lo si salta e resta la sola appartenenza all'azienda, cioe' il comportamento che
-- c'era prima del 02/12. Appena una regola viene creata, la logica piena torna da sola
-- per quell'azienda (il controllo e' per azienda, con una cache nella transazione).
--
-- Verificato il 02/12/2026: 288 commesse di Demo 2 in 224 ms (prima ~1,9 s; «come ieri»,
-- con le due funzioni che rispondono true, 189 ms) e righe visibili identiche per 12
-- utenti di aziende diverse.

create index if not exists idx_marketing_calendars_booking_settings
  on public.marketing_calendars (company_id)
  where booking_settings is not null;

create or replace function private.commercial_governo_attivo(p_company uuid)
returns boolean language plpgsql stable security definer set search_path to '' as $fn$
DECLARE attivo boolean; k text; v text;
BEGIN
  k:='commercial.g'||replace(coalesce(p_company::text,'nulla'),'-','');
  v:=current_setting(k,true);
  IF v='t' THEN RETURN true; ELSIF v='f' THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.commercial_resource_policies)
     AND NOT EXISTS (SELECT 1 FROM public.marketing_calendars
                      WHERE booking_settings IS NOT NULL AND jsonb_typeof(booking_settings) <> 'null') THEN
    attivo:=false;
  ELSIF p_company IS NULL THEN
    attivo:=true;
  ELSE
    SELECT EXISTS (SELECT 1 FROM public.commercial_resource_policies WHERE company_id = p_company)
        OR EXISTS (SELECT 1 FROM public.marketing_calendars
                    WHERE company_id = p_company AND booking_settings IS NOT NULL
                      AND jsonb_typeof(booking_settings) <> 'null')
      INTO attivo;
  END IF;
  PERFORM set_config(k, CASE WHEN attivo THEN 't' ELSE 'f' END, true);
  RETURN attivo;
END $fn$;

revoke all on function private.commercial_governo_attivo(uuid) from public;

comment on function private.commercial_governo_attivo(uuid) is
  'Vero se l''azienda (o la piattaforma) ha regole di ambito commerciale da far rispettare. Risposta messa in cache nella transazione.';

-- plpgsql invece di sql: PG17 ripianifica una funzione SQL con SET search_path a ogni riga.
create or replace function private.commercial_member(p_actor uuid, p_company uuid)
returns boolean language plpgsql stable security definer set search_path to '' as $fn$
DECLARE ok boolean; k text; v text;
BEGIN
  IF p_actor IS NULL OR p_company IS NULL THEN RETURN false; END IF;
  k:='commercial.m'||replace(p_actor::text,'-','')||replace(p_company::text,'-','');
  v:=current_setting(k,true);
  IF v='t' THEN RETURN true; ELSIF v='f' THEN RETURN false; END IF;
  ok:=EXISTS(
    SELECT 1 FROM public.profiles p WHERE p.id=p_actor AND NOT coalesce(p.is_blocked,false) AND (
      p.company_id=p_company
      OR EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=p_actor AND m.company_id=p_company AND m.status='active' AND (m.expires_at IS NULL OR m.expires_at>now()))
      OR EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=p_actor AND r.role::text='super_admin')))
   AND EXISTS(SELECT 1 FROM public.companies c WHERE c.id=p_company);
  PERFORM set_config(k, CASE WHEN ok THEN 't' ELSE 'f' END, true);
  RETURN ok;
END $fn$;

create or replace function public.commercial_ancestor_access(p_company_id uuid, p_row jsonb, p_action text default 'view'::text)
returns boolean language plpgsql stable security definer set search_path to '' as $fn$
BEGIN
  IF p_company_id IS NOT NULL AND NOT private.commercial_governo_attivo(p_company_id) THEN
    RETURN private.commercial_member(auth.uid(), p_company_id);
  END IF;
  RETURN private.commercial_ancestor_allowed(auth.uid(), p_company_id, p_row, p_action);
END $fn$;

create or replace function public.commercial_row_access(p_company_id uuid, p_row jsonb, p_action text default 'view'::text)
returns boolean language plpgsql stable security definer set search_path to '' as $fn$
DECLARE comp uuid:=p_company_id;pipe uuid;cal uuid;opp uuid;app uuid;parent jsonb;scope jsonb;parent_comp uuid;derived_pipe uuid;
BEGIN
 IF p_company_id IS NOT NULL AND NOT private.commercial_governo_attivo(p_company_id) THEN
   RETURN private.commercial_member(auth.uid(), p_company_id);
 END IF;
 scope:=coalesce(p_row->'metadata'->'_commercial_scope',p_row->'payload'->'_commercial_scope',p_row->'context_json'->'_commercial_scope',p_row->'context_json'->'payload'->'_commercial_scope',p_row->'input_json'->'payload'->'_commercial_scope',p_row->'trigger_data'->'payload'->'_commercial_scope','{}');
 pipe:=coalesce(private.commercial_uuid(p_row->>'commercial_pipeline_id'),private.commercial_uuid(scope->>'pipeline_id'));
 cal:=coalesce(private.commercial_uuid(p_row->>'calendar_id'),private.commercial_uuid(p_row->>'commercial_calendar_id'),private.commercial_uuid(scope->>'calendar_id'));
 opp:=coalesce(private.commercial_uuid(p_row->>'opportunity_id'),private.commercial_uuid(p_row->>'commercial_opportunity_id'),private.commercial_uuid(scope->>'opportunity_id'));
 app:=coalesce(private.commercial_uuid(p_row->>'appointment_id'),private.commercial_uuid(p_row->'metadata'->>'appointment_id'),CASE WHEN p_row->>'entity_type'='appointment' THEN private.commercial_uuid(p_row->>'entity_id') ELSE NULL END);
 IF opp IS NULL AND p_row->>'entity_type' IN('opportunity','marketing_opportunity') THEN opp:=private.commercial_uuid(p_row->>'entity_id');END IF;
 IF app IS NOT NULL THEN SELECT to_jsonb(a) INTO parent FROM public.appointments a WHERE a.id=app;IF parent IS NOT NULL THEN parent_comp:=(parent->>'company_id')::uuid;IF comp IS NOT NULL AND comp<>parent_comp THEN RETURN false;END IF;comp:=parent_comp;pipe:=coalesce(pipe,private.commercial_uuid(parent->>'commercial_pipeline_id'));cal:=coalesce(cal,private.commercial_uuid(parent->>'calendar_id'),private.commercial_uuid(parent->>'commercial_calendar_id'));opp:=coalesce(opp,private.commercial_uuid(parent->>'opportunity_id'),private.commercial_uuid(parent->>'commercial_opportunity_id'));END IF;END IF;
 IF opp IS NOT NULL THEN SELECT o.company_id,o.pipeline_id INTO parent_comp,derived_pipe FROM public.marketing_opportunities o WHERE o.id=opp;IF FOUND THEN IF comp IS DISTINCT FROM parent_comp THEN RETURN false;END IF;pipe:=derived_pipe;END IF;END IF;
 IF cal IS NOT NULL THEN SELECT to_jsonb(c) INTO parent FROM public.marketing_calendars c WHERE c.id=cal;IF parent IS NOT NULL THEN IF comp IS DISTINCT FROM (parent->>'company_id')::uuid THEN RETURN false;END IF;pipe:=coalesce(pipe,private.commercial_uuid(parent->>'booking_pipeline_id'));END IF;END IF;
 RETURN private.commercial_actor_scope_allowed(auth.uid(),comp,pipe,cal,opp,p_action);
EXCEPTION WHEN invalid_text_representation THEN RETURN false;
END $fn$;
