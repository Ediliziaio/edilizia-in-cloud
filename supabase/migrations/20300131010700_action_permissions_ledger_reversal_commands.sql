-- Reversal is a finite command, separate from raw editing and deletion.
-- Source payment/invoice/bank guards remain authoritative inside each native.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
-- Rami nativi di una RPC della fabbrica, letti come private.fattura_rpc_implementazioni (main) ma
-- nella forma successiva a 20290823151000_ristretti_ufficio_passaggi_interni: per le funzioni senza
-- dati di vendita l'ingresso manda anche i ristretti al corpo ufficiale (commercial_raw_rpc_N), che
-- main ha aperto ad authenticated. La funzione di main pretende ancora il ramo ristretto
-- nell'ingresso e il corpo chiuso, e rifiuta queste funzioni («Confine RPC inatteso»).
-- Qui: l'ingresso deve chiamare il ramo ristretto OPPURE il corpo ufficiale, con lo stesso
-- suffisso della guardia; il corpo ufficiale non è mai di anon, e può essere di
-- authenticated/service_role solo quando l'ingresso lo usa direttamente. Restituisce sempre i due
-- rami, come main: le copie invoker (*_native) partono dal ramo ristretto. Tutto il resto identico.
-- Prima si chiede a main: la forma nuova si controlla solo se main la rifiuta (55000).
-- Solo proprietario, nessun GRANT; identica in ogni migrazione che la usa (CREATE OR REPLACE).
CREATE OR REPLACE FUNCTION private.authorization_rpc_implementazioni(p_funzione regprocedure)
RETURNS TABLE(funzione regprocedure, ristretta boolean, guardia regprocedure)
LANGUAGE plpgsql SET search_path=''
AS $function$
declare
 originale record; oggetto record; implementazione text; definizione_originale text;
 definizione text; definizione_guardia text; suffissi text[]; suffisso text; firma text;
 guard_oid oid; raw_oid oid; rls_oid oid; usa_ristretto boolean; usa_ufficiale boolean;
 rami regprocedure[]; ristrette boolean[]; guardie regprocedure[]; da_main boolean:=true;
