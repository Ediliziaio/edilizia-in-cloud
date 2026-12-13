-- Dati sintetici; nessuna modifica persistente o chiamata esterna.
begin;
set local statement_timeout='40s';
set local session_replication_role=replica;
insert into public.companies(id,name,email,status,payment_method,billing_mode) values
('d3330000-0000-4000-a000-000000000001','QA caricamento','load@example.invalid','active','comped','native'),
('d3330000-0000-4000-a000-000000000002','QA estranea','foreign@example.invalid','active','comped','native');
insert into auth.users(id,email) select ('83330000-0000-4000-a000-'||lpad(i::text,12,'0'))::uuid,'load-'||i||'@example.invalid' from generate_series(1,4) i;
insert into public.profiles(id,company_id,first_name,last_name,email,is_blocked) select id,'d3330000-0000-4000-a000-000000000001','Utente','QA',email,right(id::text,1)='4' from auth.users where id::text like '83330000-%';
insert into public.user_roles(user_id,role) select id,case when right(id::text,1)='1' then 'company_admin'::public.app_role else 'company_staff'::public.app_role end from public.profiles where id::text like '83330000-%';
insert into public.staff_permissions(user_id,company_id,permessi_dettagliati,can_view_orders,can_view_costs,can_view_order_amounts,can_manage_purchasing) select id,company_id,true,true,right(id::text,1)='2',false,false from public.profiles where id::text like '83330000-%' and right(id::text,1) in ('2','3');
insert into public.marketing_pipelines(id,company_id,name) values(md5('load:private')::uuid,'d3330000-0000-4000-a000-000000000001','Riservata');
insert into public.marketing_pipelines(id,company_id,name) values(md5('load:values')::uuid,'d3330000-0000-4000-a000-000000000001','Valori riservati'),(md5('load:open')::uuid,'d3330000-0000-4000-a000-000000000001','Aperta');
insert into public.commercial_resource_policies(company_id,resource_type,resource_id,mode) values('d3330000-0000-4000-a000-000000000001','pipeline',md5('load:private')::uuid,'admin');
insert into public.commercial_resource_policies(company_id,resource_type,resource_id,mode) values('d3330000-0000-4000-a000-000000000001','pipeline',md5('load:values')::uuid,'company');
insert into public.commercial_resource_grants(company_id,resource_type,resource_id,subject_type,subject_id,effect,actions) values('d3330000-0000-4000-a000-000000000001','pipeline',md5('load:values')::uuid,'user','83330000-0000-4000-a000-000000000002','deny',array['view_values']);
insert into public.marketing_contacts(id,company_id,first_name) values(md5('load:contact')::uuid,'d3330000-0000-4000-a000-000000000001','Contatto QA');
insert into public.marketing_opportunities(id,company_id,contact_id,pipeline_id,stage_id,name) values(md5('load:opportunity')::uuid,'d3330000-0000-4000-a000-000000000001',md5('load:contact')::uuid,md5('load:values')::uuid,md5('load:stage')::uuid,'Opportunità valori');
insert into public.orders(id,company_id,description,total_amount,commercial_pipeline_id)
select md5('load:order:'||i)::uuid,'d3330000-0000-4000-a000-000000000001','Commessa QA '||i,100,case when i=20 then md5('load:private')::uuid end from unnest(array[1,2,3,4,5,10,20]) i;
insert into public.orders(id,company_id,description,total_amount) values(md5('load:foreign')::uuid,'d3330000-0000-4000-a000-000000000002','Estranea',100);
insert into public.orders(id,company_id,description,total_amount,order_type,valorizzazione) values(md5('load:misura')::uuid,'d3330000-0000-4000-a000-000000000001','Appalto a misura',100,'appaltatore_lavoro','a_misura');
insert into public.quotes(id,company_id,quote_number,created_by) select md5('load:quote:'||i)::uuid,'d3330000-0000-4000-a000-000000000001','QA-'||i,'83330000-0000-4000-a000-000000000001' from generate_series(1,5) i;
update public.quotes set opportunity_id=md5('load:opportunity')::uuid,commercial_pipeline_id=md5('load:open')::uuid where id=md5('load:quote:1')::uuid;
update public.orders set quote_id=md5('load:quote:'||i)::uuid from generate_series(1,5) i where id=md5('load:order:'||i)::uuid;
update public.orders set commessa_generale_id=case id when md5('load:order:2')::uuid then md5('load:order:3')::uuid when md5('load:order:3')::uuid then md5('load:order:2')::uuid else id end where id in (md5('load:order:2')::uuid,md5('load:order:3')::uuid,md5('load:order:5')::uuid);
insert into public.campo_rapportini(id,company_id,order_id,user_id,role_type,data_lavoro,stato,costo_manodopera,presenze_registrate) values
(md5('load:report:visible')::uuid,'d3330000-0000-4000-a000-000000000001',md5('load:order:10')::uuid,'83330000-0000-4000-a000-000000000001','employee','2026-12-01','approvato',55,'[{"employee_id":"00000000-0000-4000-a000-000000000001","ore":1,"costo":55}]'),
(md5('load:report:hidden')::uuid,'d3330000-0000-4000-a000-000000000001',md5('load:order:20')::uuid,'83330000-0000-4000-a000-000000000001','employee','2026-12-01','approvato',999,'[]');
insert into private.commercial_storage_links(bucket_id,object_path,company_id,source_type,source_id,origin_table,origin_id,finalized_at)
select 'order-attachments','orders/'||md5('load:order:10')::text||'/'||filename||'.pdf','d3330000-0000-4000-a000-000000000001','orders',md5('load:order:10')::uuid,'orders',md5('load:order:10')::uuid,now() from unnest(array['valid','reserved','foreign','staged']) filename;
insert into private.commercial_storage_links(bucket_id,object_path,company_id,source_type,source_id,origin_table,origin_id,created_by,staged_until,finalized_at) values
('order-attachments','orders/'||md5('load:order:10')::text||'/reserved.pdf','d3330000-0000-4000-a000-000000000001','orders',md5('load:order:20')::uuid,'orders',md5('load:order:20')::uuid,null,null,now()),
('order-attachments','orders/'||md5('load:order:10')::text||'/foreign.pdf','d3330000-0000-4000-a000-000000000002','orders',md5('load:foreign')::uuid,'orders',md5('load:foreign')::uuid,null,null,now()),
('order-attachments','orders/'||md5('load:order:10')::text||'/staged.pdf','d3330000-0000-4000-a000-000000000001','personal_upload','83330000-0000-4000-a000-000000000002','__stage',md5('load:stage-link')::uuid,'83330000-0000-4000-a000-000000000002',now()-interval '1 minute',null);
set local session_replication_role=origin;

