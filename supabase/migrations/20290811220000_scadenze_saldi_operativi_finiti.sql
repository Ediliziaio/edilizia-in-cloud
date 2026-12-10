begin;
set local lock_timeout='3s';
set local statement_timeout='60s';
set local search_path=pg_catalog,public;
-- A read-only financial DTO, selected by native SCAD visibility. No invoice
-- header/table grant, no mutation and no dependence on the public wrapper.
do $owner_guard$declare o oid;begin
 select proowner into o from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;
 if not exists(select 1 from pg_roles where oid=o and(rolsuper or rolbypassrls))or exists(select 1 from pg_roles c where rolname in('anon','authenticated','service_role')and(c.oid=o or pg_has_role(c.oid,o,'MEMBER')))then raise exception 'EIC_SCADENZE_FINITE_GUARD owner';end if;
end $owner_guard$;
-- The September hardening file recreated an obsolete ALL policy after its
-- May removal. Empty-history replay retains it; the live catalog does not.
-- Remove only that exact historical policy, never an unknown permissive rule.
-- No customer rows are modified. The remaining billing SELECT is unchanged.
do $obsolete_policy$
declare p record;roles text[];
begin
 if exists(select 1 from pg_policy where polrelid='public.invoices'::regclass and polname='company_invoices')then
 lock table public.invoices in access exclusive mode;
 select *into p from pg_policy where polrelid='public.invoices'::regclass and polname='company_invoices';
 select array_agg(r.rolname order by r.rolname collate "C")into roles from unnest(p.polroles)x(id)left join pg_roles r on r.oid=x.id;
 if p.polcmd<>'*'or p.polpermissive is not true or roles is distinct from array['authenticated']::text[]
 or pg_get_expr(p.polqual,p.polrelid)is distinct from '(company_id = get_user_company_id(( SELECT auth.uid() AS uid)))'
 or pg_get_expr(p.polwithcheck,p.polrelid)is distinct from '(company_id = get_user_company_id(( SELECT auth.uid() AS uid)))'
 then raise exception 'EIC_SCADENZE_FINITE_POLICY obsolete';end if;
 drop policy company_invoices on public.invoices;
 end if;
end $obsolete_policy$;