begin
 begin
  select array_agg(x.funzione),array_agg((to_jsonb(x)->>'ristretta')::boolean),array_agg((to_jsonb(x)->>'guardia')::regprocedure)
  into rami,ristrette,guardie
  from private.fattura_rpc_implementazioni(p_funzione) x;
 exception when sqlstate '55000' then da_main:=false;
 end;
 if da_main then
  return query select * from unnest(rami,ristrette,guardie);
  return;
 end if;
 select p.*,n.nspname,pg_get_userbyid(p.proowner) proprietario
 into originale from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where p.oid=p_funzione;
 if not found or originale.nspname<>'public' or originale.prokind<>'f'
    or originale.proname !~ '^[a-z_][a-z_0-9]*$'
    or originale.proprietario in ('anon','authenticated','service_role') then
  raise exception 'Ingresso RPC inatteso: %',p_funzione using errcode='55000';
 end if;
 if to_regclass('private.commercial_rpc_versions') is not null then
  execute $q$select implementation,original_definition
    from private.commercial_rpc_versions
    where to_regprocedure(case when signature like 'public.%'
      then signature else 'public.'||signature end)=$1$q$
    into implementazione,definizione_originale using p_funzione;
 end if;
 if implementazione is null then
  if originale.prosecdef is not true then
   raise exception 'RPC non registrata e non diretta: %',p_funzione using errcode='55000';
  end if;
  return query select p_funzione,false,null::regprocedure;
  return;
 end if;
 if implementazione<>'conditional_invoker' or originale.prosecdef
    or position(format('FUNCTION public.%I(',originale.proname) in definizione_originale)=0 then
  raise exception 'Registro RPC incompatibile: %',p_funzione using errcode='55000';
 end if;
 definizione:=pg_get_functiondef(p_funzione);
 select array_agg(distinct m[1]) into suffissi
 from regexp_matches(definizione,'public\.commercial_guard_rpc_([0-9]+)\(','g') m;
 if cardinality(suffissi) is distinct from 1 then
  raise exception 'Delega RPC ambigua: %',p_funzione using errcode='55000';
 end if;
 suffisso:=suffissi[1];
 -- Smistamento dei ristretti: ramo ristretto (forma storica) o corpo ufficiale (20290823151000).
 select array_agg(distinct m[1]) into suffissi
 from regexp_matches(definizione,'private\.commercial_(?:rls|raw)_rpc_([0-9]+)\(','g') m;
 usa_ristretto:=position('private'||'.commercial_rls_rpc_'||suffisso||'(' in definizione)>0;
 usa_ufficiale:=position('private'||'.commercial_raw_rpc_'||suffisso||'(' in definizione)>0;
 if cardinality(suffissi) is distinct from 1 or suffissi[1]<>suffisso
    or usa_ristretto=usa_ufficiale
    or position('private.commercial_rpc_restricted(' in definizione)=0
    or position('current_user<>''authenticated''' in definizione)=0 then
  raise exception 'Confine RPC inatteso: %',p_funzione using errcode='55000';
 end if;
 firma:=oidvectortypes(originale.proargtypes);
 guard_oid:=to_regprocedure(format('%I.%I(%s)','public','commercial_guard_rpc_'||suffisso,firma));
 raw_oid:=to_regprocedure(format('%I.%I(%s)','private','commercial_raw_rpc_'||suffisso,firma));
 rls_oid:=to_regprocedure(format('%I.%I(%s)','private','commercial_rls_rpc_'||suffisso,firma));
 if guard_oid is null or raw_oid is null or rls_oid is null then
  raise exception 'Implementazione RPC mancante: %',p_funzione using errcode='55000';
 end if;
 definizione_guardia:=pg_get_functiondef(guard_oid);
 select array_agg(distinct m[1]) into suffissi
 from regexp_matches(definizione_guardia,'private\.commercial_raw_rpc_([0-9]+)\(','g') m;
 if cardinality(suffissi) is distinct from 1 or suffissi[1]<>suffisso
    or position('private.commercial_rpc_assert_legacy(' in definizione_guardia)=0 then
  raise exception 'Guardia RPC incompatibile: %',p_funzione using errcode='55000';
 end if;
 for oggetto in select p.* from pg_proc p where p.oid in (guard_oid,raw_oid,rls_oid) loop
  if oggetto.proowner<>originale.proowner or oggetto.proargtypes<>originale.proargtypes
     or oggetto.prorettype<>originale.prorettype or oggetto.proretset<>originale.proretset
     or oggetto.proargmodes is distinct from originale.proargmodes
     or oggetto.proallargtypes is distinct from originale.proallargtypes
     or oggetto.proargnames is distinct from originale.proargnames
     or oggetto.prosecdef<>(oggetto.oid<>rls_oid) then
   raise exception 'Firma o privilegi RPC incompatibili: %',oggetto.oid::regprocedure using errcode='55000';
  end if;
 end loop;
 if has_function_privilege('anon',raw_oid,'EXECUTE')
    or (usa_ristretto and (has_function_privilege('authenticated',raw_oid,'EXECUTE')
     or has_function_privilege('service_role',raw_oid,'EXECUTE'))) then
  raise exception 'Implementazione privata RPC esposta: %',raw_oid::regprocedure using errcode='55000';
 end if;
 return query select raw_oid::regprocedure,false,guard_oid::regprocedure
 union all select rls_oid::regprocedure,true,guard_oid::regprocedure;
end
$function$;
DO $revoca$
DECLARE r text;
BEGIN
 REVOKE ALL ON FUNCTION private.authorization_rpc_implementazioni(regprocedure) FROM PUBLIC;
 FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN('anon','authenticated','service_role') LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION private.authorization_rpc_implementazioni(regprocedure) FROM %I',r);
 END LOOP;
END $revoca$;
CREATE ROLE eic_ledger_reversal_executor NOLOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
-- In produzione le migrazioni girano come postgres (non superutente): senza questa riga
-- non potrebbe assegnare né sostituire le funzioni di questo ruolo tecnico.
GRANT eic_ledger_reversal_executor TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;
GRANT authenticated TO eic_ledger_reversal_executor;
GRANT USAGE ON SCHEMA public,private TO eic_ledger_reversal_executor;
GRANT UPDATE ON public.prima_nota_gruppi TO eic_ledger_reversal_executor;

DO $patch$
DECLARE branch record;body text;definition text;acl aclitem[];mode boolean;owner oid;copied boolean:=false;
 old text:=$old$OR NOT (
       public.user_can_write_accountant_company(g.company_id)
    OR public.has_role(auth.uid(), 'super_admin'::app_role)
    OR (g.company_id = public.get_my_company_id() AND public.e_amministratore_di(g.company_id)))$old$;