-- Stesso grafo, stessi argomenti completi, stessa risposta JSON. La memoria
-- ricorsiva degli allegati non deve mischiare azioni, aziende, attori o cammini.
do $storage$
declare actor uuid;source record;action text;company uuid;depth integer;seen text[];old_result jsonb;new_result jsonb;started timestamptz;old_ms numeric;new_ms numeric;i integer;n integer:=0;filename text;path text;old_allowed boolean;new_allowed boolean;
begin
 if to_regprocedure('private.commercial_storage_source_riferimento_092000(uuid,text,uuid,text,uuid,integer,text[])') is null then return;end if;
 for actor in select id from public.profiles where id::text like '83330000-%' union all select null::uuid loop
  perform set_config('request.jwt.claim.sub',coalesce(actor::text,''),true);
  for source in select 'orders' as tab,id,company_id from public.orders where company_id::text like 'd3330000-%'
    union all select 'quotes',id,company_id from public.quotes where company_id='d3330000-0000-4000-a000-000000000001'
    union all select 'marketing_opportunities',id,company_id from public.marketing_opportunities where company_id='d3330000-0000-4000-a000-000000000001'
    union all select 'orders',md5('load:missing')::uuid,'d3330000-0000-4000-a000-000000000001'::uuid loop
   foreach action in array array['view','view_values','create','edit','delete','invalid',null] loop
    foreach company in array array[source.company_id,null,'d3330000-0000-4000-a000-000000000002'::uuid] loop
     foreach depth in array array[0,13] loop
      for seen in select array[]::text[] union all select array[source.tab||':'||source.id::text] loop
       old_result:=private.commercial_storage_source_riferimento_092000(actor,source.tab,source.id,action,company,depth,seen);
       new_result:=private.commercial_storage_source(actor,source.tab,source.id,action,company,depth,seen);
       if old_result is distinct from new_result then raise exception 'Decisione allegato cambiata: tab %, azione %, profondità %, originale %, nuova %',source.tab,action,depth,old_result,new_result;end if;n:=n+1;
      end loop;
     end loop;
    end loop;
   end loop;
  end loop;
  foreach filename in array array['valid','reserved','foreign','staged'] loop
   path:='orders/'||md5('load:order:10')::text||'/'||filename||'.pdf';
   foreach action in array array['view','create','edit','delete','invalid',null] loop
    old_allowed:=private.commercial_storage_decision_riferimento_092000(actor,'order-attachments',path,action);
    new_allowed:=private.commercial_storage_decision(actor,'order-attachments',path,action);
    if old_allowed is distinct from new_allowed then raise exception 'Decisione percorso o staging cambiata';end if;
    if actor='83330000-0000-4000-a000-000000000001' and action='view' and new_allowed is distinct from (filename in ('valid','reserved')) then raise exception 'Controprova amministratore su allegati fallita';end if;
    if actor='83330000-0000-4000-a000-000000000002' and action='view' and new_allowed is distinct from (filename='valid') then raise exception 'Allegato riservato o staging esposto allo staff';end if;
   end loop;
  end loop;
 end loop;
 actor:='83330000-0000-4000-a000-000000000001';perform set_config('request.jwt.claim.sub',actor::text,true);
 started:=clock_timestamp();for i in 1..8 loop perform private.commercial_storage_source_riferimento_092000(actor,'orders',md5('load:order:1')::uuid,'view','d3330000-0000-4000-a000-000000000001');end loop;old_ms:=extract(epoch from clock_timestamp()-started)*1000;
 started:=clock_timestamp();for i in 1..8 loop perform private.commercial_storage_source(actor,'orders',md5('load:order:1')::uuid,'view','d3330000-0000-4000-a000-000000000001');end loop;new_ms:=extract(epoch from clock_timestamp()-started)*1000;
 if has_function_privilege('authenticated','private.commercial_storage_source_senza_riletture(jsonb,uuid,text,uuid,text,uuid,integer,text[])','execute') or has_function_privilege('anon','private.commercial_storage_source_riferimento_092000(uuid,text,uuid,text,uuid,integer,text[])','execute') then raise exception 'Ingresso memoria o riferimento allegati esposto';end if;
 raise notice 'QA allegati: % decisioni identiche; originale_ms=% nuovo_ms=%',n,round(old_ms,2),round(new_ms,2);
