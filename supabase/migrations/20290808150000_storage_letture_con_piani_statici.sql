-- Ottimizza le sole letture interne; richiede esattamente il contratto 093.
-- Nessun dato, RLS o privilegio applicativo viene modificato.
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

-- Congela i contratti esistenti prima di creare gli helper.
create temporary table eic_storage150_contract on commit drop as
 select p.oid,p.proowner,p.proacl,p.proconfig,p.provolatile,p.prosecdef,p.proparallel,
        p.proretset,p.prorettype,p.proargtypes,p.proargnames,p.pronargdefaults,p.proargdefaults::text as proargdefaults
 from pg_proc p where p.oid in (
 'private.commercial_storage_source(uuid,text,uuid,text,uuid,integer,text[])'::regprocedure,
 'private.commercial_storage_decision(uuid,text,text,text)'::regprocedure,
 'private.commercial_ancestor_coppia(uuid,uuid,jsonb,text,integer,text[])'::regprocedure,
 'private.commercial_record_scope(uuid,text,uuid)'::regprocedure);
create temporary table eic_storage150_schema_contract on commit drop as
 select oid,nspowner,nspacl from pg_namespace where nspname='private';
do $base$
declare actual text;expected text;owner oid;n integer;
begin
 select prosrc,proowner into actual,owner from pg_proc where oid='private.commercial_storage_source(uuid,text,uuid,text,uuid,integer,text[])'::regprocedure;
 expected:='BEGIN RETURN private.commercial_storage_source_senza_riletture(''{}''::jsonb,p_actor,p_type,p_id,p_action,p_company,p_depth,p_seen)-''__eic_storage_memo'';END';
 if actual is distinct from expected then raise exception 'EIC_STORAGE150_BASE_NOT_093: source wrapper changed';end if;
 if exists(select from eic_storage150_contract where proowner<>owner) then raise exception 'EIC_STORAGE150_OWNER_MISMATCH: affected functions use different owners';end if;
 if to_regprocedure('private.commercial_record_by_id(text,uuid,boolean)') is not null
 or to_regprocedure('private.commercial_storage_source_azione_e_valori(boolean,uuid,text,uuid,text,uuid,integer,text[])') is not null then raise exception 'EIC_STORAGE150_HELPER_ALREADY_EXISTS';end if;
 -- Conferma che anche il dispatcher corrente sia quello creato dalla 093,
 -- evitando di sovrascrivere un intervento successivo concorrente.
 select prosrc into expected from pg_proc where oid='private.commercial_storage_decision_riferimento_092000(uuid,text,text,text)'::regprocedure;
 expected:=replace(expected,'private.commercial_storage_source_riferimento_092000(','private.commercial_storage_source(');
 select count(*) into n from regexp_matches(expected,'decision:=private\.commercial_storage_source\(([^;]+)\);','g');
 if n<>2 then raise exception 'EIC_STORAGE150_REFERENCE_DISPATCHER_CHANGED';end if;
 expected:=regexp_replace(expected,'decision:=private\.commercial_storage_source\(([^;]+)\);',
 $r$decision:=private.commercial_storage_source_senza_riletture(memo,\1);memo:=decision->'__eic_storage_memo';decision:=decision-'__eic_storage_memo';$r$,'g');
 expected:=replace(expected,'DECLARE item jsonb;','DECLARE memo jsonb:=''{}''::jsonb;item jsonb;');
 select prosrc into actual from pg_proc where oid='private.commercial_storage_decision(uuid,text,text,text)'::regprocedure;
 if actual is distinct from expected then raise exception 'EIC_STORAGE150_BASE_NOT_093: dispatcher changed';end if;
end $base$;


