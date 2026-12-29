begin;
set local statement_timeout='120s';
-- Solo replay/clone isolato: tutti i dati e i permessi di test sono annullati.
do $owner$ declare role_name name;begin
 select pg_get_userbyid(proowner) into strict role_name from pg_proc where oid='public.commercial_ancestor_access(uuid,jsonb,text)'::regprocedure;
 perform set_config('eic_qa190.owner_role',role_name,true);execute format('set local role %I',role_name);
end $owner$;
do $reference$ declare d text;b text;begin
 select pg_get_functiondef(oid),prosrc into strict d,b from pg_proc where oid='public.commercial_ancestor_access(uuid,jsonb,text)'::regprocedure;
 -- Il secondo corpo è quello della 20300115091000: non mette il veto allo studio esterno con delega. Per i membri,
 -- i bloccati, le altre aziende e chi non esiste le risposte devono restare quelle della versione di riferimento.
 -- Il terzo (20300131217000) è il secondo più la strada breve per amministratori e titolari sulle righe semplici.
 if md5(b) not in ('3e7ebdc969b31181341d7ebbef6e0c3b','8419c2f119e26d11e1547f9de41e4d96','4ff4a45d451db1107640a0fdd4d9a03d') then raise exception 'QA190 canonical migration not applied';end if;
 d:=replace(d,'public.commercial_ancestor_access','public.qa190_reference');
 execute replace(d,b,$old_body$
DECLARE comp uuid;
BEGIN
  IF NOT private.commercial_governo_attivo(p_company_id) THEN
    comp:=coalesce(p_company_id, private.commercial_azienda_della_riga(p_row));
    IF comp IS NOT NULL THEN
      RETURN private.commercial_member(auth.uid(), comp);
    END IF;
  END IF;
  RETURN private.commercial_ancestor_allowed(auth.uid(), p_company_id, p_row, p_action);
END $old_body$);
 revoke all on function public.qa190_reference(uuid,jsonb,text) from public,anon,authenticated,service_role;
 grant execute on function public.qa190_reference(uuid,jsonb,text) to authenticated;
end $reference$;
reset role;set local session_replication_role=replica;
do $owner$ begin execute format('set local role %I',current_setting('eic_qa190.owner_role'));end $owner$;
insert into public.companies(id,name,email,status,payment_method,billing_mode) values
 ('d1900000-0000-4000-a000-000000000001','QA190 A','qa190-a@example.invalid','active','comped','native'),
 ('d1900000-0000-4000-a000-000000000002','QA190 B','qa190-b@example.invalid','active','comped','native');
insert into auth.users(id,email) select ('81900000-0000-4000-a000-'||lpad(i::text,12,'0'))::uuid,'qa190-'||i||'@example.invalid' from generate_series(1,4)i;
insert into public.profiles(id,company_id,first_name,last_name,email,is_blocked)
 select id,case when right(id::text,1)='4' then 'd1900000-0000-4000-a000-000000000002'::uuid else 'd1900000-0000-4000-a000-000000000001'::uuid end,
 'Utente','QA190',email,right(id::text,1)='3' from auth.users where id::text like '81900000-%';
insert into public.user_roles(user_id,role) select id,case when right(id::text,1)='1' then 'company_admin'::public.app_role else 'company_staff'::public.app_role end from public.profiles where id::text like '81900000-%';
insert into public.staff_permissions(user_id,company_id,permessi_dettagliati,can_view_orders,can_view_costs,can_view_order_amounts)
 select id,company_id,true,true,true,true from public.profiles where id::text like '81900000-%';
insert into public.orders(id,company_id,description,total_amount,deleted_at) values
 (md5('qa190:orderA')::uuid,'d1900000-0000-4000-a000-000000000001','QA190 A',100,null),
 (md5('qa190:orderB')::uuid,'d1900000-0000-4000-a000-000000000002','QA190 B',100,null),
 (md5('qa190:deleted')::uuid,'d1900000-0000-4000-a000-000000000001','QA190 deleted',100,now());
