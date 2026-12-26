begin;
set local statement_timeout='120s';
-- Select the actual function owner through pg_catalog: the caller may have
-- NOINHERIT and no USAGE on private before SET ROLE (as in the CI runner).
do $qa150_owner$
declare owner_name name;
begin
 select pg_get_userbyid(p.proowner) into strict owner_name
 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
 where n.nspname='private' and p.proname='commercial_record_scope'
 and pg_catalog.oidvectortypes(p.proargtypes)='uuid, text, uuid';
 perform pg_catalog.set_config('eic_qa150.owner_role',owner_name,true);
 execute format('set local role %I',owner_name);
end $qa150_owner$;
-- Independent reference reconstructed AFTER migration150. Only its one static
-- row lookup is reverted; the current production function is never altered.
do $reference$
declare d text;b text;anchor text:=$a$r:=private.commercial_record_by_id(tab,p_id);IF p_company IS NULL OR r->>'company_id' IS DISTINCT FROM p_company::text THEN r:=NULL;END IF;$a$;
 original text:=$a$EXECUTE format('SELECT to_jsonb(r) FROM public.%I r WHERE id=$1 AND company_id=$2',tab) INTO r USING p_id,p_company;$a$;
begin
 select pg_get_functiondef(oid),prosrc into d,b from pg_proc where oid='private.commercial_record_scope(uuid,text,uuid)'::regprocedure;
 if cardinality(string_to_array(b,anchor))<>2 then raise exception 'QA150 independent scope anchor count is not exactly one';end if;
 d:=replace(d,b,replace(b,anchor,original));
 d:=replace(d,'private.commercial_record_scope','private.qa_storage150_record_scope');
 execute d;
 revoke all on function private.qa_storage150_record_scope(uuid,text,uuid) from public,anon,authenticated,service_role;
end $reference$;
do $qa150_owner$ begin
 execute format('set local role %I',current_setting('eic_qa150.owner_role'));
end $qa150_owner$;
-- Fixture storage150; richiede candidato applicato nella stessa transazione.
-- Include 6720 equivalenze originali, antenati e mascheramento; non modifica finanza.
do $qa150_owner$ begin
 execute format('set local role %I',current_setting('eic_qa150.owner_role'));
end $qa150_owner$;
-- Dati sintetici; nessuna modifica persistente o chiamata esterna.
set local statement_timeout='40s';
reset role;
set local session_replication_role=replica;
do $qa150_owner$ begin
 execute format('set local role %I',current_setting('eic_qa150.owner_role'));
end $qa150_owner$;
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
reset role;
set local session_replication_role=origin;
do $qa150_owner$ begin
 execute format('set local role %I',current_setting('eic_qa150.owner_role'));
end $qa150_owner$;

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
do $qa150_owner$ begin
 execute format('set local role %I',current_setting('eic_qa150.owner_role'));
end $qa150_owner$;
set local request.jwt.claims='{"sub":"83330000-0000-4000-a000-000000000002","role":"authenticated"}';
set local request.jwt.claim.sub='83330000-0000-4000-a000-000000000002';
set local role authenticated;
do $$declare n integer;amount numeric;begin
 select count(*),sum(costo_manodopera) into n,amount from public.rapportini_costi('2026-12-01','2026-12-31',null,null);
 if n<>1 or amount<>55 then raise exception 'Staff costi: visibilità o importo errati: %, %',n,amount;end if;
 if (select total_amount from public.orders_visibili where id=md5('load:order:10')::uuid) is not null then raise exception 'Vista espone importi senza permesso';end if;
end$$;
do $qa150_owner$ begin
 execute format('set local role %I',current_setting('eic_qa150.owner_role'));
end $qa150_owner$;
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
do $qa150_owner$ begin
 execute format('set local role %I',current_setting('eic_qa150.owner_role'));
end $qa150_owner$;
set local statement_timeout='120s';
set local request.jwt.claim.sub='83330000-0000-4000-a000-000000000001';
set local request.jwt.claims='{"sub":"83330000-0000-4000-a000-000000000001","role":"authenticated"}';
reset role;
set local session_replication_role=replica;
do $qa150_owner$ begin
 execute format('set local role %I',current_setting('eic_qa150.owner_role'));