end $storage$;

-- Confronto con l'algoritmo originale completo, ricostruito solo nel test.
do $$declare d text;original regprocedure;begin
 original:=coalesce(to_regprocedure('private.commercial_ancestor_riferimento_114000(uuid,uuid,jsonb,text,integer,text[])'),'private.commercial_ancestor_allowed(uuid,uuid,jsonb,text,integer,text[])'::regprocedure);
 d:=pg_get_functiondef(original);
 d:=replace(d,split_part(original::text,'(',1),'private.qa_antenati_originali');
 d:=replace(d,'IF p_action IS DISTINCT FROM ''view_values'' AND field IN','IF field IN');
 execute d;
end$$;
do $equivalenza$
declare actor uuid;row jsonb;action text;old_result boolean;new_result boolean;started timestamptz;old_ms numeric;new_ms numeric;i integer;
begin
 for actor in select id from public.profiles where id::text like '83330000-%' loop
  perform set_config('request.jwt.claim.sub',actor::text,true);
  for row in select to_jsonb(o) from public.orders o where o.company_id::text like 'd3330000-%' union all select to_jsonb(q) from public.quotes q where q.company_id='d3330000-0000-4000-a000-000000000001' union all select to_jsonb(r) from public.campo_rapportini r where r.company_id='d3330000-0000-4000-a000-000000000001' union all select to_jsonb(o) from public.marketing_opportunities o where o.company_id='d3330000-0000-4000-a000-000000000001' loop
   foreach action in array array['view','view_values','edit','delete'] loop
    old_result:=private.qa_antenati_originali(actor,(row->>'company_id')::uuid,row,action);
    new_result:=private.commercial_ancestor_allowed(actor,(row->>'company_id')::uuid,row,action);
    if old_result is distinct from new_result then raise exception 'Decisione commerciale cambiata';end if;
   end loop;
  end loop;
 end loop;
 select to_jsonb(o) into row from public.orders o where id=md5('load:order:1')::uuid;
 if private.commercial_ancestor_allowed('83330000-0000-4000-a000-000000000002','d3330000-0000-4000-a000-000000000001',row,'view') is not false then raise exception 'Negazione economica su un antenato non finanziario persa';end if;
 actor:='83330000-0000-4000-a000-000000000001';perform set_config('request.jwt.claim.sub',actor::text,true);
 row:=jsonb_build_object('company_id','d3330000-0000-4000-a000-000000000001','order_id',md5('load:order:1')::uuid);
 started:=clock_timestamp();for i in 1..8 loop perform private.qa_antenati_originali(actor,'d3330000-0000-4000-a000-000000000001',row,'view_values');end loop;old_ms:=extract(epoch from clock_timestamp()-started)*1000;
 started:=clock_timestamp();for i in 1..8 loop perform private.commercial_ancestor_allowed(actor,'d3330000-0000-4000-a000-000000000001',row,'view_values');end loop;new_ms:=extract(epoch from clock_timestamp()-started)*1000;
 raise notice 'QA antenati: originale_ms=% nuovo_ms=%',round(old_ms,2),round(new_ms,2);