-- Le letture dinamiche ripianificavano migliaia di SELECT identiche. Le sorgenti
-- frequenti hanno piani statici riutilizzabili, ma nessun dato memorizzato.
-- Il fallback conserva il comportamento per tutte le altre tabelle ammesse.
create function private.commercial_record_by_id(p_table text,p_id uuid,p_company_key boolean default false) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if p_company_key then execute format('select to_jsonb(x) from public.%I x where company_id=$1',p_table) into result using p_id;return result;end if;
 case p_table
 when 'orders' then select to_jsonb(x) into result from public.orders x where id=p_id;
 when 'quotes' then select to_jsonb(x) into result from public.quotes x where id=p_id;
 when 'marketing_opportunities' then select to_jsonb(x) into result from public.marketing_opportunities x where id=p_id;
 when 'marketing_contacts' then select to_jsonb(x) into result from public.marketing_contacts x where id=p_id;
 when 'appointments' then select to_jsonb(x) into result from public.appointments x where id=p_id;
 when 'surveys' then select to_jsonb(x) into result from public.surveys x where id=p_id;
 when 'tasks' then select to_jsonb(x) into result from public.tasks x where id=p_id;
 when 'invoices' then select to_jsonb(x) into result from public.invoices x where id=p_id;
 when 'order_attachments' then select to_jsonb(x) into result from public.order_attachments x where id=p_id;
 when 'order_items' then select to_jsonb(x) into result from public.order_items x where id=p_id;
 when 'purchase_orders' then select to_jsonb(x) into result from public.purchase_orders x where id=p_id;
 when 'signature_requests' then select to_jsonb(x) into result from public.signature_requests x where id=p_id;
 else execute format('select to_jsonb(x) from public.%I x where id=$1',p_table) into result using p_id;
 end case;
 return result;
end$$;

do $helper_owner$
declare owner_name name;
begin
 select pg_get_userbyid(proowner) into strict owner_name from pg_proc where oid='private.commercial_storage_source(uuid,text,uuid,text,uuid,integer,text[])'::regprocedure;
 execute format('alter function private.commercial_record_by_id(text,uuid,boolean) owner to %I',owner_name);