end $qa150_owner$;
create temporary table qa150_sources(source_type text,source_id uuid,company_id uuid,seeded boolean,primary key(source_type,source_id)) on commit drop;
do $seed$ declare tab text:='appointments';payload jsonb:='{"id": "__SQL_UUID__load150:appointments", "company_id": "d3330000-0000-4000-a000-000000000001", "title": "QA150", "appointment_date": "2026-12-01", "created_by": "83330000-0000-4000-a000-000000000001"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='surveys';payload jsonb:='{"id": "__SQL_UUID__load150:surveys", "company_id": "d3330000-0000-4000-a000-000000000001", "template_id": "__SQL_UUID__load150:template"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='survey_media';payload jsonb:='{"id": "__SQL_UUID__load150:survey_media", "company_id": "d3330000-0000-4000-a000-000000000001", "survey_id": "__SQL_UUID__load150:surveys", "type": "photo", "url": "https://example.invalid/qa150.png"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='tasks';payload jsonb:='{"id": "__SQL_UUID__load150:tasks", "company_id": "d3330000-0000-4000-a000-000000000001", "title": "QA150", "created_by": "83330000-0000-4000-a000-000000000001"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='invoices';payload jsonb:='{"id": "__SQL_UUID__load150:invoices", "company_id": "d3330000-0000-4000-a000-000000000001", "client_company_name": "QA150"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='marketing_documents';payload jsonb:='{"id": "__SQL_UUID__load150:marketing_documents", "company_id": "d3330000-0000-4000-a000-000000000001", "contact_id": "__SQL_UUID__load:contact", "file_name": "qa150.pdf", "file_url": "https://example.invalid/qa150.pdf", "file_type": "application/pdf", "file_size": 1, "uploaded_by": "83330000-0000-4000-a000-000000000001"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='signature_requests';payload jsonb:='{"id": "__SQL_UUID__load150:signature_requests", "company_id": "d3330000-0000-4000-a000-000000000001", "order_id": "__SQL_UUID__load:order:10", "signer_email": "qa150@example.invalid", "created_by": "83330000-0000-4000-a000-000000000001", "gruppo_firma_id": "__SQL_UUID__load150:group-good"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='order_attachments';payload jsonb:='{"id": "__SQL_UUID__load150:order_attachments", "company_id": "d3330000-0000-4000-a000-000000000001", "order_id": "__SQL_UUID__load:order:10", "file_name": "qa150.pdf", "file_url": "https://example.invalid/qa150.pdf", "file_type": "application/pdf", "file_size": 1, "uploaded_by": "83330000-0000-4000-a000-000000000001"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='order_item_attachments';payload jsonb:='{"id": "__SQL_UUID__load150:order_item_attachments", "company_id": "d3330000-0000-4000-a000-000000000001", "order_item_id": "__SQL_UUID__load150:order_items", "file_name": "qa150.pdf", "file_url": "https://example.invalid/qa150.pdf", "file_type": "application/pdf", "file_size": 1, "uploaded_by": "83330000-0000-4000-a000-000000000001"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='order_items';payload jsonb:='{"id": "__SQL_UUID__load150:order_items", "company_id": "d3330000-0000-4000-a000-000000000001", "order_id": "__SQL_UUID__load:order:10", "name": "QA150"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='purchase_orders';payload jsonb:='{"id": "__SQL_UUID__load150:purchase_orders", "company_id": "d3330000-0000-4000-a000-000000000001", "supplier_id": "__SQL_UUID__load150:supplier", "oda_number": "QA150"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='appalto_sal';payload jsonb:='{"id": "__SQL_UUID__load150:appalto_sal", "company_id": "d3330000-0000-4000-a000-000000000001", "committente_id": "__SQL_UUID__load150:customer", "periodo_dal": "2026-12-01", "periodo_al": "2026-12-31", "numero": 150}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='computo_uploads';payload jsonb:='{"id": "__SQL_UUID__load150:computo_uploads", "company_id": "d3330000-0000-4000-a000-000000000001", "file_name": "qa150.pdf", "file_type": "pdf", "file_size": 1, "storage_path": "qa150.pdf"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='document_analysis_results';payload jsonb:='{"id": "__SQL_UUID__load150:document_analysis_results", "company_id": "d3330000-0000-4000-a000-000000000001", "storage_bucket": "order-attachments", "storage_path": "qa150.pdf", "doc_type": "preventivo", "parser_used": "qa150"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='documento_sessioni';payload jsonb:='{"id": "__SQL_UUID__load150:documento_sessioni", "company_id": "d3330000-0000-4000-a000-000000000001", "template_id": "__SQL_UUID__load150:document-template", "nome": "QA150"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='contratti_subappalto';payload jsonb:='{"id": "__SQL_UUID__load150:contratti_subappalto", "company_id": "d3330000-0000-4000-a000-000000000001", "subappaltatore_id": "__SQL_UUID__load150:subcontractor", "order_id": "__SQL_UUID__load:order:10", "descrizione_lavori": "QA150"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='ordini_variazione';payload jsonb:='{"id": "__SQL_UUID__load150:ordini_variazione", "company_id": "d3330000-0000-4000-a000-000000000001", "order_id": "__SQL_UUID__load:order:10", "numero_odv": 150, "titolo": "QA150", "descrizione": "QA150"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='fv_progetti';payload jsonb:='{"id": "__SQL_UUID__load150:fv_progetti", "company_id": "d3330000-0000-4000-a000-000000000001", "numero": "QA150", "titolo": "QA150", "archetipo": "privato_prima", "indirizzo": "QA150"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='sr_progetti';payload jsonb:='{"id": "__SQL_UUID__load150:sr_progetti", "company_id": "d3330000-0000-4000-a000-000000000001", "code": "QA150"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='rst_progetti';payload jsonb:='{"id": "__SQL_UUID__load150:rst_progetti", "company_id": "d3330000-0000-4000-a000-000000000001"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='bgn_progetti';payload jsonb:='{"id": "__SQL_UUID__load150:bgn_progetti", "company_id": "d3330000-0000-4000-a000-000000000001"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='tet_progetti';payload jsonb:='{"id": "__SQL_UUID__load150:tet_progetti", "company_id": "d3330000-0000-4000-a000-000000000001"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='clm_progetti';payload jsonb:='{"id": "__SQL_UUID__load150:clm_progetti", "company_id": "d3330000-0000-4000-a000-000000000001"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='ele_progetti';payload jsonb:='{"id": "__SQL_UUID__load150:ele_progetti", "company_id": "d3330000-0000-4000-a000-000000000001"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='idr_progetti';payload jsonb:='{"id": "__SQL_UUID__load150:idr_progetti", "company_id": "d3330000-0000-4000-a000-000000000001"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='pav_progetti';payload jsonb:='{"id": "__SQL_UUID__load150:pav_progetti", "company_id": "d3330000-0000-4000-a000-000000000001"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='pis_progetti';payload jsonb:='{"id": "__SQL_UUID__load150:pis_progetti", "company_id": "d3330000-0000-4000-a000-000000000001"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='fv_template_pdf';payload jsonb:='{"id": "__SQL_UUID__load150:fv_template_pdf", "company_id": "d3330000-0000-4000-a000-000000000001"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='sr_template_pdf';payload jsonb:='{"id": "__SQL_UUID__load150:sr_template_pdf", "company_id": "d3330000-0000-4000-a000-000000000001"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='quote_pdf_materials';payload jsonb:='{"id": "__SQL_UUID__load150:quote_pdf_materials", "company_id": "d3330000-0000-4000-a000-000000000001", "name": "QA150", "storage_path": "qa150.pdf", "created_by": "83330000-0000-4000-a000-000000000001"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='email_outbox';payload jsonb:='{"id": "__SQL_UUID__load150:email_outbox", "company_id": "d3330000-0000-4000-a000-000000000001", "user_id": "83330000-0000-4000-a000-000000000001", "to_emails": ["qa150@example.invalid"]}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='email_inbox';payload jsonb:='{"id": "__SQL_UUID__load150:email_inbox", "company_id": "d3330000-0000-4000-a000-000000000001", "from_email": "qa150@example.invalid", "to_email": "qa150@example.invalid"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='preventivo_da_foto_runs';payload jsonb:='{"id": "__SQL_UUID__load150:preventivo_da_foto_runs", "company_id": "d3330000-0000-4000-a000-000000000001", "source": "manual_ui"}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;
do $seed$ declare tab text:='computo_preventivo_drafts';payload jsonb:='{"id": "__SQL_UUID__load150:computo_preventivo_drafts", "company_id": "d3330000-0000-4000-a000-000000000001", "created_by": "83330000-0000-4000-a000-000000000001", "payload": {"versione": 1, "voci": [], "allegati": []}}'::jsonb;cols text;vals text;rid uuid;begin
 if to_regclass('public.'||tab) is null then raise notice 'QA150 source table unavailable: %',tab;return;end if;
 select string_agg(format('%I',a.attname),',' order by a.attnum),string_agg(case when value#>>'{}' like '__SQL_UUID__%' then format('md5(%L)::uuid',substr(value#>>'{}',13)) else format('%L::%s',case when a.atttypid='text[]'::regtype then '{qa150@example.invalid}' when jsonb_typeof(value)='object' then value::text else value#>>'{}' end,format_type(a.atttypid,a.atttypmod)) end,',' order by a.attnum)
 into cols,vals from jsonb_each(payload) e join pg_attribute a on a.attrelid=to_regclass('public.'||tab) and a.attname=e.key and a.attnum>0 and not a.attisdropped;
 execute format('insert into public.%I(%s) values(%s)',tab,cols,vals);
 rid:=case when exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped) then md5('load150:'||tab)::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end;
 insert into qa150_sources values(tab,rid,'d3330000-0000-4000-a000-000000000001',true);
 end $seed$;

insert into qa150_sources values
('orders',md5('load:order:10')::uuid,'d3330000-0000-4000-a000-000000000001',true),
('quotes',md5('load:quote:2')::uuid,'d3330000-0000-4000-a000-000000000001',true),
('marketing_opportunities',md5('load:opportunity')::uuid,'d3330000-0000-4000-a000-000000000001',true),
('marketing_contacts',md5('load:contact')::uuid,'d3330000-0000-4000-a000-000000000001',true),
('personal_upload','83330000-0000-4000-a000-000000000002','d3330000-0000-4000-a000-000000000001',true),
('company_catalog','d3330000-0000-4000-a000-000000000001','d3330000-0000-4000-a000-000000000001',true);
-- Aliases resolve the same seeded canonical row, never fabricate a grant.
insert into qa150_sources select alias,s.source_id,s.company_id,s.seeded from (values('quote','quotes'),('order','orders'),('opportunity','marketing_opportunities'),('contact','marketing_contacts'),('survey','surveys'),('signature_request','signature_requests'),('order_item','order_items'),('purchase_order','purchase_orders'),('sal','appalto_sal')) a(alias,canonical) join qa150_sources s on s.source_type=a.canonical;
insert into qa150_sources select t,md5('load150:missing')::uuid,'d3330000-0000-4000-a000-000000000001',false from unnest(array['quotes','orders','marketing_opportunities','marketing_contacts','appointments','surveys','survey_media','tasks','invoices','marketing_documents','signature_requests','order_attachments','order_item_attachments','order_items','purchase_orders','appalto_sal','computo_uploads','document_analysis_results','documento_sessioni','contratti_subappalto','ordini_variazione','fv_progetti','sr_progetti','sr_preventivi','rst_progetti','bgn_progetti','tet_progetti','clm_progetti','ele_progetti','idr_progetti','pav_progetti','pis_progetti','fv_template_pdf','sr_template_pdf','quote_pdf_materials','email_outbox','email_inbox','rapportini','rapportini_lavoro','order_work_reports','preventivo_da_foto_runs','computo_preventivo_drafts']) t;

-- Mixed protected/foreign signature groups, empty group and finance-denied quote.
insert into public.signature_requests(id,company_id,order_id,quote_id,signer_email,created_by,gruppo_firma_id)
select md5('load150:signature:'||i)::uuid,case when i=4 then 'd3330000-0000-4000-a000-000000000002'::uuid else 'd3330000-0000-4000-a000-000000000001'::uuid end,
 case when i=2 then md5('load:order:20')::uuid when i=4 then md5('load:foreign')::uuid when i=5 then null else md5('load:order:10')::uuid end,
 case when i=5 then md5('load:quote:1')::uuid end,'qa150@example.invalid','83330000-0000-4000-a000-000000000001',
 md5(case when i in(1,2) then 'load150:group-mixed' when i in(3,4) then 'load150:group-foreign' else 'load150:group-values' end)::uuid from generate_series(1,5)i;
insert into qa150_sources select 'signature_group',md5('load150:group-'||kind)::uuid,'d3330000-0000-4000-a000-000000000001',kind<>'empty' from unnest(array['good','mixed','foreign','values','empty'])kind;
insert into private.commercial_storage_links(bucket_id,object_path,company_id,source_type,source_id,origin_table,origin_id,created_by,staged_until,finalized_at) values
('order-attachments','orders/'||md5('load:order:10')::text||'/active150.pdf','d3330000-0000-4000-a000-000000000001','personal_upload','83330000-0000-4000-a000-000000000002','__stage',md5('load150:active')::uuid,'83330000-0000-4000-a000-000000000002',now()+interval '1 hour',null),
('order-attachments','orders/'||md5('load:order:10')::text||'/final150.pdf','d3330000-0000-4000-a000-000000000001','personal_upload','83330000-0000-4000-a000-000000000002','__stage',md5('load150:final')::uuid,'83330000-0000-4000-a000-000000000002',null,now()),
('order-attachments','orders/'||md5('load:order:10')::text||'/final150.pdf','d3330000-0000-4000-a000-000000000001','orders',md5('load:order:20')::uuid,'orders',md5('load:order:20')::uuid,null,null,now());
reset role;
set local session_replication_role=origin;
do $qa150_owner$ begin
 execute format('set local role %I',current_setting('eic_qa150.owner_role'));
end $qa150_owner$;

-- Quattro lotti per identità con lo stesso timeout. Tutti gli attori, incluso il caso
-- anonimo, attraversano la stessa matrice nella stessa transazione.
do $actors$
begin
 if (select count(*) from public.profiles where id::text like '83330000-%') <> 4 then
  raise exception 'QA150 unexpected actor cohort';
 end if;
end $actors$;
create temporary table qa150_lotti(
 identita text, lotto integer check(lotto between 0 and 3), decisioni integer, intersezioni integer,
 primary key(identita,lotto)
) on commit drop;
create function pg_temp.qa150_run(actor uuid, lotto integer) returns void language plpgsql as $all_sources$
declare s record;action text;company uuid;depth int;seen text[];old jsonb;fresh jsonb;values_old jsonb;expected boolean;n int:=0;nv int:=0;seeded_types int;
begin
 select count(distinct source_type) into seeded_types from qa150_sources where seeded;
 if actor is not null and not exists(select from public.profiles where id=actor) then
  raise exception 'QA150 missing actor';
 end if;
  perform set_config('request.jwt.claim.sub',coalesce(actor::text,''),true);
  for s in select * from (
    select q.*, (row_number() over(order by source_type,source_id)-1)%4 as gruppo from qa150_sources q
  ) t where gruppo=lotto order by source_type,source_id loop
   foreach action in array array['view','view_values','create','edit','delete','select','insert','update','invalid',null] loop
    foreach company in array array[s.company_id,null,'d3330000-0000-4000-a000-000000000002'::uuid] loop
     foreach depth in array array[0,13,null] loop
      for seen in select array[]::text[] union all select array[coalesce(private.commercial_storage_source_table(s.source_type),s.source_type)||':'||s.source_id::text] union all select null::text[] loop
       old:=private.commercial_storage_source_riferimento_092000(actor,s.source_type,s.source_id,action,company,depth,seen);
       fresh:=private.commercial_storage_source(actor,s.source_type,s.source_id,action,company,depth,seen);
       if old is distinct from fresh then raise exception 'QA150 source changed: type=% action=% company=% depth=% seen=% old=% new=%',s.source_type,action,company,depth,seen,old,fresh;end if;n:=n+1;
       -- The fused worker's propagated values requirement equals intersection
       -- of independent old action and view_values traversals, including NULL.
       values_old:=private.commercial_storage_source_riferimento_092000(actor,s.source_type,s.source_id,'view_values',company,depth,seen);
       expected:=(old->>'allowed')::boolean and (values_old->>'allowed')::boolean;
       fresh:=private.commercial_storage_source_azione_e_valori(true,actor,s.source_type,s.source_id,action,company,depth,seen);
       if (fresh->>'allowed')::boolean is distinct from expected then raise exception 'QA150 values fusion changed: % % depth % expected % new %',s.source_type,action,depth,expected,fresh;end if;nv:=nv+1;
      end loop;
     end loop;
    end loop;
   end loop;
  end loop;
 insert into qa150_lotti values(coalesce(actor::text,'anon'),lotto,n,nv);
 raise notice 'PASS QA150 batch: % exact JSON decisions; % action/value intersections; % seeded source types plus missing/unsupported sources',n,nv,seeded_types;
end $all_sources$;
select pg_temp.qa150_run('83330000-0000-4000-a000-000000000001'::uuid,0);
select pg_temp.qa150_run('83330000-0000-4000-a000-000000000001'::uuid,1);
select pg_temp.qa150_run('83330000-0000-4000-a000-000000000001'::uuid,2);
select pg_temp.qa150_run('83330000-0000-4000-a000-000000000001'::uuid,3);
select pg_temp.qa150_run('83330000-0000-4000-a000-000000000002'::uuid,0);
select pg_temp.qa150_run('83330000-0000-4000-a000-000000000002'::uuid,1);
select pg_temp.qa150_run('83330000-0000-4000-a000-000000000002'::uuid,2);
select pg_temp.qa150_run('83330000-0000-4000-a000-000000000002'::uuid,3);
select pg_temp.qa150_run('83330000-0000-4000-a000-000000000003'::uuid,0);
select pg_temp.qa150_run('83330000-0000-4000-a000-000000000003'::uuid,1);
select pg_temp.qa150_run('83330000-0000-4000-a000-000000000003'::uuid,2);
select pg_temp.qa150_run('83330000-0000-4000-a000-000000000003'::uuid,3);
select pg_temp.qa150_run('83330000-0000-4000-a000-000000000004'::uuid,0);
select pg_temp.qa150_run('83330000-0000-4000-a000-000000000004'::uuid,1);
select pg_temp.qa150_run('83330000-0000-4000-a000-000000000004'::uuid,2);
select pg_temp.qa150_run('83330000-0000-4000-a000-000000000004'::uuid,3);
select pg_temp.qa150_run(null::uuid,0);
select pg_temp.qa150_run(null::uuid,1);
select pg_temp.qa150_run(null::uuid,2);
select pg_temp.qa150_run(null::uuid,3);


do $copertura$
declare attese bigint;
begin
 -- 10 azioni, 3 aziende, 3 profondità e 3 percorsi per ogni sorgente.
 select count(*)*10*3*3*3 into attese from qa150_sources;
 if attese=0 or (select count(distinct identita) from qa150_lotti)<>5
 or exists(select from qa150_lotti group by identita having count(*)<>4
           or sum(decisioni)<>attese or sum(intersezioni)<>attese) then
  raise exception 'QA150 matrice incompleta';
 end if;
 raise notice 'PASS QA150 all sources: % exact JSON decisions and intersections per actor',attese;
end $copertura$;

do $lookup$
declare s record;tab text;old jsonb;fresh jsonb;company_key boolean;n int:=0;kind text;company uuid;old_scope jsonb;
begin
 for s in select * from qa150_sources where seeded and source_type<>'signature_group' loop
  tab:=private.commercial_storage_source_table(s.source_type);company_key:=not exists(select from pg_attribute where attrelid=to_regclass('public.'||tab) and attname='id' and not attisdropped);
  execute format('select to_jsonb(x) from public.%I x where %I=$1',tab,case when company_key then 'company_id' else 'id' end) into old using s.source_id;
  fresh:=private.commercial_record_by_id(tab,s.source_id,company_key);
  if old is distinct from fresh then raise exception 'QA150 static row lookup changed: %',tab;end if;n:=n+1;
 end loop;
 foreach kind in array array['contact','opportunity','appointment','quote','order','task','invoice','unknown',null] loop
  for s in select * from qa150_sources where seeded and private.commercial_storage_source_table(source_type) in ('marketing_contacts','marketing_opportunities','appointments','quotes','orders','tasks','invoices') loop
   foreach company in array array[s.company_id,null,'d3330000-0000-4000-a000-000000000002'::uuid] loop
    old_scope:=private.qa_storage150_record_scope(company,kind,s.source_id);
    fresh:=private.commercial_record_scope(company,kind,s.source_id);
    if old_scope is distinct from fresh then raise exception 'QA150 record scope changed: % company %',kind,company;end if;n:=n+1;
   end loop;
  end loop;
 end loop;
 raise notice 'PASS QA150 row/scope lookup: % exact comparisons including null and foreign company',n;
end $lookup$;

do $paths$
declare actor uuid;bucket text;path text;action text;old boolean;fresh boolean;n int:=0;
begin
 for actor in select id from public.profiles where id::text like '83330000-%' union all select null::uuid loop
  perform set_config('request.jwt.claim.sub',coalesce(actor::text,''),true);
  for bucket,path in
   select 'quote-pdfs','d3330000-0000-4000-a000-000000000001/firmati/gruppo-'||md5('load150:group-'||kind)::text||'.pdf' from unnest(array['good','mixed','foreign','values','empty'])kind
   union all select 'order-attachments','orders/'||md5('load:order:10')::text||'/'||kind||'150.pdf' from unnest(array['active','final'])kind
   union all select 'order-attachments','../escape.pdf' union all select 'order-attachments',E'bad\\path.pdf' loop
   foreach action in array array['view','create','edit','delete','invalid',null] loop
    old:=private.commercial_storage_decision_riferimento_092000(actor,bucket,path,action);
    fresh:=private.commercial_storage_decision(actor,bucket,path,action);
    if old is distinct from fresh then raise exception 'QA150 group/staging/path decision changed: % % %',bucket,path,action;end if;n:=n+1;
    if actor='83330000-0000-4000-a000-000000000003' and action='view' and path like '%/active150.pdf' and fresh then raise exception 'QA150 staging admitted another actor';end if;
    if actor='83330000-0000-4000-a000-000000000002' and action='view' and path like '%/final150.pdf' and fresh then raise exception 'QA150 finalized personal staging bypassed protected parent';end if;
   end loop;
  end loop;
 end loop;
 raise notice 'PASS QA150 groups/path/staging: % exact comparisons',n;
end $paths$;

do $clients$
declare role_name text;n int:=0;
begin
 foreach role_name in array array['anon','authenticated','service_role'] loop
  if has_function_privilege(role_name,'private.commercial_record_by_id(text,uuid,boolean)','execute') or has_function_privilege(role_name,'private.commercial_storage_source_azione_e_valori(boolean,uuid,text,uuid,text,uuid,integer,text[])','execute') then raise exception 'QA150 helper granted to %',role_name;end if;
  execute format('set local role %I',role_name);
  begin perform private.commercial_record_by_id('orders',null,false);raise exception 'QA150 lookup callable by client';exception when insufficient_privilege then n:=n+1;end;
  begin perform private.commercial_storage_source_azione_e_valori(false,null,'orders',null,'view',null,0,'{}');raise exception 'QA150 worker callable by client';exception when insufficient_privilege then n:=n+1;end;
  execute format('set local role %I',current_setting('eic_qa150.owner_role'));
 end loop;
 if n<>6 then raise exception 'QA150 negative client EXECUTE incomplete';end if;
 raise notice 'PASS QA150 helper clients: all 6 real calls denied with insufficient_privilege';
end $clients$;
-- Additional direct comparison against the live 093 memo worker, not only 092 reference.
do $exact093$
declare actor uuid;s record;action text;company uuid;old jsonb;fresh jsonb;values_old jsonb;n int:=0;
begin
 for actor in select id from public.profiles where id::text like '83330000-%' union all select null::uuid loop
  perform set_config('request.jwt.claim.sub',coalesce(actor::text,''),true);
  for s in select * from qa150_sources loop
   foreach action in array array['view','view_values','create','edit','delete','invalid',null] loop
    foreach company in array array[s.company_id,null,'d3330000-0000-4000-a000-000000000002'::uuid] loop
     old:=private.commercial_storage_source_senza_riletture('{}'::jsonb,actor,s.source_type,s.source_id,action,company,0,'{}')-'__eic_storage_memo';
     fresh:=private.commercial_storage_source(actor,s.source_type,s.source_id,action,company,0,'{}');
     if old is distinct from fresh then raise exception 'QA150 exact093 source changed: % % %',s.source_type,action,company;end if;
     values_old:=private.commercial_storage_source_senza_riletture('{}'::jsonb,actor,s.source_type,s.source_id,'view_values',company,0,'{}')-'__eic_storage_memo';
     fresh:=private.commercial_storage_source_azione_e_valori(true,actor,s.source_type,s.source_id,action,company,0,'{}');
     if (fresh->>'allowed')::boolean is distinct from ((old->>'allowed')::boolean and (values_old->>'allowed')::boolean) then raise exception 'QA150 exact093 values changed: % % %',s.source_type,action,company;end if;n:=n+1;
    end loop;
   end loop;
  end loop;
 end loop;
 raise notice 'PASS QA150 direct 093 memo worker: % exact JSON and % independent action/value intersections',n,n;
end $exact093$;

do $positive_controls$
declare A uuid:='83330000-0000-4000-a000-000000000001';S uuid:='83330000-0000-4000-a000-000000000002';C uuid:='d3330000-0000-4000-a000-000000000001';r jsonb;tab text;rid uuid;old jsonb;fresh jsonb;
begin
 perform set_config('request.jwt.claim.sub',A::text,true);
 r:=private.commercial_storage_source(A,'signature_group',md5('load150:group-good')::uuid,'view',C);
 if (r->>'allowed')::boolean is distinct from true then raise exception 'QA150 positive good signature group failed';end if;
 r:=private.commercial_storage_source(A,'signature_group',md5('load150:group-foreign')::uuid,'view',C);
 if (r->>'allowed')::boolean is distinct from false then raise exception 'QA150 foreign signature group admitted';end if;
 perform set_config('request.jwt.claim.sub',S::text,true);
 r:=private.commercial_storage_source(S,'signature_group',md5('load150:group-mixed')::uuid,'view',C);
 if (r->>'allowed')::boolean is distinct from false then raise exception 'QA150 mixed protected signature group admitted';end if;
 r:=private.commercial_storage_source(S,'signature_group',md5('load150:group-values')::uuid,'view',C);
 if (r->>'allowed')::boolean is distinct from false then raise exception 'QA150 values-denied signature group admitted';end if;
 r:=private.commercial_storage_source(S,'personal_upload',S,'view',C);
 if (r->>'allowed')::boolean is distinct from true then raise exception 'QA150 owner personal upload denied';end if;
 r:=private.commercial_storage_source(S,'personal_upload','83330000-0000-4000-a000-000000000003','view',C);
 if (r->>'allowed')::boolean is distinct from false then raise exception 'QA150 another user personal upload admitted';end if;
 foreach tab in array array['fv_template_pdf','sr_template_pdf'] loop
  select source_id into strict rid from qa150_sources where source_type=tab and seeded;
  r:=private.commercial_storage_source(S,tab,rid,'view',C);
  if (r->>'allowed')::boolean is distinct from true then raise exception 'QA150 member template view denied: %',tab;end if;
  r:=private.commercial_storage_source(S,tab,rid,'edit',C);
  if (r->>'allowed')::boolean is distinct from false then raise exception 'QA150 staff template edit admitted: %',tab;end if;
  execute format('select to_jsonb(x) from public.%I x where company_id=$1',tab) into old using C;
  fresh:=private.commercial_record_by_id(tab,C,true);
  if fresh is null or fresh is distinct from old then raise exception 'QA150 company-keyed template lookup changed: %',tab;end if;
 end loop;
 raise notice 'PASS QA150 positive controls: valid group, own upload and template read allowed; foreign/protected/value-denied groups, peer upload and template writes denied; company-key template branch exact';
end $positive_controls$;
rollback;