do $dependencies$
declare o oid;r record;v record;a text[];e text[];restricted_e text[];tech oid;platform boolean;fields text[];
begin
 select proowner into o from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;
 select oid into tech from pg_roles t where rolname='postgres'and(rolsuper or rolbypassrls)and not exists(select 1 from pg_roles c where c.rolname in('anon','authenticated','service_role')and pg_has_role(c.oid,t.oid,'MEMBER'));
 select exists(select 1 from pg_roles own join pg_default_acl d on d.defaclrole=own.oid and d.defaclobjtype='r'and d.defaclnamespace='public'::regnamespace cross join lateral aclexplode(d.defaclacl)x where own.oid=o and own.rolname='supabase_admin'and own.rolsuper and own.rolbypassrls and x.grantee=tech and x.grantor=o group by d.oid having array_agg(x.privilege_type order by x.privilege_type collate "C")=array['DELETE','INSERT','MAINTAIN','REFERENCES','SELECT','TRIGGER','TRUNCATE','UPDATE']::text[]and bool_and(not x.is_grantable and x.grantor=o))into platform;
 for r in select *from(values('public.scadenze_incassi_canonici','ab52e7d1096d186e15fca1ca8514a7ed',false),('public.documenti_fiscali_elenco_con_importate','93b82477c90c57a59a343a1daf9537c4',true),('public.scadenze_saldi_operativi','4bcb0f523c538d347cdc46f1c06a2a2b',false))d(sig,hash,all_client_privileges)loop
 select c.*,md5(pg_get_viewdef(c.oid,true))hash into v from pg_class c where c.oid=to_regclass(r.sig);
 if not found and r.sig='public.scadenze_saldi_operativi'then continue;end if;
 if v.oid is null or v.hash<>r.hash or v.relowner<>o or v.reloptions is distinct from array['security_invoker=true']::text[]then raise exception 'EIC_SCADENZE_FINITE_GUARD view';end if;
 select array_agg(role||':'||priv||':false'order by(role||':'||priv||':false')collate "C")into e from(
 select '@owner'::text role,priv from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'])priv
 union all select 'authenticated',priv from unnest(case when r.all_client_privileges then array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']else array['SELECT']end)priv
 union all select 'service_role',priv from unnest(case when r.all_client_privileges then array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']else array['SELECT']end)priv)x;
 if platform and r.sig<>'public.scadenze_saldi_operativi'and exists(select 1 from aclexplode(coalesce(v.relacl,acldefault('r',o)))x where x.grantee=tech)then
 select array_agg(z order by z collate "C")into e from(select unnest(e)z union all select 'postgres:'||priv||':false'from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'])priv)x;end if;
 select array_agg(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text order by(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text)collate "C")into a from aclexplode(coalesce(v.relacl,acldefault('r',o)))x left join pg_roles g on g.oid=x.grantee;
 -- Only the imported-invoice view has the two exact historical ACL states.
 -- Both retain identical SELECT; this accepts no new client or grant option.
 select array_agg(z order by z collate "C")into restricted_e from unnest(e)z
 where not r.all_client_privileges or z not in('authenticated:INSERT:false','authenticated:UPDATE:false','authenticated:DELETE:false','service_role:INSERT:false','service_role:UPDATE:false','service_role:DELETE:false');
 if(a is distinct from e and a is distinct from restricted_e)or exists(select 1 from aclexplode(coalesce(v.relacl,acldefault('r',o)))x where x.grantor<>o)then raise exception 'EIC_SCADENZE_FINITE_GUARD acl';end if;
 end loop;
end $dependencies$;

do $new$declare d text:=$ddl$create or replace function private.scadenze_saldi_policy_contract() returns void language plpgsql stable security definer set search_path=pg_catalog,public as $body$
declare e record;p record;t record;roles text[];v record;
begin
 if(select count(*)from pg_policy where polrelid in('public.scadenze'::regclass,'public.invoices'::regclass)and polcmd in('r','*'))<>8 then raise exception 'EIC_SCADENZE_FINITE_POLICY count';end if;
 for e in select *from(values
('invoices','blocco_utente_bloccato','*',false,'{authenticated}'::text[],'(NOT ( SELECT utente_bloccato() AS utente_bloccato))'),
('invoices','commercial_ancestor_select','r',false,'{authenticated}'::text[],'commercial_ancestor_access(company_id, to_jsonb(invoices.*))'),
('invoices','invoices_accountant_select','r',true,'{authenticated}'::text[],'user_can_read_accountant_company(company_id)'),
('invoices','invoices_lettura_authenticated','r',true,'{authenticated}'::text[],'((client_id = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM orders_visibili o
  WHERE ((o.id = invoices.order_id) AND (o.customer_id = ( SELECT auth.uid() AS uid))))) OR ((company_id = ( SELECT get_my_company_id() AS get_my_company_id)) AND (( SELECT e_amministratore_di(get_my_company_id()) AS e_amministratore_di) OR ( SELECT has_role(( SELECT auth.uid() AS uid), ''super_admin''::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), ''accountant''::app_role) AS has_role) OR ( SELECT has_permission(( SELECT auth.uid() AS uid), ''can_view_billing''::text) AS has_permission))))'),
('scadenze','blocco_utente_bloccato','*',false,'{authenticated}'::text[],'(NOT ( SELECT utente_bloccato() AS utente_bloccato))'),
('scadenze','commercial_ancestor_select','r',false,'{authenticated}'::text[],'commercial_ancestor_access(company_id, to_jsonb(scadenze.*))'),
('scadenze','scadenze_lettura','r',true,'{authenticated}'::text[],'(user_can_read_accountant_company(company_id) OR ((company_id = ( SELECT get_my_company_id() AS get_my_company_id)) AND (NOT ( SELECT utente_e_cliente_esterno() AS utente_e_cliente_esterno)) AND (company_id IN ( SELECT unnest(aziende_con_uno_dei_permessi(ARRAY[''can_view_billing''::text, ''can_view_scadenzario''::text, ''can_view_tesoreria''::text, ''can_view_prima_nota''::text, ''can_view_forecast''::text, ''can_view_cruscotto''::text, ''can_view_controllo_gestione''::text, ''can_manage_payments''::text, ''can_view_costs''::text, ''can_view_financial_reports''::text, ''can_view_tickets''::text, ''can_manage_suppliers''::text, ''can_edit_settings_suppliers''::text])) AS unnest))))'),
('scadenze','scadenze_super_admin','*',true,'{authenticated}'::text[],'( SELECT has_role(( SELECT auth.uid() AS uid), ''super_admin''::app_role) AS has_role)'))v(relation,policy,command,perm_flag,role_names,qual)loop
 select *into t from pg_class where oid=to_regclass('public.'||e.relation);
 if t.relrowsecurity is not true or t.relforcerowsecurity is not false then raise exception 'EIC_SCADENZE_FINITE_POLICY rls';end if;
 select *into p from pg_policy where polrelid=t.oid and polname=e.policy;
 if not found then raise exception 'EIC_SCADENZE_FINITE_POLICY missing';end if;
 select array_agg(coalesce(r.rolname,'PUBLIC')order by coalesce(r.rolname,'PUBLIC')collate "C")into roles from unnest(p.polroles)x(id)left join pg_roles r on r.oid=x.id;
 if p.polcmd::text is distinct from e.command or p.polpermissive is distinct from e.perm_flag or roles is distinct from e.role_names or pg_get_expr(p.polqual,p.polrelid)is distinct from e.qual then raise exception 'EIC_SCADENZE_FINITE_POLICY definition';end if;
 end loop;
 for e in select *from(values('public.scadenze_incassi_canonici','ab52e7d1096d186e15fca1ca8514a7ed',36),('public.documenti_fiscali_elenco_con_importate','93b82477c90c57a59a343a1daf9537c4',34))d(sig,hash,col_count)loop
 select c.reloptions,md5(pg_get_viewdef(c.oid,true))hash into v from pg_class c where c.oid=to_regclass(e.sig);
 if not found or v.hash is distinct from e.hash or v.reloptions is distinct from array['security_invoker=true']::text[]then raise exception 'EIC_SCADENZE_FINITE_POLICY source';end if;
 end loop;
 if(select count(*)from pg_attribute where attrelid='public.scadenze_incassi_canonici'::regclass and attnum>0 and not attisdropped)<>36
 or not exists(select 1 from pg_attribute where attrelid='public.scadenze_incassi_canonici'::regclass and attnum=35 and attname='piano_nc_da_verificare'and atttypid='boolean'::regtype)
 or not exists(select 1 from pg_attribute where attrelid='public.scadenze_incassi_canonici'::regclass and attnum=36 and attname='credit_note_applied'and atttypid='boolean'::regtype)then raise exception 'EIC_SCADENZE_FINITE_POLICY flags';end if;
end
$body$;$ddl$;o oid;p record;a record;actual text[];expected text[];qual text;begin
 -- Bind to one exact historical pre-InitPlan expression, without changing
 -- the policy or accepting arbitrary equivalents. Source:20280906110000,
 -- whose >=100-row gate intentionally skips the empty replay table.
 if md5(split_part(d,'$body$',2))<>'0ab8719f2d63a47efd094984ac34ea83'then raise exception 'EIC_SCADENZE_FINITE_GUARD helper';end if;
 select pg_get_expr(polqual,polrelid)into qual from pg_policy where polrelid='public.scadenze'::regclass and polname='scadenze_super_admin';
 if qual='has_role(( SELECT auth.uid() AS uid), ''super_admin''::app_role)'then
 d:=replace(d,quote_literal('( SELECT has_role(( SELECT auth.uid() AS uid), ''super_admin''::app_role) AS has_role)'),quote_literal(qual));
 end if;
 select proowner into o from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;
 select *into p from pg_proc where oid=to_regprocedure('private.scadenze_saldi_policy_contract()');if found then
 expected:=array['@owner:EXECUTE:false'];
 select array_agg(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text order by(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text)collate "C")into actual from aclexplode(coalesce(p.proacl,acldefault('f',o)))x left join pg_roles g on g.oid=x.grantee;
 if md5(p.prosrc)<>md5(split_part(d,'$body$',2))or not p.prosecdef or p.proowner<>o or p.provolatile<>'s'or(select lanname from pg_language where oid=p.prolang)<>'plpgsql'or p.proconfig is distinct from array['search_path=pg_catalog, public']::text[]or actual is distinct from expected or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',o)))x where x.grantor<>o)then raise exception 'EIC_SCADENZE_FINITE_GUARD helper';end if;end if;
 execute d;execute format('alter function private.scadenze_saldi_policy_contract() owner to %I',pg_get_userbyid(o));
 for a in select distinct grantee from aclexplode(coalesce((select proacl from pg_proc where oid='private.scadenze_saldi_policy_contract()'::regprocedure),acldefault('f',o)))where grantee<>o loop if a.grantee=0 then execute 'revoke all on function private.scadenze_saldi_policy_contract()from public';else execute format('revoke all on function private.scadenze_saldi_policy_contract()from %I',pg_get_userbyid(a.grantee));end if;end loop;
end $new$;
do $new$declare d text:=$ddl$create or replace function private.scadenza_saldo_native_read(r public.scadenze) returns boolean language sql stable security definer set search_path=pg_catalog,public as $body$
 select coalesce(public.utente_bloccato()is false
 and public.commercial_ancestor_access(r.company_id,to_jsonb(r))
 and(public.has_role(auth.uid(),'super_admin'::public.app_role)
 or public.user_can_read_accountant_company(r.company_id)
 or(r.company_id=public.get_my_company_id()and not public.utente_e_cliente_esterno()
 and r.company_id=any(public.aziende_con_uno_dei_permessi(array['can_view_billing','can_view_scadenzario','can_view_tesoreria','can_view_prima_nota','can_view_forecast','can_view_cruscotto','can_view_controllo_gestione','can_manage_payments','can_view_costs','can_view_financial_reports','can_view_tickets','can_manage_suppliers','can_edit_settings_suppliers'])))),false)
$body$;$ddl$;o oid;p record;a record;actual text[];expected text[];begin
 select proowner into o from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;
 select *into p from pg_proc where oid=to_regprocedure('private.scadenza_saldo_native_read(public.scadenze)');if found then
 expected:=array['@owner:EXECUTE:false'];
 select array_agg(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text order by(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text)collate "C")into actual from aclexplode(coalesce(p.proacl,acldefault('f',o)))x left join pg_roles g on g.oid=x.grantee;
 if md5(p.prosrc)<>'f2825c07d805cb03cb696ab83e65fb41'or not p.prosecdef or p.proowner<>o or p.provolatile<>'s'or(select lanname from pg_language where oid=p.prolang)<>'sql'or p.proconfig is distinct from array['search_path=pg_catalog, public']::text[]or actual is distinct from expected or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',o)))x where x.grantor<>o)then raise exception 'EIC_SCADENZE_FINITE_GUARD helper';end if;end if;
 execute d;execute format('alter function private.scadenza_saldo_native_read(public.scadenze) owner to %I',pg_get_userbyid(o));
 for a in select distinct grantee from aclexplode(coalesce((select proacl from pg_proc where oid='private.scadenza_saldo_native_read(public.scadenze)'::regprocedure),acldefault('f',o)))where grantee<>o loop if a.grantee=0 then execute 'revoke all on function private.scadenza_saldo_native_read(public.scadenze)from public';else execute format('revoke all on function private.scadenza_saldo_native_read(public.scadenze)from %I',pg_get_userbyid(a.grantee));end if;end loop;
end $new$;
do $scoped$
declare query text;definition text;o oid;p record;a record;
begin
 select proowner into o from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;
 query:=pg_get_viewdef('public.scadenze_incassi_canonici'::regclass,true);
 if md5(query)<>'ab52e7d1096d186e15fca1ca8514a7ed'then raise exception 'EIC_SCADENZE_FINITE_GUARD scoped_source';end if;
 query:=regexp_replace(query,'\m(FROM|JOIN)\s+(public\.)?scadenze\M','\1 eic_scoped_scadenze','gi');
 query:=regexp_replace(query,'\m(FROM|JOIN)\s+(public\.)?documenti_fiscali_elenco_con_importate\M','\1 eic_scoped_documenti','gi');
 if query~*'\m(FROM|JOIN)\s+(public\.)?(scadenze|documenti_fiscali_elenco_con_importate)\M'or position('scadenze_saldi_operativi'in query)>0 then raise exception 'EIC_SCADENZE_FINITE_GUARD scoped_references';end if;
 query:=regexp_replace(query,'^\s*WITH\s+',$prefix$WITH eic_wanted_invoices AS MATERIALIZED(
 select distinct invoice_id from public.scadenze where company_id=$1 and id=any($2)and invoice_id is not null),
 eic_scoped_scadenze AS MATERIALIZED(
 select s.*from eic_wanted_invoices wanted cross join lateral(select raw.*from public.scadenze raw where raw.company_id=$1 and raw.invoice_id=wanted.invoice_id offset 0)s
 union all select raw.*from public.scadenze raw where raw.company_id=$1 and raw.id=any($2)and raw.invoice_id is null),
 eic_scoped_documenti AS MATERIALIZED(
 select d.*from public.documenti_fiscali_elenco_con_importate d where d.company_id=$1 and d.id in(select invoice_id from eic_wanted_invoices)), $prefix$,'i');
 select *into p from pg_proc where oid=to_regprocedure('private.scadenze_saldi_core_scoped(uuid,uuid[])');
 if found and(p.prosrc is distinct from query or p.prosecdef is not true or p.proowner<>o or p.provolatile<>'s'or p.proconfig is distinct from array['search_path=pg_catalog, public']::text[]or(select count(*)from aclexplode(coalesce(p.proacl,acldefault('f',o))))<>1 or not exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',o)))x where x.grantee=o and x.grantor=o and x.privilege_type='EXECUTE'and not x.is_grantable))then raise exception 'EIC_SCADENZE_FINITE_GUARD scoped_body';end if;
 definition:='create or replace function private.scadenze_saldi_core_scoped(p_company uuid,p_ids uuid[])returns setof public.scadenze_incassi_canonici language sql stable security definer set search_path=pg_catalog,public as '||quote_literal(query);
 execute definition;execute format('alter function private.scadenze_saldi_core_scoped(uuid,uuid[])owner to %I',pg_get_userbyid(o));
 for a in select distinct grantee from aclexplode(coalesce((select proacl from pg_proc where oid='private.scadenze_saldi_core_scoped(uuid,uuid[])'::regprocedure),acldefault('f',o)))where grantee<>o loop if a.grantee=0 then execute 'revoke all on function private.scadenze_saldi_core_scoped(uuid,uuid[])from public';else execute format('revoke all on function private.scadenze_saldi_core_scoped(uuid,uuid[])from %I',pg_get_userbyid(a.grantee));end if;end loop;
end $scoped$;
do $new$declare d text:=$ddl$create or replace function private.scadenze_saldi_autorizzati(p_company uuid,p_ids uuid[]) returns table(id uuid,amount numeric,paid_amount numeric,status text,paid_date date,piano_nc_da_verificare boolean,credit_note_applied boolean,fattura_netto_canonico numeric,fattura_incassato_canonico numeric)language plpgsql stable security definer set search_path=pg_catalog,public as $body$
declare returned integer;trusted_service boolean:=coalesce(current_setting('role',true),'')='service_role';
begin
 if p_company is null or(not trusted_service and(auth.uid()is null or coalesce(current_setting('role',true),'')<>'authenticated'
 or public.utente_bloccato()is not false)) then raise exception 'Accesso negato'using errcode='42501';end if;
 perform private.scadenze_saldi_policy_contract();
 if p_ids is null or cardinality(p_ids)>200 or array_position(p_ids,null)is not null
 or cardinality(p_ids)<>(select count(distinct x)from unnest(p_ids)x)then raise exception 'Elenco scadenze non valido'using errcode='22023';end if;
 if cardinality(p_ids)=0 then return;end if;
 if exists(select 1 from unnest(p_ids)wanted(id)where not exists(select 1 from public.scadenze s where s.id=wanted.id and s.company_id=p_company and(trusted_service or private.scadenza_saldo_native_read(s))))then raise exception 'Scadenza non disponibile'using errcode='42501';end if;
 -- A scadenza is the capability; invoice headers remain inaccessible. Its
 -- ancestor privacy is nevertheless enforced independently on the parent.
 if exists(select 1 from public.scadenze s join public.invoices i on i.id=s.invoice_id
 where s.id=any(p_ids)and s.company_id=p_company and(i.company_id<>s.company_id
 or(not trusted_service and public.commercial_ancestor_access(i.company_id,to_jsonb(i))is not true)))then raise exception 'Fonte della scadenza non disponibile'using errcode='42501';end if;
 if exists(select 1 from public.scadenze s join public.invoices i on i.id=s.invoice_id and i.company_id=s.company_id
 where s.id=any(p_ids)and s.company_id=p_company and i.external_provider is not null and exists(select 1 from public.documenti_fiscali n where n.id=i.id and n.company_id=i.company_id and n.deleted_at is null))then raise exception 'Identità del documento da verificare'using errcode='42501';end if;
 return query
 select v.id,v.amount::numeric,v.paid_amount::numeric,v.status,v.paid_date,v.piano_nc_da_verificare,v.credit_note_applied,
 i.totale_da_pagare::numeric,i.importo_pagato::numeric
 from private.scadenze_saldi_core_scoped(p_company,p_ids) v
 left join public.documenti_fiscali_elenco_con_importate i on i.id=v.invoice_id and i.company_id=v.company_id and i.origine='importata'and i.deleted_at is null
 where v.company_id=p_company and v.id=any(p_ids)
 and v.piano_nc_da_verificare is not null and v.credit_note_applied is not null;
 get diagnostics returned=row_count;
 if returned<>cardinality(p_ids)then raise exception 'Saldo delle scadenze non verificabile'using errcode='55000';end if;
end
$body$;$ddl$;o oid;p record;a record;actual text[];expected text[];begin
 select proowner into o from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;
 select *into p from pg_proc where oid=to_regprocedure('private.scadenze_saldi_autorizzati(uuid,uuid[])');if found then
 expected:=array['@owner:EXECUTE:false']||array['authenticated:EXECUTE:false','service_role:EXECUTE:false'];
 select array_agg(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text order by(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text)collate "C")into actual from aclexplode(coalesce(p.proacl,acldefault('f',o)))x left join pg_roles g on g.oid=x.grantee;
 if md5(p.prosrc)<>'fc4c7bead6514229e18f8c2639785d5b'or not p.prosecdef or p.proowner<>o or p.provolatile<>'s'or(select lanname from pg_language where oid=p.prolang)<>'plpgsql'or p.proconfig is distinct from array['search_path=pg_catalog, public']::text[]or actual is distinct from expected or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',o)))x where x.grantor<>o)then raise exception 'EIC_SCADENZE_FINITE_GUARD helper';end if;end if;
 execute d;execute format('alter function private.scadenze_saldi_autorizzati(uuid,uuid[]) owner to %I',pg_get_userbyid(o));
 for a in select distinct grantee from aclexplode(coalesce((select proacl from pg_proc where oid='private.scadenze_saldi_autorizzati(uuid,uuid[])'::regprocedure),acldefault('f',o)))where grantee<>o loop if a.grantee=0 then execute 'revoke all on function private.scadenze_saldi_autorizzati(uuid,uuid[])from public';else execute format('revoke all on function private.scadenze_saldi_autorizzati(uuid,uuid[])from %I',pg_get_userbyid(a.grantee));end if;end loop;
 execute 'grant execute on function private.scadenze_saldi_autorizzati(uuid,uuid[])to authenticated,service_role';
end $new$;
select private.scadenze_saldi_policy_contract();
create or replace view public.scadenze_saldi_operativi with(security_invoker=true)as
select 
s.id as id,
c.company_id as company_id,
s.tipo as tipo,
s.direction as direction,
s.description as description,
d.amount::numeric(12,2) as amount,
s.due_date as due_date,
d.status as status,
d.paid_amount::numeric(12,2) as paid_amount,
d.paid_date as paid_date,
s.payment_method as payment_method,
s.invoice_id as invoice_id,
s.order_id as order_id,
s.supplier_id as supplier_id,
s.cost_id as cost_id,
s.contact_id as contact_id,
s.notes as notes,
s.is_recurring as is_recurring,
s.recurrence_rule as recurrence_rule,
s.created_by as created_by,
s.created_at as created_at,
s.updated_at as updated_at,
s.order_item_id as order_item_id,
s.prima_nota_entry_id as prima_nota_entry_id,
s.alert_days_before as alert_days_before,
s.alert_sent_at as alert_sent_at,
s.is_auto_generated as is_auto_generated,
s.auto_source as auto_source,
s.email_id as email_id,
s.email_documento_estratto_id as email_documento_estratto_id,
s.is_previsionale as is_previsionale,
s.ticket_id as ticket_id,
s.rata_numero as rata_numero,
s.fattura_ricevuta_id as fattura_ricevuta_id,
d.piano_nc_da_verificare,
d.credit_note_applied,
d.fattura_netto_canonico,
d.fattura_incassato_canonico
from(select distinct company_id from public.scadenze)c
cross join lateral(
 with visible as materialized(select raw.*,row_number()over(order by raw.id)rn from public.scadenze raw where raw.company_id=c.company_id),
 chunks as materialized(select ((rn-1)/200)::bigint gruppo,array_agg(id order by id)ids from visible group by((rn-1)/200)::bigint),
 economic as materialized(select dto.*from chunks chunk cross join lateral private.scadenze_saldi_autorizzati(c.company_id,chunk.ids)dto)
 select raw.*,dto.amount net_amount,dto.paid_amount net_paid_amount,dto.status net_status,dto.paid_date net_paid_date,dto.piano_nc_da_verificare,dto.credit_note_applied,dto.fattura_netto_canonico,dto.fattura_incassato_canonico
 from visible raw join economic dto on dto.id=raw.id
)s
cross join lateral(select s.net_amount amount,s.net_paid_amount paid_amount,s.net_status status,s.net_paid_date paid_date,s.piano_nc_da_verificare,s.credit_note_applied,s.fattura_netto_canonico,s.fattura_incassato_canonico)d;
do $owner$declare o oid;a record;begin
 select proowner into o from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;execute format('alter view public.scadenze_saldi_operativi owner to %I',pg_get_userbyid(o));
 for a in select distinct grantee from aclexplode(coalesce((select relacl from pg_class where oid='public.scadenze_saldi_operativi'::regclass),acldefault('r',o)))where grantee<>o loop if a.grantee=0 then execute 'revoke all on public.scadenze_saldi_operativi from public';else execute format('revoke all on public.scadenze_saldi_operativi from %I',pg_get_userbyid(a.grantee));end if;end loop;
 grant select on public.scadenze_saldi_operativi to authenticated,service_role;
end $owner$;
do $dependencies$
declare o oid;r record;v record;a text[];e text[];restricted_e text[];tech oid;platform boolean;fields text[];
begin
 select proowner into o from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;
 select oid into tech from pg_roles t where rolname='postgres'and(rolsuper or rolbypassrls)and not exists(select 1 from pg_roles c where c.rolname in('anon','authenticated','service_role')and pg_has_role(c.oid,t.oid,'MEMBER'));
 select exists(select 1 from pg_roles own join pg_default_acl d on d.defaclrole=own.oid and d.defaclobjtype='r'and d.defaclnamespace='public'::regnamespace cross join lateral aclexplode(d.defaclacl)x where own.oid=o and own.rolname='supabase_admin'and own.rolsuper and own.rolbypassrls and x.grantee=tech and x.grantor=o group by d.oid having array_agg(x.privilege_type order by x.privilege_type collate "C")=array['DELETE','INSERT','MAINTAIN','REFERENCES','SELECT','TRIGGER','TRUNCATE','UPDATE']::text[]and bool_and(not x.is_grantable and x.grantor=o))into platform;
 for r in select *from(values('public.scadenze_incassi_canonici','ab52e7d1096d186e15fca1ca8514a7ed',false),('public.documenti_fiscali_elenco_con_importate','93b82477c90c57a59a343a1daf9537c4',true),('public.scadenze_saldi_operativi','4bcb0f523c538d347cdc46f1c06a2a2b',false))d(sig,hash,all_client_privileges)loop
 select c.*,md5(pg_get_viewdef(c.oid,true))hash into v from pg_class c where c.oid=to_regclass(r.sig);
 if not found and r.sig='public.scadenze_saldi_operativi'then continue;end if;
 if v.oid is null or v.hash<>r.hash or v.relowner<>o or v.reloptions is distinct from array['security_invoker=true']::text[]then raise exception 'EIC_SCADENZE_FINITE_GUARD view';end if;
 select array_agg(role||':'||priv||':false'order by(role||':'||priv||':false')collate "C")into e from(
 select '@owner'::text role,priv from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'])priv
 union all select 'authenticated',priv from unnest(case when r.all_client_privileges then array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']else array['SELECT']end)priv
 union all select 'service_role',priv from unnest(case when r.all_client_privileges then array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']else array['SELECT']end)priv)x;
 if platform and r.sig<>'public.scadenze_saldi_operativi'and exists(select 1 from aclexplode(coalesce(v.relacl,acldefault('r',o)))x where x.grantee=tech)then
 select array_agg(z order by z collate "C")into e from(select unnest(e)z union all select 'postgres:'||priv||':false'from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'])priv)x;end if;
 select array_agg(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text order by(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text)collate "C")into a from aclexplode(coalesce(v.relacl,acldefault('r',o)))x left join pg_roles g on g.oid=x.grantee;
 -- Only the imported-invoice view has the two exact historical ACL states.
 -- Both retain identical SELECT; this accepts no new client or grant option.
 select array_agg(z order by z collate "C")into restricted_e from unnest(e)z
 where not r.all_client_privileges or z not in('authenticated:INSERT:false','authenticated:UPDATE:false','authenticated:DELETE:false','service_role:INSERT:false','service_role:UPDATE:false','service_role:DELETE:false');
 if(a is distinct from e and a is distinct from restricted_e)or exists(select 1 from aclexplode(coalesce(v.relacl,acldefault('r',o)))x where x.grantor<>o)then raise exception 'EIC_SCADENZE_FINITE_GUARD acl';end if;
 end loop;
end $dependencies$;

-- Detail/matching callers pass their already selected IDs. They must not
-- filter the all-company materialized view, which serves forecast/list totals.
do $detail$declare d text:=$ddl$create or replace function public.scadenze_saldi_per_id(p_company_id uuid,p_ids uuid[])returns setof public.scadenze_saldi_operativi language plpgsql stable security invoker set search_path=pg_catalog,public as $body$
declare trusted_service boolean:=coalesce(current_setting('role',true),'')='service_role';visible_count integer;
begin
 if p_company_id is null or(not trusted_service and(auth.uid()is null or coalesce(current_setting('role',true),'')<>'authenticated'or public.utente_bloccato()is not false))then raise exception 'Accesso negato'using errcode='42501';end if;
 if p_ids is null or cardinality(p_ids)>200 or array_position(p_ids,null)is not null
 or cardinality(p_ids)<>(select count(distinct x)from unnest(p_ids)x)then raise exception 'Elenco scadenze non valido'using errcode='22023';end if;
 if cardinality(p_ids)=0 then return;end if;
 -- INVOKER source selection is authoritative before entering the finite DTO.
 select count(*)into visible_count from public.scadenze raw where raw.company_id=p_company_id and raw.id=any(p_ids);
 if visible_count<>cardinality(p_ids)then raise exception 'Scadenza non disponibile'using errcode='42501';end if;
 return query select(jsonb_populate_record(null::public.scadenze_saldi_operativi,
 to_jsonb(raw)||jsonb_build_object('amount',dto.amount,'paid_amount',dto.paid_amount,'status',dto.status,'paid_date',dto.paid_date,
 'piano_nc_da_verificare',dto.piano_nc_da_verificare,'credit_note_applied',dto.credit_note_applied,
 'fattura_netto_canonico',dto.fattura_netto_canonico,'fattura_incassato_canonico',dto.fattura_incassato_canonico))).*
 from private.scadenze_saldi_autorizzati(p_company_id,p_ids)dto
 join public.scadenze raw on raw.id=dto.id and raw.company_id=p_company_id;
 get diagnostics visible_count=row_count;
 if visible_count<>cardinality(p_ids)then raise exception 'Saldo delle scadenze non verificabile'using errcode='55000';end if;
end
$body$;$ddl$;o oid;p record;a record;actual text[];expected text[];begin
 select proowner into o from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;
 select *into p from pg_proc where oid=to_regprocedure('public.scadenze_saldi_per_id(uuid,uuid[])');if found then
 expected:=array['@owner:EXECUTE:false','authenticated:EXECUTE:false','service_role:EXECUTE:false'];
 select array_agg(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text order by(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text)collate "C")into actual from aclexplode(coalesce(p.proacl,acldefault('f',o)))x left join pg_roles g on g.oid=x.grantee;
 if md5(p.prosrc)<>'533313ebf847c4861346d98351637471'or p.prosecdef or p.proowner<>o or not p.proretset or p.prorettype<>'public.scadenze_saldi_operativi'::regtype or p.proargnames is distinct from array['p_company_id','p_ids']::text[]or p.provolatile<>'s'or(select lanname from pg_language where oid=p.prolang)<>'plpgsql'or p.proconfig is distinct from array['search_path=pg_catalog, public']::text[]or actual is distinct from expected or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',o)))x where x.grantor<>o)then raise exception 'EIC_SCADENZE_FINITE_GUARD detail';end if;end if;
 execute d;execute format('alter function public.scadenze_saldi_per_id(uuid,uuid[])owner to %I',pg_get_userbyid(o));
 for a in select distinct grantee from aclexplode(coalesce((select proacl from pg_proc where oid='public.scadenze_saldi_per_id(uuid,uuid[])'::regprocedure),acldefault('f',o)))where grantee<>o loop if a.grantee=0 then execute 'revoke all on function public.scadenze_saldi_per_id(uuid,uuid[])from public';else execute format('revoke all on function public.scadenze_saldi_per_id(uuid,uuid[])from %I',pg_get_userbyid(a.grantee));end if;end loop;
 grant execute on function public.scadenze_saldi_per_id(uuid,uuid[])to authenticated,service_role;
end $detail$;

notify pgrst,'reload schema';
commit;