insert into public.order_items(id,order_id,name,quantity,unit_price) values
 (md5('qa190:itemA')::uuid,md5('qa190:orderA')::uuid,'QA190 A',1,100),
 (md5('qa190:itemB')::uuid,md5('qa190:orderB')::uuid,'QA190 B',1,100);
insert into public.quotes(id,company_id,quote_number,created_by) values
 (md5('qa190:quoteB')::uuid,'d1900000-0000-4000-a000-000000000002','QA190-B','81900000-0000-4000-a000-000000000004');
insert into public.marketing_pipelines(id,company_id,name) values(md5('qa190:pipelineB')::uuid,'d1900000-0000-4000-a000-000000000002','QA190 private');
insert into public.commercial_resource_policies(company_id,resource_type,resource_id,mode) values
 ('d1900000-0000-4000-a000-000000000002','pipeline',md5('qa190:pipelineB')::uuid,'admin');
reset role;set local session_replication_role=origin;
do $owner$ begin execute format('set local role %I',current_setting('eic_qa190.owner_role'));end $owner$;
create temp table qa190_variants(name text,row_data jsonb,arg_company uuid);
insert into qa190_variants values
 ('raw_itemA',(select to_jsonb(x) from public.order_items x where id=md5('qa190:itemA')::uuid),null),
 ('single_parent',jsonb_build_object('order_id',md5('qa190:orderA')::uuid),null),
 ('raw_itemB',(select to_jsonb(x) from public.order_items x where id=md5('qa190:itemB')::uuid),null),
 ('company_json',jsonb_build_object('company_id','d1900000-0000-4000-a000-000000000001'),null),
 ('cross_parents',jsonb_build_object('order_id',md5('qa190:orderA')::uuid,'quote_id',md5('qa190:quoteB')::uuid),null),
 ('unresolved',jsonb_build_object('order_id',md5('qa190:orderA')::uuid,'commercial_unresolved',true),null),
 ('deleted',jsonb_build_object('order_id',md5('qa190:deleted')::uuid),null),
 ('direct_scope',jsonb_build_object('order_id',md5('qa190:orderA')::uuid,'commercial_pipeline_id',md5('qa190:pipelineB')::uuid),null),
 ('nested_scope',jsonb_build_object('order_id',md5('qa190:orderA')::uuid,'metadata',jsonb_build_object('_commercial_scope',jsonb_build_object('pipeline_id',md5('qa190:pipelineB')::uuid))),null),
 ('missing',jsonb_build_object('order_id',md5('qa190:missing')::uuid),null),
 ('section',jsonb_build_object('order_id',md5('qa190:orderA')::uuid,'section_id',md5('qa190:section')::uuid),null),
 ('quote_section',jsonb_build_object('order_id',md5('qa190:orderA')::uuid,'quote_section_id',md5('qa190:section')::uuid),null),
 ('entity',jsonb_build_object('order_id',md5('qa190:orderA')::uuid,'entity_type','unknown','entity_id',md5('qa190:unknown')::uuid),null),
 ('pipeline_null',jsonb_build_object('order_id',md5('qa190:orderA')::uuid,'pipeline_id',null),null),
 ('explicit_company',jsonb_build_object('order_id',md5('qa190:orderB')::uuid),'d1900000-0000-4000-a000-000000000001'),
 ('malformed',jsonb_build_object('order_id','not-a-uuid'),null);
create temp table qa190_cases as select v.*,a.actor,action from qa190_variants v
 cross join (select id actor from public.profiles where id::text like '81900000-%' union all select null::uuid union all select md5('qa190:missing-user')::uuid)a
 cross join unnest(array['view','view_values','edit','delete','assign','move','export','view_stats','configure','create','unexpected',null])action;
create temp table qa190_results(phase text,name text,actor uuid,action text,reference boolean,actual boolean);
grant select on qa190_cases to authenticated;
grant insert,select on qa190_results to authenticated;
do $eligibility$ begin
 if private.commercial_company_plain_chain((select row_data from qa190_variants where name='raw_itemA')) is distinct from 'd1900000-0000-4000-a000-000000000001'::uuid
 then raise exception 'QA190 real raw order_items cannot use verified plain chain';end if;