end $equivalenza$;

set local request.headers='{"x-azienda-scheda":"d3330000-0000-4000-a000-000000000001"}';
set local request.jwt.claims='{"sub":"83330000-0000-4000-a000-000000000001","role":"authenticated"}';
set local request.jwt.claim.sub='83330000-0000-4000-a000-000000000001';
set local role authenticated;
do $$begin
 if (select count(*) from public.rapportini_costi('2026-12-01','2026-12-31',null,null))<>2 then raise exception 'Admin non legge il mese';end if;
 if (select sum(costo_manodopera) from public.rapportini_costi('2026-12-01','2026-12-31',null,null))<>1054 then raise exception 'Costi admin alterati';end if;
 if (select total_amount from public.orders_visibili where id=md5('load:order:10')::uuid) is distinct from 100 then raise exception 'Vista non restituisce l''importo autorizzato';end if;
end$$;
reset role;
set local request.jwt.claims='{"sub":"83330000-0000-4000-a000-000000000002","role":"authenticated"}';
set local request.jwt.claim.sub='83330000-0000-4000-a000-000000000002';
set local role authenticated;
do $$declare n integer;amount numeric;begin
 select count(*),sum(costo_manodopera) into n,amount from public.rapportini_costi('2026-12-01','2026-12-31',null,null);
 if n<>1 or amount<>55 then raise exception 'Staff costi: visibilità o importo errati: %, %',n,amount;end if;
 if (select total_amount from public.orders_visibili where id=md5('load:order:10')::uuid) is not null then raise exception 'Vista espone importi senza permesso';end if;
end$$;
reset role;
set local request.jwt.claims='{"sub":"83330000-0000-4000-a000-000000000003","role":"authenticated"}';
set local request.jwt.claim.sub='83330000-0000-4000-a000-000000000003';
set local role authenticated;
do $$declare r record;n integer:=0;begin
 for r in select * from public.rapportini_costi('2026-12-01','2026-12-31',null,null) loop
  n:=n+1;if r.costo_manodopera is not null or r.presenze_registrate::text like '%costo%' then raise exception 'Importi esposti senza permesso';end if;
 end loop;
 if n<>1 then raise exception 'Staff senza costi non legge le ore';end if;
 if exists(select from public.rapportini_costi('2026-12-01','2026-12-31',md5('load:foreign')::uuid,null)) then raise exception 'Risorsa estranea esposta';end if;
