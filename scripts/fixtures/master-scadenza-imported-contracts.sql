-- Disposable full-history replay only: invented fixtures, native origin commands, rollback.
begin;
set local statement_timeout='60s';
set local lock_timeout='5s';
set local session_replication_role=replica;
insert into public.companies(id,name,email,status,payment_method)values('ae180000-0000-4000-a000-000000000001','Schedule ledger laboratory','schedule-lab@example.test','active','comped');
insert into auth.users(id)values('ae180000-0000-4000-a000-000000000010');
insert into public.profiles(id,company_id,first_name,last_name,email)values('ae180000-0000-4000-a000-000000000010','ae180000-0000-4000-a000-000000000001','Synthetic','Schedule','schedule-lab@example.test');
insert into public.user_roles(user_id,role)values('ae180000-0000-4000-a000-000000000010','company_admin');
insert into private.commercial_access_serialization(company_id)values('ae180000-0000-4000-a000-000000000001');
insert into public.invoices(id,company_id,client_company_name,invoice_number,issue_date,document_type,status,subtotal,tax_amount,total,paid_amount,external_provider,created_by)values
('ae180000-0000-4000-a000-000000000020','ae180000-0000-4000-a000-000000000001','Synthetic XML','SCHED-XML','2026-01-01','invoice','issued',1000,0,1000,0,'xml_import','ae180000-0000-4000-a000-000000000010'),
('ae180000-0000-4000-a000-000000000021','ae180000-0000-4000-a000-000000000001','Synthetic FIC','SCHED-FIC','2026-01-01','invoice','issued',1000,0,1000,0,'fattureincloud','ae180000-0000-4000-a000-000000000010');
insert into public.scadenze(id,company_id,tipo,description,amount,due_date,invoice_id,status,paid_amount,is_auto_generated,auto_source,rata_numero,created_by)values
('ae180000-0000-4000-a000-000000000030','ae180000-0000-4000-a000-000000000001','incasso_cliente','XML first',500,'2026-01-01','ae180000-0000-4000-a000-000000000020','da_pagare',0,true,'invoice',1,'ae180000-0000-4000-a000-000000000010'),
('ae180000-0000-4000-a000-000000000031','ae180000-0000-4000-a000-000000000001','incasso_cliente','XML second',500,'2026-02-01','ae180000-0000-4000-a000-000000000020','da_pagare',0,true,'invoice',2,'ae180000-0000-4000-a000-000000000010'),
('ae180000-0000-4000-a000-000000000032','ae180000-0000-4000-a000-000000000001','incasso_cliente','FIC first',500,'2026-01-01','ae180000-0000-4000-a000-000000000021','da_pagare',0,true,'invoice',1,'ae180000-0000-4000-a000-000000000010'),
('ae180000-0000-4000-a000-000000000033','ae180000-0000-4000-a000-000000000001','incasso_cliente','FIC second',500,'2026-02-01','ae180000-0000-4000-a000-000000000021','da_pagare',0,true,'invoice',2,'ae180000-0000-4000-a000-000000000010');
-- Ordinary office users: manage-payments is the actual schema flag; there is
-- no can_manage_billing column. Actor12 isolates the weaker historical helper
-- contract (billing-only still passes puo_incassare_fatture).
insert into auth.users(id)values('ae180000-0000-4000-a000-000000000011'),('ae180000-0000-4000-a000-000000000012');
insert into public.profiles(id,company_id,first_name,last_name,email)values
('ae180000-0000-4000-a000-000000000011','ae180000-0000-4000-a000-000000000001','Synthetic','Office','schedule-office@example.test'),
('ae180000-0000-4000-a000-000000000012','ae180000-0000-4000-a000-000000000001','Synthetic','Collection','schedule-collection@example.test');
insert into public.user_roles(user_id,role)values('ae180000-0000-4000-a000-000000000011','company_staff'),('ae180000-0000-4000-a000-000000000012','company_staff');
insert into public.staff_permissions(user_id,company_id,permessi_dettagliati,can_view_billing,can_manage_payments,can_view_scadenzario,can_view_tesoreria,can_view_costs)
values('ae180000-0000-4000-a000-000000000011','ae180000-0000-4000-a000-000000000001',true,true,true,true,false,false),
('ae180000-0000-4000-a000-000000000012','ae180000-0000-4000-a000-000000000001',true,true,false,false,false,false);
insert into public.invoices(id,company_id,client_company_name,invoice_number,issue_date,document_type,status,subtotal,tax_amount,total,paid_amount,external_provider,created_by)
select ('ae180000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'ae180000-0000-4000-a000-000000000001','Synthetic staff client','SCHED-STAFF-'||n,'2026-01-01','invoice','issued',1000,0,1000,0,
case when n%2=0 then 'xml_import'else 'fattureincloud'end,'ae180000-0000-4000-a000-000000000010'::uuid from generate_series(22,25)n;
insert into public.scadenze(id,company_id,tipo,description,amount,due_date,invoice_id,status,paid_amount,is_auto_generated,auto_source,created_by)
select ('ae180000-0000-4000-a000-'||lpad((n+20)::text,12,'0'))::uuid,'ae180000-0000-4000-a000-000000000001','incasso_cliente','Staff invoice schedule',1000,'2026-01-01',
('ae180000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'da_pagare',0,true,'invoice','ae180000-0000-4000-a000-000000000010'::uuid from generate_series(22,25)n;
set local session_replication_role=origin;
set local request.jwt.claims='{"role":"authenticated","sub":"ae180000-0000-4000-a000-000000000010"}';
set local request.jwt.claim.sub='ae180000-0000-4000-a000-000000000010';
set local request.jwt.claim.role='authenticated';
set local request.method='POST';
set local request.path='/rpc/mark_scadenza_paid_con_richiesta';
set local role authenticated;
do $test$
declare c uuid:='ae180000-0000-4000-a000-000000000001';i uuid;s uuid;s2 uuid;k uuid;n integer;r jsonb;r2 jsonb;
begin
 if current_setting('session_replication_role')<>'origin'or current_user<>'authenticated'then raise exception 'EIC_SCADENZA_INVALID_TEST_CONTEXT';end if;
 for n in 20..21 loop
 i:=('ae180000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid;
 s:=('ae180000-0000-4000-a000-'||lpad((30+(n-20)*2)::text,12,'0'))::uuid;
 s2:=('ae180000-0000-4000-a000-'||lpad((31+(n-20)*2)::text,12,'0'))::uuid;
 k:=('ae180000-0000-4000-a000-'||lpad((70+n)::text,12,'0'))::uuid;
 perform public.registra_incasso_importato_idempotente(c,i,gen_random_uuid(),300,'2026-01-03','cash');
 begin
 perform public.mark_scadenza_paid_con_richiesta(s2,100,'contanti','2026-01-03',null,'cassa',k);
 raise exception 'EIC_SCADENZA_FIFO_BYPASSED';
 exception when sqlstate 'PT409'then null;end;
 r:=public.mark_scadenza_paid_con_richiesta(s,200,'contanti','2026-01-03','Lab payment','cassa',k)::jsonb;
 r2:=public.mark_scadenza_paid_con_richiesta(s,200,'contanti','2026-01-03','Lab payment','cassa',k)::jsonb;
 if jsonb_array_length(public.scadenza_incassi_registrati(s))<>1 then raise exception 'EIC_SCADENZA_FINITE_DTO';end if;
 if r->>'success'<>'true'or r2->>'gia_registrato'<>'true'or r->>'pagamento_id'<>r2->>'pagamento_id'then raise exception 'EIC_SCADENZA_REPLAY_FAILED';end if;
 if(select sum(amount)from public.invoice_payments where company_id=c and invoice_id=i)<>500
 or(select count(*)from public.prima_nota_entries where company_id=c and invoice_id=i and direction='entrata')<>2
 or(select sum(amount)from public.prima_nota_entries where company_id=c and invoice_id=i and direction='entrata')<>500
 or(select sum(paid_amount)from public.scadenze_incassi_canonici where company_id=c and invoice_id=i)<>500 then raise exception 'EIC_SCADENZA_LEDGER_OR_PROJECTION_DUPLICATED';end if;
 begin
 execute format('select private.commercial_raw_rpc_%s($1,$2,$3,$4,$5,$6,$7)','public.mark_scadenza_paid_con_richiesta(uuid,numeric,text,date,text,text,uuid)'::regprocedure::oid)using s2,500::numeric,'contanti'::text,date '2026-01-03',null::text,'cassa'::text,gen_random_uuid();
 raise exception 'EIC_SCADENZA_LEGACY_IMPORT_BYPASSED';
 exception when insufficient_privilege then null;end;
 begin
 perform public.registra_incasso_importato_idempotente(c,i,gen_random_uuid(),700,'2026-01-03','cash');
 raise exception 'EIC_SCADENZA_CROSS_SOURCE_OVERPAY_ALLOWED';
 exception when check_violation then null;end;
 begin
 perform public.mark_scadenza_paid_con_richiesta(s2,200,'contanti','2026-01-03','Lab payment','cassa',k);
 raise exception 'EIC_SCADENZA_REQUEST_REBOUND';
 exception when sqlstate 'PT409'then null;end;
 perform public.annulla_incasso_scadenza(s);
 if(select sum(amount)from public.invoice_payments where company_id=c and invoice_id=i)<>300
 or(select sum(amount)from public.prima_nota_entries where company_id=c and invoice_id=i and direction='entrata')<>300
 or(select sum(paid_amount)from public.scadenze_incassi_canonici where company_id=c and invoice_id=i)<>300 then raise exception 'EIC_SCADENZA_CANCEL_NOT_ALIGNED';end if;
 begin
 perform public.mark_scadenza_paid_con_richiesta(s,200,'contanti','2026-01-03','Lab payment','cassa',k);
 raise exception 'EIC_SCADENZA_TOMBSTONE_REPLAYED';
 exception when sqlstate 'PT409'then null;end;
 end loop;
end $test$;
reset role;
-- No permissions are patched at runtime. Both actors must use the real RLS,
-- dispatcher and accounting triggers; an actual denial is a contract failure.
do $staff_context$begin
 perform set_config('request.jwt.claim.sub','ae180000-0000-4000-a000-000000000011',true);
 perform set_config('request.jwt.claims','{"role":"authenticated","sub":"ae180000-0000-4000-a000-000000000011"}',true);
end $staff_context$;
set local role authenticated;
do $staff_manage$
declare c uuid:='ae180000-0000-4000-a000-000000000001';i uuid;s uuid;n integer;r jsonb;p uuid;
begin
 if auth.uid()<>'ae180000-0000-4000-a000-000000000011'::uuid or not public.has_role(auth.uid(),'company_staff')or public.has_role(auth.uid(),'company_admin')or not public.has_permission(auth.uid(),'can_manage_payments')or not public.puo_incassare_fatture(c)then raise exception 'EIC_SCADENZA_STAFF_MANAGE_PRECONDITION';end if;
 for n in 22..23 loop
 i:=('ae180000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid;s:=('ae180000-0000-4000-a000-'||lpad((n+20)::text,12,'0'))::uuid;
 if not exists(select 1 from public.invoices where id=i)or not exists(select 1 from public.scadenze where id=s)then raise exception 'EIC_SCADENZA_STAFF_MANAGE_SOURCE_DENIED';end if;
 r:=public.registra_incasso_importato_idempotente(c,i,gen_random_uuid(),300,'2026-01-03','cash');p:=(r->>'pagamento_id')::uuid;
 perform public.mark_scadenza_paid_con_richiesta(s,200,'contanti','2026-01-03',null,'cassa',gen_random_uuid());
 if jsonb_array_length(public.scadenza_incassi_registrati(s))<>1 then raise exception 'EIC_SCADENZA_STAFF_SINGLE_CANONICAL_PAYMENT';end if;
 if(select sum(amount)from public.invoice_payments where invoice_id=i and company_id=c)<>500 or(select sum(paid_amount)from public.scadenze_incassi_canonici where invoice_id=i and company_id=c)<>500 then raise exception 'EIC_SCADENZA_STAFF_MANAGE_SALDO';end if;
 perform public.annulla_pagamento_importata(p);
 perform public.annulla_incasso_scadenza(s);
 if exists(select 1 from public.invoice_payments where invoice_id=i and company_id=c)or exists(select 1 from public.prima_nota_entries where invoice_id=i and company_id=c and direction='entrata')or(select sum(paid_amount)from public.scadenze_incassi_canonici where invoice_id=i and company_id=c)<>0 then raise exception 'EIC_SCADENZA_STAFF_MANAGE_CANCEL';end if;
 end loop;
end $staff_manage$;
reset role;
set local request.jwt.claim.sub='ae180000-0000-4000-a000-000000000012';
set local request.jwt.claims='{"role":"authenticated","sub":"ae180000-0000-4000-a000-000000000012"}';
set local role authenticated;
do $staff_collection$
declare c uuid:='ae180000-0000-4000-a000-000000000001';i uuid;s uuid;n integer;r jsonb;p uuid;
begin
 if auth.uid()<>'ae180000-0000-4000-a000-000000000012'::uuid or not public.has_role(auth.uid(),'company_staff')or public.has_role(auth.uid(),'company_admin')or public.has_permission(auth.uid(),'can_manage_payments')or not public.has_permission(auth.uid(),'can_view_billing')or not public.puo_incassare_fatture(c)or not public.puo_gestire_scadenze(c)then raise exception 'EIC_SCADENZA_STAFF_COLLECTION_PRECONDITION';end if;
 for n in 24..25 loop
 i:=('ae180000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid;s:=('ae180000-0000-4000-a000-'||lpad((n+20)::text,12,'0'))::uuid;
 if not exists(select 1 from public.invoices where id=i)or not exists(select 1 from public.scadenze where id=s)then raise exception 'EIC_SCADENZA_STAFF_COLLECTION_SOURCE_DENIED';end if;
 -- A billing-only actor passes the actual collection helper. A42501 here must
 -- remain visible: no permissive policy, mock or admin role hides the mismatch.
 r:=public.registra_incasso_importato_idempotente(c,i,gen_random_uuid(),300,'2026-01-03','cash');p:=(r->>'pagamento_id')::uuid;
 perform public.mark_scadenza_paid_con_richiesta(s,200,'contanti','2026-01-03',null,'cassa',gen_random_uuid());
 if jsonb_array_length(public.scadenza_incassi_registrati(s))<>1 then raise exception 'EIC_SCADENZA_STAFF_SINGLE_CANONICAL_PAYMENT';end if;
 if(select sum(amount)from public.invoice_payments where invoice_id=i and company_id=c)<>500 or(select sum(paid_amount)from public.scadenze_incassi_canonici where invoice_id=i and company_id=c)<>500 then raise exception 'EIC_SCADENZA_STAFF_COLLECTION_SALDO';end if;
 perform public.annulla_pagamento_importata(p);perform public.annulla_incasso_scadenza(s);
 if exists(select 1 from public.invoice_payments where invoice_id=i and company_id=c)or exists(select 1 from public.prima_nota_entries where invoice_id=i and company_id=c and direction='entrata')or(select sum(paid_amount)from public.scadenze_incassi_canonici where invoice_id=i and company_id=c)<>0 then raise exception 'EIC_SCADENZA_STAFF_COLLECTION_CANCEL';end if;
 end loop;
end $staff_collection$;
reset role;
-- Owner audit avoids treating an RLS-hidden orphan as a successful cleanup.
do $owner_audit$begin
 if exists(select 1 from public.invoice_payments where company_id='ae180000-0000-4000-a000-000000000001'and invoice_id in('ae180000-0000-4000-a000-000000000022','ae180000-0000-4000-a000-000000000023','ae180000-0000-4000-a000-000000000024','ae180000-0000-4000-a000-000000000025'))
 or exists(select 1 from public.prima_nota_entries where company_id='ae180000-0000-4000-a000-000000000001'and invoice_id in('ae180000-0000-4000-a000-000000000022','ae180000-0000-4000-a000-000000000023','ae180000-0000-4000-a000-000000000024','ae180000-0000-4000-a000-000000000025')and direction='entrata')then raise exception 'EIC_SCADENZA_STAFF_OWNER_ORPHAN_AUDIT';end if;
end $owner_audit$;
rollback;