end $eligibility$;
do $clear$ begin
 perform set_config('commercial.gnulla','',true);
 perform set_config('commercial.gd190000000004000a000000000000001','',true);
 perform set_config('commercial.gd190000000004000a000000000000002','',true);
 if private.commercial_governo_attivo(null) is distinct from true then raise exception 'QA190 wrong global sentinel';end if;
end $clear$;
set local role authenticated;
do $matrix$ declare c record;b boolean;n boolean;begin
 for c in select * from pg_temp.qa190_cases loop
  perform set_config('request.jwt.claims',jsonb_build_object('sub',c.actor,'role','authenticated')::text,true);
  perform set_config('request.jwt.claim.sub',coalesce(c.actor::text,''),true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  perform set_config('request.headers','{"x-azienda-scheda":"d1900000-0000-4000-a000-000000000001"}',true);
  b:=public.qa190_reference(c.arg_company,c.row_data,c.action);
  n:=public.commercial_ancestor_access(c.arg_company,c.row_data,c.action);
  if b is distinct from n then raise exception 'QA190 mismatch %, action %',c.name,c.action;end if;
  insert into pg_temp.qa190_results values('global_true',c.name,c.actor,c.action,b,n);
 end loop;
end $matrix$;
reset role;
do $owner$ begin execute format('set local role %I',current_setting('eic_qa190.owner_role'));end $owner$;

reset role;set local session_replication_role=replica;
do $owner$ begin execute format('set local role %I',current_setting('eic_qa190.owner_role'));end $owner$;
delete from public.commercial_resource_policies;
update public.marketing_calendars set booking_settings=null where booking_settings is not null;
reset role;set local session_replication_role=origin;
do $owner$ begin execute format('set local role %I',current_setting('eic_qa190.owner_role'));end $owner$;
do $clear$ begin
 perform set_config('commercial.gnulla','',true);
 perform set_config('commercial.gd190000000004000a000000000000001','',true);
 perform set_config('commercial.gd190000000004000a000000000000002','',true);
 if private.commercial_governo_attivo(null) is distinct from false then raise exception 'QA190 wrong global sentinel';end if;
end $clear$;
set local role authenticated;
do $matrix$ declare c record;b boolean;n boolean;begin
 for c in select * from pg_temp.qa190_cases loop
  perform set_config('request.jwt.claims',jsonb_build_object('sub',c.actor,'role','authenticated')::text,true);
  perform set_config('request.jwt.claim.sub',coalesce(c.actor::text,''),true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  perform set_config('request.headers','{"x-azienda-scheda":"d1900000-0000-4000-a000-000000000001"}',true);
  b:=public.qa190_reference(c.arg_company,c.row_data,c.action);
  n:=public.commercial_ancestor_access(c.arg_company,c.row_data,c.action);
  if b is distinct from n then raise exception 'QA190 mismatch %, action %',c.name,c.action;end if;
  insert into pg_temp.qa190_results values('global_false',c.name,c.actor,c.action,b,n);
 end loop;
end $matrix$;
reset role;
do $owner$ begin execute format('set local role %I',current_setting('eic_qa190.owner_role'));end $owner$;

do $checks$ declare r record;begin
 if exists(select from qa190_results where reference is distinct from actual) then raise exception 'QA190 decision changed';end if;
 if (select count(*) from qa190_results)<2304 then raise exception 'QA190 matrix incomplete';end if;
 if not exists(select from qa190_results where phase='global_false' and name='unresolved' and actor='81900000-0000-4000-a000-000000000002' and action='view' and reference is true and actual is true) then
  raise exception 'QA190 global false unresolved regression';end if;
 raise notice 'PASS QA190 native reference equality: %, global true and false, real raw child eligible',(select count(*) from qa190_results);
end $checks$;
rollback;