BEGIN
 FOR branch IN SELECT * FROM private.authorization_rpc_implementazioni('public.prima_nota_annulla_gruppo(uuid,text)'::regprocedure) LOOP
  SELECT prosrc,proacl,prosecdef,proowner INTO body,acl,mode,owner FROM pg_proc WHERE oid=branch.funzione;
  -- The canonical body retains three comments omitted from the live copy.
  IF md5(body) NOT IN('091abc95a7b62c7054f129e7058e3122','8984c597ed46d0186d5367054e567601') OR body IS NULL OR strpos(body,old)=0 THEN
   RAISE EXCEPTION 'Group reversal source drift: % (%)',branch.funzione,md5(body) USING ERRCODE='55000';END IF;
  definition:=replace(pg_get_functiondef(branch.funzione),old,$new$OR public.utente_sola_lettura(g.company_id) OR NOT coalesce(
       CASE WHEN current_user='eic_ledger_reversal_executor' THEN
        (public.authorization_ledger_context()->g.company_id::text->'can_view_prima_nota.4'->>'allowed')::boolean END,
       public.user_can_write_accountant_company(g.company_id)
    OR public.has_role(auth.uid(), 'super_admin'::app_role)
    OR (g.company_id = public.get_my_company_id() AND public.e_amministratore_di(g.company_id)),false)$new$);
  definition:=replace(definition,'  IF g.annullato_il IS NOT NULL THEN',$new$  PERFORM public.authorization_ledger_write_check(g.company_id,'can_view_prima_nota.1');
  PERFORM public.authorization_ledger_write_check(g.company_id,'can_view_prima_nota.4');
  IF g.annullato_il IS NOT NULL THEN$new$);
  EXECUTE definition;
  IF (SELECT proacl FROM pg_proc WHERE oid=branch.funzione) IS DISTINCT FROM acl
   OR (SELECT prosecdef FROM pg_proc WHERE oid=branch.funzione)<>mode
   OR (SELECT proowner FROM pg_proc WHERE oid=branch.funzione)<>owner THEN
   RAISE EXCEPTION 'Group reversal native privileges changed' USING ERRCODE='55000';END IF;
  IF NOT mode THEN
   -- Factory identities vary during canonical replay. Copy the discovered
   -- native invoker body, never a privileged implementation or dispatcher.
   definition:=regexp_replace(pg_get_functiondef(branch.funzione),
    '^CREATE OR REPLACE FUNCTION [^(]+',
    'CREATE OR REPLACE FUNCTION private.authorization_ledger_reverse_group_native');
   EXECUTE definition;
   REVOKE ALL ON FUNCTION private.authorization_ledger_reverse_group_native(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
   GRANT EXECUTE ON FUNCTION private.authorization_ledger_reverse_group_native(uuid,text) TO eic_ledger_reversal_executor;
   copied:=true;
  END IF;
 END LOOP;
 IF NOT copied THEN RAISE EXCEPTION 'Native group reversal invoker missing' USING ERRCODE='55000';END IF;
END $patch$;

DO $patch$
DECLARE target regprocedure:='public.prima_nota_elimina_registrazione(uuid,timestamptz)'::regprocedure;
 body text;acl aclitem[];owner oid;
 old text:=$old$CASE WHEN current_user='eic_ledger_executor' THEN (public.authorization_ledger_context()->p.company_id::text->'can_view_prima_nota.5'->>'allowed')::boolean ELSE NULL END$old$;
 -- Upgrade da main: confronto reversibile con la sola modifica pubblicata
 -- in 20291215134500. Il DDL viene sempre letto dalla funzione completa installata.
 originale text;
 ricostruita text;
 prima0 constant text := $prima$  if prima is distinct from dopo then
    if c.annullato_il is not null then$prima$;
 dopo0 constant text := $dopo$  if cardinality(ids)=1 and p.direction='uscita' and p.cost_id is not null
     and public.pagamento_costo_annullabile(p) is null and public.pagamento_saldo_rapido_aperto(p.id) is null
     and (public.has_permission_for_company(auth.uid(),'can_manage_payments',p.company_id) or public.user_can_write_accountant_company(p.company_id)) then
    esito:=private.pagamento_costo_annulla_dedicato(p.id,p_versione);
    if esito is not null then return esito; end if;
  end if;
  if prima is distinct from dopo then
    if c.annullato_il is not null then$dopo$;
BEGIN
 SELECT prosrc,proacl,proowner INTO body,acl,owner FROM pg_proc WHERE oid=target AND NOT prosecdef;
 IF body IS NULL THEN RAISE EXCEPTION 'Missing ledger source: %',target USING ERRCODE='55000'; END IF;
 originale:=body;
 IF strpos(body,dopo0)>0 THEN
  IF cardinality(string_to_array(originale,dopo0))<>2 THEN
   RAISE EXCEPTION 'Unexpected ledger patch: %',target USING ERRCODE='55000'; END IF;
  originale:=replace(originale,dopo0,prima0);
  ricostruita:=originale;
  IF cardinality(string_to_array(ricostruita,prima0))<>2 THEN
   RAISE EXCEPTION 'Ambiguous ledger source: %',target USING ERRCODE='55000'; END IF;
  ricostruita:=replace(ricostruita,prima0,dopo0);
  IF ricostruita IS DISTINCT FROM body THEN
   RAISE EXCEPTION 'Unexpected ledger source: %',target USING ERRCODE='55000'; END IF;
 END IF;
 IF md5(originale) IS DISTINCT FROM '2efee3cc7241449805f11eb286b4f212' OR strpos(body,old)=0 THEN
  RAISE EXCEPTION 'Ledger delete command source drift: %',md5(body) USING ERRCODE='55000';END IF;
 EXECUTE replace(pg_get_functiondef(target),old,$new$CASE
        WHEN current_user='eic_ledger_executor' THEN (public.authorization_ledger_context()->p.company_id::text->'can_view_prima_nota.5'->>'allowed')::boolean
        WHEN current_user='eic_ledger_reversal_executor' THEN (public.authorization_ledger_context()->p.company_id::text->'can_view_prima_nota.4'->>'allowed')::boolean
        ELSE NULL END$new$);
 IF (SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl
  OR (SELECT proowner FROM pg_proc WHERE oid=target)<>owner OR (SELECT prosecdef FROM pg_proc WHERE oid=target) THEN
  RAISE EXCEPTION 'Ledger delete command privileges changed' USING ERRCODE='55000';END IF;
 IF ricostruita IS NOT NULL AND NOT EXISTS (
   SELECT 1 FROM pg_proc WHERE oid=target AND strpos(prosrc,dopo0)>0) THEN
   RAISE EXCEPTION 'Ledger patch not preserved: %',target USING ERRCODE='55000'; END IF;
END $patch$;

CREATE POLICY authorization_ledger_group_reverse ON public.prima_nota_gruppi FOR UPDATE TO eic_ledger_reversal_executor
 USING(company_id=(SELECT public.get_my_company_id()) AND public.authorization_ledger_overlay(
  (SELECT public.authorization_ledger_context()),company_id,'can_view_prima_nota.4'))
 WITH CHECK(company_id=(SELECT public.get_my_company_id()) AND public.authorization_ledger_overlay(
  (SELECT public.authorization_ledger_context()),company_id,'can_view_prima_nota.4'));
CREATE POLICY authorization_ledger_reverse_delete ON public.prima_nota_entries FOR DELETE TO eic_ledger_reversal_executor
 USING(company_id=(SELECT public.get_my_company_id()) AND coalesce(
  ((SELECT public.authorization_ledger_context())->company_id::text->'can_view_prima_nota.4'->>'granted')::boolean,false));
CREATE POLICY authorization_ledger_reverse_update ON public.prima_nota_entries FOR UPDATE TO eic_ledger_reversal_executor
 USING(company_id=(SELECT public.get_my_company_id()) AND coalesce(
  ((SELECT public.authorization_ledger_context())->company_id::text->'can_view_prima_nota.4'->>'granted')::boolean,false))
 WITH CHECK(company_id=(SELECT public.get_my_company_id()) AND coalesce(
  ((SELECT public.authorization_ledger_context())->company_id::text->'can_view_prima_nota.4'->>'granted')::boolean,false));
CREATE POLICY authorization_ledger_reverse_audit ON public.prima_nota_cancellazioni TO eic_ledger_reversal_executor
 USING(company_id=(SELECT public.get_my_company_id()) AND public.authorization_ledger_overlay(
  (SELECT public.authorization_ledger_context()),company_id,'can_view_prima_nota.4'))
 WITH CHECK(company_id=(SELECT public.get_my_company_id()) AND deleted_by=(SELECT auth.uid())
  AND public.authorization_ledger_overlay((SELECT public.authorization_ledger_context()),company_id,'can_view_prima_nota.4'));
ALTER POLICY authorization_ledger_delete ON public.prima_nota_entries
 USING(public.authorization_ledger_overlay((SELECT public.authorization_ledger_context()),company_id,
  CASE WHEN current_user='eic_ledger_reversal_executor' THEN 'can_view_prima_nota.4' ELSE 'can_view_prima_nota.5' END));
ALTER POLICY authorization_ledger_update ON public.prima_nota_entries
 USING(public.authorization_ledger_overlay((SELECT public.authorization_ledger_context()),company_id,
  CASE current_user WHEN 'eic_ledger_split_executor' THEN 'can_view_prima_nota.2'
   WHEN 'eic_ledger_reversal_executor' THEN 'can_view_prima_nota.4' ELSE 'can_view_prima_nota.3' END))
 WITH CHECK(public.authorization_ledger_overlay((SELECT public.authorization_ledger_context()),company_id,
  CASE current_user WHEN 'eic_ledger_split_executor' THEN 'can_view_prima_nota.2'
   WHEN 'eic_ledger_reversal_executor' THEN 'can_view_prima_nota.4' ELSE 'can_view_prima_nota.3' END));

CREATE OR REPLACE FUNCTION private.authorization_ledger_row()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE company uuid;
BEGIN
 IF current_user=pg_get_userbyid((SELECT relowner FROM pg_class WHERE oid=TG_RELID))
  OR current_user='service_role' THEN RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;END IF;
 company:=CASE WHEN TG_OP='DELETE' THEN OLD.company_id ELSE NEW.company_id END;
 IF TG_OP='UPDATE' AND NEW.company_id IS DISTINCT FROM OLD.company_id THEN
  RAISE EXCEPTION 'Ledger company cannot change' USING ERRCODE='42501';END IF;
 PERFORM public.authorization_ledger_write_check(company,CASE
  WHEN current_user='eic_ledger_reversal_executor' THEN 'can_view_prima_nota.4'
  WHEN TG_OP='INSERT' THEN 'can_view_prima_nota.2'
  WHEN TG_OP='UPDATE' THEN CASE WHEN current_user='eic_ledger_split_executor' THEN 'can_view_prima_nota.2' ELSE 'can_view_prima_nota.3' END
  ELSE 'can_view_prima_nota.5' END);
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $fn$;

CREATE FUNCTION public.authorization_ledger_reverse_group(p_gruppo uuid,p_motivo text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE company uuid;
BEGIN
 SELECT company_id INTO company FROM public.prima_nota_gruppi WHERE id=p_gruppo;
 IF company IS NULL OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Ledger group unavailable' USING ERRCODE='42501';END IF;
 PERFORM public.authorization_ledger_write_check(company,'can_view_prima_nota.1');
 PERFORM public.authorization_ledger_write_check(company,'can_view_prima_nota.4');
 RETURN private.authorization_ledger_reverse_group_native(p_gruppo,p_motivo);
END $fn$;
GRANT CREATE ON SCHEMA public TO eic_ledger_reversal_executor;
ALTER FUNCTION public.authorization_ledger_reverse_group(uuid,text) OWNER TO eic_ledger_reversal_executor;
REVOKE CREATE ON SCHEMA public FROM eic_ledger_reversal_executor;
REVOKE ALL ON FUNCTION public.authorization_ledger_reverse_group(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_ledger_reverse_group(uuid,text) TO authenticated;

-- A reversal entered from PN checks PN. Its source command independently
-- checks payment authority; other screens keep their existing source actions.
CREATE FUNCTION public.authorization_ledger_reverse_cost(p_costo uuid,p_data date DEFAULT (now() at time zone 'Europe/Rome')::date)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE company uuid;
BEGIN
 SELECT company_id INTO company FROM public.prima_nota_entries WHERE cost_id=p_costo LIMIT 1;
 IF company IS NULL OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Ledger payment unavailable' USING ERRCODE='42501';END IF;
 PERFORM public.authorization_ledger_write_check(company,'can_view_prima_nota.1');
 PERFORM public.authorization_ledger_write_check(company,'can_view_prima_nota.4');
 PERFORM public.storna_pagamenti_costo(p_costo,p_data);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_ledger_reverse_cost(uuid,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_ledger_reverse_cost(uuid,date) TO authenticated;
COMMIT;