end$$;
reset role;
-- Stesso risultato del lettore finanziario precedente; il calcolo dei crediti
-- non deve però essere chiamato sulle commesse cliente che non lo utilizzano.
do $finanza$
declare d text;body text;old text:='private.fattura_crediti_per_commessa_scope(p_company_id,array(select necessario.id from public.orders necessario where necessario.company_id=p_company_id and necessario.id=any(p_ids) and necessario.deleted_at is null and necessario.order_type=''appaltatore_lavoro'' and necessario.valorizzazione=''a_misura'' and importi),null)';r record;
begin
 select p.*,n.nspname into strict r from private.fattura_rpc_implementazioni('public.commesse_importi_finanziari(uuid,uuid[])'::regprocedure) x join pg_proc p on p.oid=x.funzione join pg_namespace n on n.oid=p.pronamespace where p.prosecdef;
 d:=pg_get_functiondef(r.oid);if cardinality(string_to_array(d,old))<>2 then raise exception 'Fixture finanziaria non riconosce il nuovo perimetro';end if;
 d:=replace(d,format('FUNCTION %I.%I(',r.nspname,r.proname),'FUNCTION private.qa_importi_originali(');
 d:=replace(d,old,'private.fattura_crediti_per_commessa_scope(p_company_id,coalesce(p_ids,''{}''::uuid[]),null)');execute d;
end $finanza$;
set local request.jwt.claims='{"sub":"83330000-0000-4000-a000-000000000001","role":"authenticated"}';
set local request.jwt.claim.sub='83330000-0000-4000-a000-000000000001';
set local role authenticated;
do $$declare ids uuid[];old jsonb;fresh jsonb;begin
 select array_agg(id) into ids from public.orders_visibili where company_id='d3330000-0000-4000-a000-000000000001';
 select jsonb_agg(to_jsonb(x) order by x.id) into old from private.qa_importi_originali('d3330000-0000-4000-a000-000000000001',ids) x;
 select jsonb_agg(to_jsonb(x) order by x.id) into fresh from public.commesse_importi_finanziari('d3330000-0000-4000-a000-000000000001',ids) x;
 if old is distinct from fresh then raise exception 'Risultati finanziari cambiati';end if;
end$$;
reset role;
do $$declare r record;body text;begin
 select p.* into strict r from pg_proc p where p.oid='private.fattura_crediti_per_commessa_scope(uuid,uuid[],uuid)'::regprocedure;
 body:=regexp_replace(r.prosrc,'[Bb][Ee][Gg][Ii][Nn]',E'begin\n if exists(select from public.orders o where o.id=any(p_ordini) and (o.order_type is distinct from ''appaltatore_lavoro'' or o.valorizzazione is distinct from ''a_misura'')) then raise exception ''QA_CREDITI_NON_RICHIESTI'';end if;');
 execute replace(pg_get_functiondef(r.oid),r.prosrc,body);
end$$;
set local role authenticated;
do $$declare ids uuid[];failed boolean:=false;begin
 select array_agg(id) into ids from public.orders_visibili where company_id='d3330000-0000-4000-a000-000000000001';
 begin perform * from private.qa_importi_originali('d3330000-0000-4000-a000-000000000001',ids);exception when others then if sqlerrm='QA_CREDITI_NON_RICHIESTI' then failed:=true;else raise;end if;end;
 if not failed then raise exception 'Controprova del vecchio lettore non attraversata';end if;
 if (select count(*) from public.commesse_importi_finanziari('d3330000-0000-4000-a000-000000000001',ids))<>cardinality(ids) then raise exception 'Persa una commessa nel nuovo lettore';end if;
end$$;
reset role;
set local request.jwt.claims='{"sub":"83330000-0000-4000-a000-000000000004","role":"authenticated"}';
set local request.jwt.claim.sub='83330000-0000-4000-a000-000000000004';
set local role authenticated;
do $$begin
 begin perform * from public.rapportini_costi('2026-12-01','2026-12-31',null,null);raise exception 'Utente bloccato ammesso';exception when insufficient_privilege then null;end;
end$$;
reset role;
set local request.jwt.claims='{"role":"anon"}';set local request.jwt.claim.sub='';set local role anon;
do $$begin
 begin perform * from public.rapportini_costi('2026-12-01','2026-12-31',null,null);raise exception 'Anonimo ammesso';exception when insufficient_privilege then null;end;
end$$;
reset role;
do $$begin
 if has_table_privilege('authenticated','public.orders','select') or has_column_privilege('authenticated','public.campo_rapportini','costo_manodopera','select') or has_function_privilege('anon','private.rapportini_costi_visibili(date,date,uuid,uuid)','execute') then raise exception 'Permessi grezzi ampliati';end if;
 raise notice 'PASS decisioni antenati identiche; admin e staff autorizzati; costi mascherati; risorse riservate escluse; tabelle grezze negate';
end$$;
rollback;