end $helper_owner$;
revoke all on function private.commercial_record_by_id(text,uuid,boolean) from public,anon,authenticated,service_role;
do $patch$
declare definition text;body text;worker text;source_definition text;source_body text;decision_definition text;decision_body text;owner oid;n integer;
begin
 select pg_get_functiondef(oid),prosrc into definition,body from pg_proc where oid='private.commercial_storage_source_riferimento_092000(uuid,text,uuid,text,uuid,integer,text[])'::regprocedure;
 select pg_get_functiondef(oid),prosrc,proowner into source_definition,source_body,owner from pg_proc where oid='private.commercial_storage_source(uuid,text,uuid,text,uuid,integer,text[])'::regprocedure;

 -- Il secondo attraversamento per view_values è espresso da un vincolo
 -- aggiuntivo nel medesimo cammino. Profondità, cicli, tenant e ogni controllo
 -- dell'azione richiesta restano valutati. Non si conservano decisioni in cache.
 select count(*) into n from regexp_matches(body,$r$IF financial AND action<>'view_values' THEN parent:=private\.commercial_storage_source_riferimento_092000\([^;]+;IF parent->>'allowed'<>'true' THEN RETURN jsonb_build_object\('allowed',false\);END IF;END IF;$r$,'g');
 if n<>1 then raise exception 'Secondo percorso valori non riconosciuto';end if;
 body:=regexp_replace(body,$r$IF financial AND action<>'view_values' THEN parent:=private\.commercial_storage_source_riferimento_092000\([^;]+;IF parent->>'allowed'<>'true' THEN RETURN jsonb_build_object\('allowed',false\);END IF;END IF;$r$,'');
 body:=replace(body,'private.commercial_storage_source_riferimento_092000(',
  'private.commercial_storage_source_azione_e_valori(p_require_values OR coalesce(financial,false),');
 if position('DECLARE tab text;' in body)=0 then raise exception 'Dichiarazioni allegati non riconosciute';end if;
 body:=replace(body,'DECLARE tab text;','DECLARE ancestor record;tab text;');
 select count(*) into n from regexp_matches(body,$r$EXECUTE format\('SELECT to_jsonb\(x\) FROM public\.%I x WHERE %I=\$1',tab,([^;]+)\) INTO r USING p_id;$r$,'g');
 if n<>1 then raise exception 'Lettura della sorgente allegati non riconosciuta';end if;
 body:=regexp_replace(body,$r$EXECUTE format\('SELECT to_jsonb\(x\) FROM public\.%I x WHERE %I=\$1',tab,([^;]+)\) INTO r USING p_id;$r$,$r$r:=private.commercial_record_by_id(tab,p_id,(\1)='company_id');$r$);
 if position('r:=r||jsonb_build_object(''commercial_opportunity_id'',p_id);' in body)=0 then raise exception 'Guardia opportunità non riconosciuta';end if;
 body:=replace(body,'r:=r||jsonb_build_object(''commercial_opportunity_id'',p_id);',
  $r$IF p_require_values AND EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=company AND resource_type='pipeline' AND resource_id=private.commercial_storage_uuid(r->>'pipeline_id')) AND NOT coalesce((private.commercial_decision(p_actor,company,'pipeline',private.commercial_storage_uuid(r->>'pipeline_id'),'view_values')->>'allowed')::boolean,false) THEN RETURN jsonb_build_object('allowed',false);END IF;r:=r||jsonb_build_object('commercial_opportunity_id',p_id);$r$);
 if position('IF NOT private.commercial_ancestor_allowed(p_actor,company,r,action) THEN' in body)=0 or position('IF financial AND NOT private.commercial_ancestor_allowed(p_actor,company,r,''view_values'') THEN' in body)=0 then raise exception 'Decisioni antenati non riconosciute';end if;
 body:=replace(body,'IF NOT private.commercial_ancestor_allowed(p_actor,company,r,action) THEN',
  'SELECT a.allowed,a.values_allowed INTO STRICT ancestor FROM private.commercial_ancestor_coppia(p_actor,company,r,action,0,''{}'') a;IF NOT ancestor.allowed THEN');
 body:=replace(body,'IF financial AND NOT private.commercial_ancestor_allowed(p_actor,company,r,''view_values'') THEN','IF (financial OR p_require_values) AND NOT ancestor.values_allowed THEN');
 worker:=replace(definition,'private.commercial_storage_source_riferimento_092000(p_actor uuid,','private.commercial_storage_source_azione_e_valori(p_require_values boolean,p_actor uuid,');
 worker:=replace(worker,(select prosrc from pg_proc where oid='private.commercial_storage_source_riferimento_092000(uuid,text,uuid,text,uuid,integer,text[])'::regprocedure),body);
 execute worker;
 execute format('alter function private.commercial_storage_source_azione_e_valori(boolean,uuid,text,uuid,text,uuid,integer,text[]) owner to %I',pg_get_userbyid(owner));
 revoke all on function private.commercial_storage_source_azione_e_valori(boolean,uuid,text,uuid,text,uuid,integer,text[]) from public,anon,authenticated,service_role;
 execute replace(source_definition,source_body,'BEGIN RETURN private.commercial_storage_source_azione_e_valori(false,p_actor,p_type,p_id,p_action,p_company,p_depth,p_seen);END');

 -- Elimina anche il trasporto della precedente memoria JSON: tutte le sorgenti
 -- distinte del medesimo oggetto restano controllate dal dispatcher originale.
 select pg_get_functiondef(oid),prosrc into decision_definition,decision_body from pg_proc where oid='private.commercial_storage_decision(uuid,text,text,text)'::regprocedure;
 select prosrc into body from pg_proc where oid='private.commercial_storage_decision_riferimento_092000(uuid,text,text,text)'::regprocedure;
 body:=replace(body,'private.commercial_storage_source_riferimento_092000(','private.commercial_storage_source(');
 execute replace(decision_definition,decision_body,body);
end $patch$;

do $letture$
declare d text;b text;
begin
 select pg_get_functiondef(oid),prosrc into d,b from pg_proc where oid='private.commercial_ancestor_coppia(uuid,uuid,jsonb,text,integer,text[])'::regprocedure;
 if position('execute format(''SELECT to_jsonb(x) FROM public.%I x WHERE id=$1'',tab) into r using rid;' in b)=0 then raise exception 'Lettura antenati non riconosciuta';end if;
 execute replace(d,b,replace(b,'execute format(''SELECT to_jsonb(x) FROM public.%I x WHERE id=$1'',tab) into r using rid;','r:=private.commercial_record_by_id(tab,rid);'));
 select pg_get_functiondef(oid),prosrc into d,b from pg_proc where oid='private.commercial_record_scope(uuid,text,uuid)'::regprocedure;
 if position('EXECUTE format(''SELECT to_jsonb(r) FROM public.%I r WHERE id=$1 AND company_id=$2'',tab) INTO r USING p_id,p_company;' in b)=0 then raise exception 'Lettura contesto non riconosciuta';end if;
 execute replace(d,b,replace(b,'EXECUTE format(''SELECT to_jsonb(r) FROM public.%I r WHERE id=$1 AND company_id=$2'',tab) INTO r USING p_id,p_company;',
  'r:=private.commercial_record_by_id(tab,p_id);IF p_company IS NULL OR r->>''company_id'' IS DISTINCT FROM p_company::text THEN r:=NULL;END IF;'));
end $letture$;

do $contratti$
declare role_name text;signature regprocedure;owner oid;config text[];
begin
 if (select count(*) from eic_storage150_contract)<>4 then raise exception 'EIC_STORAGE150_CONTRACT_SNAPSHOT_INCOMPLETE';end if;
 if exists(select from eic_storage150_contract c join pg_proc p on p.oid=c.oid where
 row(p.proowner,p.proacl,p.proconfig,p.provolatile,p.prosecdef,p.proparallel,p.proretset,p.prorettype,p.proargtypes,p.proargnames,p.pronargdefaults,p.proargdefaults::text)
 is distinct from row(c.proowner,c.proacl,c.proconfig,c.provolatile,c.prosecdef,c.proparallel,c.proretset,c.prorettype,c.proargtypes,c.proargnames,c.pronargdefaults,c.proargdefaults)) then raise exception 'EIC_STORAGE150_EXISTING_FUNCTION_CONTRACT_CHANGED';end if;
 if exists(select from eic_storage150_schema_contract c join pg_namespace n on n.oid=c.oid where row(n.nspowner,n.nspacl) is distinct from row(c.nspowner,c.nspacl)) then raise exception 'EIC_STORAGE150_PRIVATE_SCHEMA_CONTRACT_CHANGED';end if;
 select proowner,proconfig into owner,config from eic_storage150_contract where oid='private.commercial_storage_source(uuid,text,uuid,text,uuid,integer,text[])'::regprocedure;
 foreach signature in array array['private.commercial_record_by_id(text,uuid,boolean)'::regprocedure,'private.commercial_storage_source_azione_e_valori(boolean,uuid,text,uuid,text,uuid,integer,text[])'::regprocedure] loop
  if exists(select from pg_proc where oid=signature and (proowner<>owner or proconfig is distinct from config or not prosecdef or provolatile<>'s')) then raise exception 'EIC_STORAGE150_NEW_HELPER_CONTRACT_CHANGED: %',signature;end if;
  if exists(select from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where p.oid=signature and a.grantee=0 and a.privilege_type='EXECUTE') then raise exception 'EIC_STORAGE150_PUBLIC_HELPER_EXPOSED: %',signature;end if;
  foreach role_name in array array['anon','authenticated','service_role'] loop
   if has_function_privilege(role_name,signature,'execute') then raise exception 'EIC_STORAGE150_HELPER_EXPOSED: %, %',role_name,signature;end if;
  end loop;
 end loop;
 raise notice 'PASS storage150: existing owner/ACL/config/signatures and private schema preserved; new helpers same owner, STABLE, fixed search_path, no client EXECUTE';
end $contratti$;
commit;
