begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

-- Ogni verifica di un allegato ripercorreva gli stessi antenati per view e
-- view_values. La memoria qui è un valore JSON passato nelle sole chiamate
-- ricorsive: nasce vuoto ad ogni ingresso, non usa GUC, tabelle o sessioni.
-- La chiave comprende TUTTI gli argomenti, inclusi profondità e cammino.
-- Anche negazioni e controlli dei cicli restano identici al riferimento.
do $patch$
declare definition text;body text;reference text;worker text;owner oid;acl aclitem[];config text[];recursive_count integer;
begin
 select pg_get_functiondef(oid),prosrc,proowner,proacl,proconfig into definition,body,owner,acl,config
 from pg_proc where oid='private.commercial_storage_source(uuid,text,uuid,text,uuid,integer,text[])'::regprocedure;
 if position('DECLARE tab text;' in body)=0 or position('FOR fk IN SELECT' in body)=0 then raise exception 'Controllo allegati non riconosciuto';end if;
 reference:=replace(definition,'private.commercial_storage_source(','private.commercial_storage_source_riferimento_092000(');
 execute reference;
 execute format('alter function private.commercial_storage_source_riferimento_092000(uuid,text,uuid,text,uuid,integer,text[]) owner to %I',owner::regrole);
 revoke all on function private.commercial_storage_source_riferimento_092000(uuid,text,uuid,text,uuid,integer,text[]) from public,anon,authenticated,service_role;

 select count(*) into recursive_count from regexp_matches(body,'parent:=private\.commercial_storage_source\(([^;]+)\);','g');
 if recursive_count<5 then raise exception 'Ricorsione allegati non riconosciuta';end if;
 body:=regexp_replace(body,'parent:=private\.commercial_storage_source\(([^;]+)\);',
  $r$parent:=private.commercial_storage_source_senza_riletture(memo,\1);memo:=parent->'__eic_storage_memo';parent:=parent-'__eic_storage_memo';$r$,'g');
 if position('private.commercial_storage_source(' in body)>0 then raise exception 'Chiamata ricorsiva non convertita';end if;

 -- Il controllo antenati introdotto in 114000 produce già le due decisioni:
 -- conservarle evita un secondo attraversamento della stessa coppia.
 if position('IF NOT private.commercial_ancestor_allowed(p_actor,company,r,action) THEN' in body)=0
 or position('IF financial AND NOT private.commercial_ancestor_allowed(p_actor,company,r,''view_values'') THEN' in body)=0 then raise exception 'Controllo valori allegati non riconosciuto';end if;
 body:=replace(body,'IF NOT private.commercial_ancestor_allowed(p_actor,company,r,action) THEN',
  'SELECT a.allowed,a.values_allowed INTO STRICT ancestor FROM private.commercial_ancestor_coppia(p_actor,company,r,action,0,''{}'') a;IF NOT ancestor.allowed THEN');
 body:=replace(body,'IF financial AND NOT private.commercial_ancestor_allowed(p_actor,company,r,''view_values'') THEN','IF financial AND NOT ancestor.values_allowed THEN');

 -- Ogni risultato memorizzato esclude la memoria stessa, evitando copie annidate.
 body:=regexp_replace(body,'RETURN ([^;]+);',
  $r$decision:=\1;RETURN decision||jsonb_build_object('__eic_storage_memo',memo||jsonb_build_object(memo_key,decision));$r$,'g');
 body:=replace(body,'DECLARE tab text;',
  $r$DECLARE memo jsonb:=coalesce(p_memo,'{}'::jsonb);memo_key text:=jsonb_build_array(p_actor,p_type,p_id,p_action,p_company,p_depth,p_seen)::text;cached jsonb;decision jsonb;ancestor record;tab text;$r$);
 body:=regexp_replace(body,'BEGIN',
  $r$BEGIN cached:=memo->memo_key;IF cached IS NOT NULL THEN RETURN cached||jsonb_build_object('__eic_storage_memo',memo);END IF;$r$);
 worker:=replace(definition,'private.commercial_storage_source(p_actor uuid,','private.commercial_storage_source_senza_riletture(p_memo jsonb,p_actor uuid,');
 if worker=definition then raise exception 'Firma allegati non riconosciuta';end if;
 worker:=replace(worker,(select prosrc from pg_proc where oid='private.commercial_storage_source(uuid,text,uuid,text,uuid,integer,text[])'::regprocedure),body);
 execute worker;
 execute format('alter function private.commercial_storage_source_senza_riletture(jsonb,uuid,text,uuid,text,uuid,integer,text[]) owner to %I',owner::regrole);
 revoke all on function private.commercial_storage_source_senza_riletture(jsonb,uuid,text,uuid,text,uuid,integer,text[]) from public,anon,authenticated,service_role;

 execute replace(definition,(select prosrc from pg_proc where oid='private.commercial_storage_source(uuid,text,uuid,text,uuid,integer,text[])'::regprocedure),
  $r$BEGIN RETURN private.commercial_storage_source_senza_riletture('{}'::jsonb,p_actor,p_type,p_id,p_action,p_company,p_depth,p_seen)-'__eic_storage_memo';END$r$);
 if exists(select from pg_proc where oid='private.commercial_storage_source(uuid,text,uuid,text,uuid,integer,text[])'::regprocedure and (proowner<>owner or proacl is distinct from acl or proconfig is distinct from config)) then raise exception 'Contratto allegati modificato';end if;
