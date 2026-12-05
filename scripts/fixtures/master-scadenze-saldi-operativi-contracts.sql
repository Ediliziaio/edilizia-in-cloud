-- Disposable canonical full history ONLY; invented actors and documents rollback.
-- No helper replacements, new grants, policy bypasses or modified customer data.
begin;
set local lock_timeout='5s';set local statement_timeout='60s';
set local session_replication_role=replica;
insert into public.companies(id,name,email,status,payment_method)values
('ae220000-0000-4000-a000-000000000001','SCAD readonly laboratory','scad-readonly@example.test','active','comped'),
('ae220000-0000-4000-a000-000000000002','Foreign SCAD laboratory','scad-foreign@example.test','active','comped');
insert into auth.users(id)select('ae220000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid from generate_series(10,14)n;
insert into public.profiles(id,company_id,first_name,last_name,email,is_blocked)select id,
case when id='ae220000-0000-4000-a000-000000000013'then 'ae220000-0000-4000-a000-000000000002'::uuid else 'ae220000-0000-4000-a000-000000000001'::uuid end,
'Synthetic','SCAD',id||'@example.test',id='ae220000-0000-4000-a000-000000000014'::uuid from auth.users where id::text like 'ae220000-%';
insert into public.user_roles(user_id,role)select id,case when id='ae220000-0000-4000-a000-000000000010'then 'company_admin'::public.app_role else 'company_staff'::public.app_role end from public.profiles where id::text like 'ae220000-%';
insert into public.staff_permissions(user_id,company_id,permessi_dettagliati,sola_lettura)select id,company_id,true,true from public.profiles where id::text like 'ae220000-%'and id<>'ae220000-0000-4000-a000-000000000010';
-- Explicitly close every module default on these invented actors before enabling
-- SCAD only: a hidden default must not turn this into an administrative test.
do $flags$declare assignments text;begin
 select string_agg(format('%I=false',attname),',')into assignments from pg_attribute where attrelid='public.staff_permissions'::regclass and attname like 'can_%'and atttypid='boolean'::regtype and attnum>0 and not attisdropped;
 execute 'update public.staff_permissions set '||assignments||' where user_id::text like ''ae220000-%''';
end $flags$;
update public.staff_permissions set can_view_scadenzario=true where user_id in('ae220000-0000-4000-a000-000000000011','ae220000-0000-4000-a000-000000000013','ae220000-0000-4000-a000-000000000014');
insert into private.commercial_access_serialization(company_id)values('ae220000-0000-4000-a000-000000000001'),('ae220000-0000-4000-a000-000000000002');
insert into public.company_feature_overrides(company_id,feature_key,is_enabled)values('ae220000-0000-4000-a000-000000000001','crm_advanced_access',true),('ae220000-0000-4000-a000-000000000001','crm_private_calendars',true);
insert into public.invoices(id,company_id,client_company_name,invoice_number,issue_date,document_type,status,subtotal,tax_amount,total,paid_amount,external_provider,created_by)
select('ae220000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'ae220000-0000-4000-a000-000000000001','Private invoice header','SCAD-READ-'||n,'2026-01-01','invoice','issued',1000,0,1000,0,
case when n=22 then 'xml_import'else 'fattureincloud'end,'ae220000-0000-4000-a000-000000000010'::uuid from generate_series(20,22)n;
insert into public.invoices(id,company_id,client_company_name,invoice_number,issue_date,document_type,status,subtotal,tax_amount,total,paid_amount,external_provider,credited_invoice_id,created_by)
select('ae220000-0000-4000-a000-'||lpad((n+20)::text,12,'0'))::uuid,'ae220000-0000-4000-a000-000000000001','Private credit header','SCAD-CREDIT-'||n,'2026-01-02','credit_note','issued',200,0,200,0,'fattureincloud',
('ae220000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'ae220000-0000-4000-a000-000000000010'::uuid from generate_series(20,22)n;
insert into public.scadenze(id,company_id,tipo,description,amount,due_date,invoice_id,status,paid_amount,is_auto_generated,auto_source,created_by)
select('ae220000-0000-4000-a000-'||lpad((n+10)::text,12,'0'))::uuid,'ae220000-0000-4000-a000-000000000001','incasso_cliente','Visible physical schedule',case when n=21 then 900 else 1000 end,'2026-01-31',
('ae220000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'da_pagare',0,true,'invoice','ae220000-0000-4000-a000-000000000010'::uuid from generate_series(20,22)n;
insert into public.invoices(id,company_id,client_company_name,invoice_number,issue_date,document_type,status,subtotal,tax_amount,total,paid_amount,external_provider)values('ae220000-0000-4000-a000-000000000090','ae220000-0000-4000-a000-000000000002','Synthetic foreign client','Foreign header','2026-01-01','invoice','issued',9999,0,9999,0,'fattureincloud');
insert into public.scadenze(id,company_id,tipo,description,amount,due_date,invoice_id,status,paid_amount,is_auto_generated,auto_source)values('ae220000-0000-4000-a000-000000000091','ae220000-0000-4000-a000-000000000002','incasso_cliente','Foreign schedule',9999,'2026-01-31','ae220000-0000-4000-a000-000000000090','da_pagare',0,true,'invoice');
set local session_replication_role=origin;
set local request.jwt.claims='{"role":"authenticated","sub":"ae220000-0000-4000-a000-000000000010"}';
set local request.jwt.claim.sub='ae220000-0000-4000-a000-000000000010';set local request.jwt.claim.role='authenticated';set local request.method='POST';
set local role authenticated;
do $actual_evidence$declare n integer;r jsonb;begin
 -- Configure privacy before the first document lookup in this rollback
 -- transaction. In real requests the next transaction sees the new policy;
 -- here an earlier payment would retain the native government=false cache.
 r:=public.commercial_create_pipeline('ae220000-0000-4000-a000-000000000001','Private SCAD laboratory','[{"name":"New","auto_status":"open"}]','{"mode":"admin","grants":[],"protect_values":true}');
 if r->>'id'is null then raise exception 'EIC_SCADENZE_FINITE_ACTIVATION_MISSING';end if;
 perform set_config('eic.fixture.scad_pipeline',r->>'id',true);
 for n in 20..22 loop perform public.registra_incasso_importato_idempotente('ae220000-0000-4000-a000-000000000001',('ae220000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,gen_random_uuid(),300,'2026-01-03','cash');end loop;
end $actual_evidence$;
reset role;
set local session_replication_role=replica;
insert into public.orders(id,company_id,description,total_amount,order_type,valorizzazione,commercial_pipeline_id)values('ae220000-0000-4000-a000-000000000070','ae220000-0000-4000-a000-000000000001','Hidden parent synthetic',1000,'appaltatore_lavoro','a_misura',current_setting('eic.fixture.scad_pipeline')::uuid);
insert into public.invoices(id,company_id,order_id,client_company_name,invoice_number,issue_date,document_type,status,subtotal,tax_amount,total,paid_amount,external_provider)values('ae220000-0000-4000-a000-000000000071','ae220000-0000-4000-a000-000000000001','ae220000-0000-4000-a000-000000000070','Synthetic hidden client','Hidden invoice header','2026-01-01','invoice','issued',1000,0,1000,0,'fattureincloud');
insert into public.scadenze(id,company_id,tipo,description,amount,due_date,invoice_id,status,paid_amount,is_auto_generated,auto_source)values('ae220000-0000-4000-a000-000000000072','ae220000-0000-4000-a000-000000000001','incasso_cliente','Hidden schedule',1000,'2026-01-31','ae220000-0000-4000-a000-000000000071','da_pagare',0,true,'invoice');
set local session_replication_role=origin;
set local request.jwt.claims='{"role":"authenticated","sub":"ae220000-0000-4000-a000-000000000011"}';
set local request.jwt.claim.sub='ae220000-0000-4000-a000-000000000011';set local role authenticated;
do $readonly_scad$
declare r record;c uuid:='ae220000-0000-4000-a000-000000000001';n integer;s uuid;ids uuid[];f record;
begin
 if not public.puo_vedere_scadenze(c)or public.has_permission(auth.uid(),'can_view_billing')or not public.utente_sola_lettura(c)then raise exception 'EIC_SCADENZE_FINITE_READONLY_PRECONDITION';end if;
 if public.commercial_can_access(c,'pipeline',current_setting('eic.fixture.scad_pipeline')::uuid,'view')then raise exception 'EIC_SCADENZE_FINITE_PRIVATE_PIPELINE_PRECONDITION';end if;
 if public.commercial_ancestor_access(c,jsonb_build_object('company_id',c,'invoice_id','ae220000-0000-4000-a000-000000000071'))then raise exception 'EIC_SCADENZE_FINITE_PRIVATE_PARENT_PRECONDITION';end if;
 if exists(select 1 from public.invoices where company_id=c)then raise exception 'EIC_SCADENZE_FINITE_HEADER_LEAK';end if;
 if exists(select 1 from public.documenti_fiscali_elenco_operativo where company_id=c and origine='importata')then raise exception 'EIC_SCADENZE_FINITE_OPERATIVE_HEADER_LEAK';end if;
 for n in 30..32 loop
 s:=('ae220000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid;
 select *into strict r from public.scadenze_saldi_per_id(c,array[s]);
 if r.paid_amount<>300 or r.fattura_netto_canonico<>800 or r.fattura_incassato_canonico<>300 or r.fattura_netto_canonico-r.fattura_incassato_canonico<>500 then raise exception 'EIC_SCADENZE_FINITE_ECONOMIC_VALUE';end if;
 if n=31 then
 if r.piano_nc_da_verificare is not true then raise exception 'EIC_SCADENZE_FINITE_REVIEW_FLAG';end if;
 else if r.amount<>800 or r.credit_note_applied is not true or r.amount-r.paid_amount<>500 then raise exception 'EIC_SCADENZE_FINITE_NET_VALUE';end if;end if;
 end loop;
 -- Real23 composition, not a local mock: incomplete rate is replaced once by
 -- the net residual without inventing a due date or exposing its invoice.
 select *into strict f from public.scadenzario_fonti(c)where invoice_id='ae220000-0000-4000-a000-000000000021';
 if f.auto_source<>'fonte_fattura_importata'or f.amount<>800 or f.paid_amount<>300 or f.amount-f.paid_amount<>500 or f.due_date is not null then raise exception 'EIC_SCADENZE_FINITE_UNPLANNED_SOURCE';end if;
 begin perform *from public.scadenze_saldi_per_id('ae220000-0000-4000-a000-000000000002',array[s]);raise exception 'EIC_SCADENZE_FINITE_DETAIL_FOREIGN_ALLOWED';exception when insufficient_privilege then null;end;
 begin perform *from public.scadenze_saldi_per_id(c,array['ae220000-0000-4000-a000-000000000072'::uuid]);raise exception 'EIC_SCADENZE_FINITE_DETAIL_HIDDEN_ALLOWED';exception when insufficient_privilege then null;end;
 begin perform *from private.scadenze_saldi_autorizzati('ae220000-0000-4000-a000-000000000002',array['ae220000-0000-4000-a000-000000000091'::uuid]);raise exception 'EIC_SCADENZE_FINITE_FOREIGN_ALLOWED';exception when insufficient_privilege then null;end;
 begin perform *from private.scadenze_saldi_autorizzati(c,array['ae220000-0000-4000-a000-000000000072'::uuid]);raise exception 'EIC_SCADENZE_FINITE_HIDDEN_ALLOWED';exception when insufficient_privilege then null;end;
 begin perform *from private.scadenze_saldi_core_scoped(c,array['ae220000-0000-4000-a000-000000000030'::uuid]);raise exception 'EIC_SCADENZE_FINITE_RAW_ALLOWED';exception when insufficient_privilege then null;end;
 if exists(select 1 from public.scadenze_saldi_operativi where id='ae220000-0000-4000-a000-000000000072')then raise exception 'EIC_SCADENZE_FINITE_HIDDEN_WRAPPER';end if;
end $readonly_scad$;
reset role;
set local request.jwt.claims='{"role":"authenticated","sub":"ae220000-0000-4000-a000-000000000012"}';set local request.jwt.claim.sub='ae220000-0000-4000-a000-000000000012';set local role authenticated;
do $no_module$begin
 if public.puo_vedere_scadenze('ae220000-0000-4000-a000-000000000001')then raise exception 'EIC_SCADENZE_FINITE_NO_MODULE_PRECONDITION';end if;
 begin perform *from private.scadenze_saldi_autorizzati('ae220000-0000-4000-a000-000000000001',array['ae220000-0000-4000-a000-000000000030'::uuid]);raise exception 'EIC_SCADENZE_FINITE_MODULE_ALLOWED';exception when insufficient_privilege then null;end;
end $no_module$;
reset role;
set local request.jwt.claims='{"role":"authenticated","sub":"ae220000-0000-4000-a000-000000000014"}';set local request.jwt.claim.sub='ae220000-0000-4000-a000-000000000014';set local role authenticated;
do $blocked$begin
 if not public.utente_bloccato()then raise exception 'EIC_SCADENZE_FINITE_BLOCK_PRECONDITION';end if;
 begin perform *from private.scadenze_saldi_autorizzati('ae220000-0000-4000-a000-000000000001',array['ae220000-0000-4000-a000-000000000030'::uuid]);raise exception 'EIC_SCADENZE_FINITE_BLOCKED_ALLOWED';exception when insufficient_privilege then null;end;
end $blocked$;
reset role;
-- A forged JWT role cannot replace the actual SQL role.
set local request.jwt.claims='{"role":"service_role"}';set local request.jwt.claim.sub='';set local request.jwt.claim.role='service_role';set local role authenticated;
do $forged$begin
 begin perform *from private.scadenze_saldi_autorizzati('ae220000-0000-4000-a000-000000000001',array['ae220000-0000-4000-a000-000000000030'::uuid]);raise exception 'EIC_SCADENZE_FINITE_FORGED_SERVICE_ALLOWED';exception when insufficient_privilege then null;end;
 begin perform *from public.scadenze_saldi_per_id('ae220000-0000-4000-a000-000000000001',array['ae220000-0000-4000-a000-000000000030'::uuid]);raise exception 'EIC_SCADENZE_FINITE_DETAIL_FORGED_SERVICE_ALLOWED';exception when insufficient_privilege then null;end;
end $forged$;
reset role;
set local role service_role;
do $server$declare r record;f record;begin
 if auth.uid()is not null or current_setting('role')<>'service_role'then raise exception 'EIC_SCADENZE_FINITE_SERVICE_PRECONDITION';end if;
 select *into strict r from public.scadenze_saldi_operativi where company_id='ae220000-0000-4000-a000-000000000001'and id='ae220000-0000-4000-a000-000000000030';
 if r.amount-r.paid_amount<>500 then raise exception 'EIC_SCADENZE_FINITE_SERVICE_VALUE';end if;
 select *into strict r from public.scadenze_saldi_per_id('ae220000-0000-4000-a000-000000000001',array['ae220000-0000-4000-a000-000000000030'::uuid]);
 if r.amount-r.paid_amount<>500 then raise exception 'EIC_SCADENZE_FINITE_DETAIL_SERVICE_VALUE';end if;
 select *into strict f from public.scadenzario_fonti('ae220000-0000-4000-a000-000000000001')where invoice_id='ae220000-0000-4000-a000-000000000021';
 if f.amount-f.paid_amount<>500 or f.due_date is not null then raise exception 'EIC_SCADENZE_FINITE_SERVICE_SOURCE';end if;
end $server$;
reset role;
set local role anon;
do $anon$begin
 begin perform *from public.scadenze_saldi_operativi;raise exception 'EIC_SCADENZE_FINITE_ANON_ALLOWED';exception when insufficient_privilege then null;end;
 begin perform *from public.scadenze_saldi_per_id('ae220000-0000-4000-a000-000000000001',array['ae220000-0000-4000-a000-000000000030'::uuid]);raise exception 'EIC_SCADENZE_FINITE_DETAIL_ANON_ALLOWED';exception when insufficient_privilege then null;end;
end $anon$;
reset role;
rollback;