end $patch$;

-- Uno stesso oggetto può risultare sia dal percorso sia dal registro allegati.
-- Si condividono i risultati esatti soltanto all'interno di questa decisione:
-- ogni link, stato di staging e controllo d'azienda resta comunque verificato.
do $decisione$
declare definition text;body text;reference text;owner oid;acl aclitem[];config text[];n integer;
begin
 select pg_get_functiondef(oid),prosrc,proowner,proacl,proconfig into definition,body,owner,acl,config
 from pg_proc where oid='private.commercial_storage_decision(uuid,text,text,text)'::regprocedure;
 if position('DECLARE item jsonb;' in body)=0 then raise exception 'Decisione allegati non riconosciuta';end if;
 reference:=replace(definition,'private.commercial_storage_decision(','private.commercial_storage_decision_riferimento_092000(');
 reference:=replace(reference,'private.commercial_storage_source(','private.commercial_storage_source_riferimento_092000(');
 execute reference;
 execute format('alter function private.commercial_storage_decision_riferimento_092000(uuid,text,text,text) owner to %I',owner::regrole);
 revoke all on function private.commercial_storage_decision_riferimento_092000(uuid,text,text,text) from public,anon,authenticated,service_role;
 select count(*) into n from regexp_matches(body,'decision:=private\.commercial_storage_source\(([^;]+)\);','g');
 if n<>2 then raise exception 'Ingressi documentali allegati inattesi';end if;
 body:=regexp_replace(body,'decision:=private\.commercial_storage_source\(([^;]+)\);',
  $r$decision:=private.commercial_storage_source_senza_riletture(memo,\1);memo:=decision->'__eic_storage_memo';decision:=decision-'__eic_storage_memo';$r$,'g');
 body:=replace(body,'DECLARE item jsonb;','DECLARE memo jsonb:=''{}''::jsonb;item jsonb;');
 execute replace(definition,(select prosrc from pg_proc where oid='private.commercial_storage_decision(uuid,text,text,text)'::regprocedure),body);
 if exists(select from pg_proc where oid='private.commercial_storage_decision(uuid,text,text,text)'::regprocedure and (proowner<>owner or proacl is distinct from acl or proconfig is distinct from config)) then raise exception 'Contratto decisione allegati modificato';end if;
end $decisione$;
commit;
