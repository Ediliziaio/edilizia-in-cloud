begin;
set local lock_timeout='3s';
set local statement_timeout='60s';
set local search_path=pg_catalog,public;
-- RLS selection remains INVOKER. Only finite DTO commands elevate after native checks.
do $source_guard$declare d record;p record;owner_oid oid;sig text;expected text[];actual text[];platform_postgres oid;platform_ok boolean;
begin
 select proowner into owner_oid from pg_proc where oid='public.fatture_ricevute_saldi(uuid,integer)'::regprocedure;
 if not exists(select 1 from pg_roles where oid=owner_oid and(rolsuper or rolbypassrls))or exists(select 1 from pg_roles client where rolname in('anon','authenticated','service_role')and(client.oid=owner_oid or pg_has_role(client.oid,owner_oid,'MEMBER')))then raise exception 'EIC_RECEIVED_FINITE_GUARD owner';end if;
 select oid into platform_postgres from pg_roles tech where rolname='postgres'and(rolsuper or rolbypassrls)and not exists(select 1 from pg_roles client where client.rolname in('anon','authenticated','service_role')and pg_has_role(client.oid,tech.oid,'MEMBER'));
 select exists(select 1 from pg_roles own join pg_default_acl defaults on defaults.defaclrole=own.oid and defaults.defaclobjtype='f'and defaults.defaclnamespace='public'::regnamespace cross join lateral aclexplode(defaults.defaclacl)a where own.oid=owner_oid and own.rolname='supabase_admin'and own.rolsuper and own.rolbypassrls and a.grantee=platform_postgres and a.grantor=owner_oid and a.privilege_type='EXECUTE'and not a.is_grantable)into platform_ok;
 for d in select *from(values('public.fatture_ricevute_saldi(uuid,integer)','1436620','a06b047705b42e071a045f5d8e501805','6018738a53d90b9c511df62c16e93bf8'),('public.dettaglio_pagamento_costo(uuid)','1025040','52e91001d2a63ee0979f7e744bbecee5','3806914f5c5a24c9888db25b567b025d'),('public.fornitore_quote_per_scadenze(uuid)','1376976','f8d965648a24a40369464416b11ee6b4','e54be114b0ea730a925c09ca56d8e342'))v(public_signature,live_oid,before_hash,after_hash)loop
  -- Identity argument names are not required for regprocedure lookup; use oidvector types.
  sig:=format('private.commercial_rls_rpc_%s(%s)',to_regprocedure(d.public_signature)::oid,oidvectortypes((select proargtypes from pg_proc where oid=to_regprocedure(d.public_signature))));
  select *into p from pg_proc where oid=to_regprocedure(sig);
  if not found or md5(p.prosrc)not in(d.before_hash,d.after_hash)or p.prosecdef or p.proowner<>owner_oid or p.proconfig is distinct from array['search_path=""']::text[]then raise exception 'EIC_RECEIVED_FINITE_GUARD source %',d.public_signature;end if;
  expected:=array['@owner:EXECUTE:false','authenticated:EXECUTE:false','service_role:EXECUTE:false'];
  if platform_ok and exists(select 1 from aclexplode(p.proacl)a where a.grantee=platform_postgres and a.grantor=owner_oid and a.privilege_type='EXECUTE'and not a.is_grantable)then expected:=array_append(expected,'postgres:EXECUTE:false');end if;
  select array_agg(v order by v collate "C")into expected from unnest(expected)v;
  select array_agg(case when a.grantee=owner_oid then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||a.privilege_type||':'||a.is_grantable::text order by(case when a.grantee=owner_oid then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||a.privilege_type||':'||a.is_grantable::text)collate "C")into actual from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a left join pg_roles g on g.oid=a.grantee;
  if actual is distinct from expected or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a where a.grantor<>owner_oid)then raise exception 'EIC_RECEIVED_FINITE_GUARD acl';end if;
 end loop;
end $source_guard$;
do $dependencies$declare d record;p record;o oid;target text;actual text[];begin
 select proowner into o from pg_proc where oid='public.fatture_ricevute_saldi(uuid,integer)'::regprocedure;
 for d in select *from(values
 ('private.fatture_ricevute_calcola_saldi(uuid,integer,uuid)','ac397fa46b7d089efc870fc3eca55c6e',true),
 ('private.fornitore_quote_banca(uuid,uuid,uuid)','64e84c2e2dc3b75fac5fcd2d5665c081',false),
 ('private.fornitore_residuo_rata(public.rate_fornitori)','3e239667dfd0f93a8c2fecbf68b757d1',false),
 ('private.fatture_ricevute_netto_originario(uuid,integer,uuid)','efe45634097365f9457146cae05d7f34',true),
 ('private.commercial_raw_rpc_1025040(uuid)','52e91001d2a63ee0979f7e744bbecee5',true),
 ('private.commercial_raw_rpc_1376976(uuid)','f8d965648a24a40369464416b11ee6b4',true))v(signature,hash,definer)loop
 target:=replace(replace(d.signature,'commercial_raw_rpc_1025040(','commercial_raw_rpc_'||'public.dettaglio_pagamento_costo(uuid)'::regprocedure::oid||'('),'commercial_raw_rpc_1376976(','commercial_raw_rpc_'||'public.fornitore_quote_per_scadenze(uuid)'::regprocedure::oid||'(');
 select *into p from pg_proc where oid=to_regprocedure(target);
 if not found or md5(p.prosrc)<>d.hash or p.prosecdef is distinct from d.definer or p.proowner<>o or p.proconfig is distinct from array['search_path=""']::text[]then raise exception 'EIC_RECEIVED_FINITE_GUARD dependency %',d.signature;end if;
 -- Dependencies remain owner-only. No new caller privilege is introduced.
 if(select count(*)from aclexplode(coalesce(p.proacl,acldefault('f',o))))<>1 or not exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',o)))a where a.grantee=o and a.grantor=o and a.privilege_type='EXECUTE'and not a.is_grantable)then raise exception 'EIC_RECEIVED_FINITE_GUARD dependency_acl %',d.signature;end if;
 end loop;
end $dependencies$;
do $new$declare d text:=$ddl$create or replace function private.ricevute_reader_policy_contract() returns void language plpgsql stable security definer set search_path=pg_catalog,public as $body$
declare e record;p record;t record;roles text[];policy_id integer:=0;attribute text;actual text;expected text;
begin
 select count(*)::text into actual from pg_catalog.pg_policy where polrelid in('public.fatture_ricevute'::regclass,'public.company_costs'::regclass,'public.rate_fornitori'::regclass)and polcmd in('r','*');
 if actual<>'14'then raise exception 'EIC_RECEIVED_READER_POLICY_DRIFT relation=all policy=0 attribute=count actual_md5=% expected_md5=%',md5(actual),md5('14');end if;
 for e in select *from(values
('company_costs','Company admins can manage their costs','*',true,array['PUBLIC']::text[],'(( SELECT has_role(( SELECT auth.uid() AS uid), ''company_admin''::app_role) AS has_role) AND (company_id = ( SELECT get_user_company_id(( SELECT auth.uid() AS uid)) AS get_user_company_id)))'),
('company_costs','Permesso costi: legge','r',true,array['authenticated']::text[],'(company_id IN ( SELECT unnest((aziende_con_permesso(''can_view_costs''::text) || aziende_con_permesso(''can_manage_purchasing''::text))) AS unnest))'),
('company_costs','Staff can view costs if permitted','r',true,array['PUBLIC']::text[],'(( SELECT has_permission(( SELECT auth.uid() AS uid), ''can_view_forecast''::text) AS has_permission) AND (company_id = ( SELECT get_user_company_id(( SELECT auth.uid() AS uid)) AS get_user_company_id)))'),
('company_costs','Super admins can manage all costs','*',true,array['PUBLIC']::text[],'( SELECT has_role(( SELECT auth.uid() AS uid), ''super_admin''::app_role) AS has_role)'),
('company_costs','blocco_utente_bloccato','*',false,array['authenticated']::text[],'(NOT ( SELECT utente_bloccato() AS utente_bloccato))'),
('company_costs','commercial_ancestor_select','r',false,array['authenticated']::text[],'commercial_ancestor_access(company_id, to_jsonb(company_costs.*))'),
('company_costs','company_costs_accountant_select','r',true,array['authenticated']::text[],'user_can_read_accountant_company(company_id)'),
('fatture_ricevute','blocco_utente_bloccato','*',false,array['authenticated']::text[],'(NOT ( SELECT utente_bloccato() AS utente_bloccato))'),
('fatture_ricevute','fatture_ricevute_accountant_select','r',true,array['authenticated']::text[],'user_can_read_accountant_company(company_id)'),
('fatture_ricevute','fatture_ricevute_lettura','r',true,array['authenticated']::text[],'((company_id = ( SELECT get_my_company_id() AS get_my_company_id)) AND ( SELECT puo_vedere_documenti_fornitore() AS puo_vedere_documenti_fornitore))'),
('fatture_ricevute','fatture_ricevute_scrittura','*',true,array['authenticated']::text[],'((company_id = ( SELECT get_my_company_id() AS get_my_company_id)) AND ( SELECT puo_vedere_documenti_fornitore() AS puo_vedere_documenti_fornitore))'),
('fatture_ricevute','scheda_subappaltatori_leggi','r',true,array['authenticated']::text[],'((company_id = ANY (( SELECT aziende_con_permesso(''can_view_subappaltatori''::text) AS aziende_con_permesso)::uuid[])) AND (NOT ( SELECT e_solo_campo() AS e_solo_campo)) AND ((contratto_subappalto_id IS NOT NULL) OR (sal_subappaltatore_id IS NOT NULL)))'),
('rate_fornitori','blocco_utente_bloccato','*',false,array['authenticated']::text[],'(NOT ( SELECT utente_bloccato() AS utente_bloccato))'),
('rate_fornitori','rate_fornitori_lettura','r',true,array['authenticated']::text[],'(EXISTS ( SELECT 1
   FROM company_costs c
  WHERE (c.id = rate_fornitori.company_cost_id)))'))v(relation,policy,command,perm_flag,role_names,qual)loop
  policy_id:=policy_id+1;
  select *into t from pg_catalog.pg_class where oid=to_regclass('public.'||e.relation);
  if t.relrowsecurity is not true or t.relforcerowsecurity is not false then raise exception 'EIC_RECEIVED_READER_POLICY_DRIFT relation=% policy=% attribute=rls actual_md5=% expected_md5=%',e.relation,policy_id,md5(coalesce(t.relrowsecurity::text,'null')||':'||coalesce(t.relforcerowsecurity::text,'null')),md5('true:false');end if;
  select *into p from pg_catalog.pg_policy where polrelid=t.oid and polname=e.policy;
  if not found then raise exception 'EIC_RECEIVED_READER_POLICY_DRIFT relation=% policy=% attribute=missing actual_md5=% expected_md5=%',e.relation,policy_id,md5('missing'),md5('present');end if;
  select array_agg(coalesce(pr.rolname,'PUBLIC')order by coalesce(pr.rolname,'PUBLIC')collate "C")into roles from unnest(p.polroles)rr(id)left join pg_catalog.pg_roles pr on pr.oid=rr.id;
  attribute:=null;
  if p.polcmd::text is distinct from e.command then attribute:='command';actual:=p.polcmd::text;expected:=e.command;
  elsif p.polpermissive is distinct from e.perm_flag then attribute:='permissive';actual:=p.polpermissive::text;expected:=e.perm_flag::text;
  elsif roles is distinct from e.role_names then attribute:='roles';actual:=roles::text;expected:=e.role_names::text;
  elsif pg_catalog.pg_get_expr(p.polqual,p.polrelid)is distinct from e.qual then attribute:='qual';actual:=pg_catalog.pg_get_expr(p.polqual,p.polrelid);expected:=e.qual;end if;
  if attribute is not null then raise exception 'EIC_RECEIVED_READER_POLICY_DRIFT relation=% policy=% attribute=% actual_md5=% expected_md5=%',e.relation,policy_id,attribute,md5(coalesce(actual,'<null>')),md5(coalesce(expected,'<null>'));end if;
 end loop;
end
$body$;$ddl$;o oid;p record;a record;normalized text;actual text[];expected text[];policy_variant record;policy_qual text;expected_body text;begin
 select proowner into o from pg_proc where oid='public.fatture_ricevute_saldi(uuid,integer)'::regprocedure;
 -- Tre policy storiche hanno la stessa decisione ma non l'InitPlan applicato
 -- manualmente online: il trasformatore20280906110000 produce esattamente il
 -- qual live. Si vincola il corpo della guardia alla variante ESATTA presente,
 -- senza OR di autorizzazione né normalizzazioni di espressioni arbitrarie.
 for policy_variant in select *from(values
('Company admins can manage their costs','(( SELECT has_role(( SELECT auth.uid() AS uid), ''company_admin''::app_role) AS has_role) AND (company_id = ( SELECT get_user_company_id(( SELECT auth.uid() AS uid)) AS get_user_company_id)))','(has_role(( SELECT auth.uid() AS uid), ''company_admin''::app_role) AND (company_id = get_user_company_id(( SELECT auth.uid() AS uid))))'),
('Staff can view costs if permitted','(( SELECT has_permission(( SELECT auth.uid() AS uid), ''can_view_forecast''::text) AS has_permission) AND (company_id = ( SELECT get_user_company_id(( SELECT auth.uid() AS uid)) AS get_user_company_id)))','(has_permission(( SELECT auth.uid() AS uid), ''can_view_forecast''::text) AND (company_id = get_user_company_id(( SELECT auth.uid() AS uid))))'),
('Super admins can manage all costs','( SELECT has_role(( SELECT auth.uid() AS uid), ''super_admin''::app_role) AS has_role)','has_role(( SELECT auth.uid() AS uid), ''super_admin''::app_role)'))v(policy,live_qual,history_qual)loop
  select pg_get_expr(polqual,polrelid)into policy_qual from pg_policy
   where polrelid='public.company_costs'::regclass and polname=policy_variant.policy;
  if policy_qual=policy_variant.history_qual then
   if cardinality(string_to_array(d,quote_literal(policy_variant.live_qual)))<>2 then raise exception 'EIC_RECEIVED_FINITE_GUARD policy_template';end if;
   d:=replace(d,quote_literal(policy_variant.live_qual),quote_literal(policy_variant.history_qual));
  end if;
 end loop;
 expected_body:=split_part(split_part(d,'as $body$',2),'$body$;',1);
 select *into p from pg_proc where oid=to_regprocedure('private.ricevute_reader_policy_contract()');if found then normalized:=p.prosrc;normalized:=replace(normalized,'commercial_raw_rpc_'||to_regprocedure('public.fatture_ricevute_saldi(uuid,integer)')::oid||'(','commercial_raw_rpc_1436620(');normalized:=replace(normalized,'commercial_raw_rpc_'||to_regprocedure('public.dettaglio_pagamento_costo(uuid)')::oid||'(','commercial_raw_rpc_1025040(');normalized:=replace(normalized,'commercial_raw_rpc_'||to_regprocedure('public.fornitore_quote_per_scadenze(uuid)')::oid||'(','commercial_raw_rpc_1376976(');if md5(normalized)<>md5(expected_body) or not p.prosecdef or p.proowner<>o or p.provolatile<>'s' or (select lanname from pg_language where oid=p.prolang)<>'plpgsql' or p.proconfig is distinct from array['search_path=pg_catalog, public']::text[]then raise exception 'EIC_RECEIVED_FINITE_GUARD helper';end if;
expected:=array['@owner:EXECUTE:false'];select array_agg(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text order by(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text)collate "C")into actual from aclexplode(coalesce(p.proacl,acldefault('f',o)))x left join pg_roles g on g.oid=x.grantee;if actual is distinct from expected or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',o)))x where x.grantor<>o)then raise exception 'EIC_RECEIVED_FINITE_GUARD helper_acl';end if;end if;
 d:=replace(d,'commercial_raw_rpc_1436620(','commercial_raw_rpc_'||to_regprocedure('public.fatture_ricevute_saldi(uuid,integer)')::oid||'(');
 d:=replace(d,'commercial_raw_rpc_1025040(','commercial_raw_rpc_'||to_regprocedure('public.dettaglio_pagamento_costo(uuid)')::oid||'(');
 d:=replace(d,'commercial_raw_rpc_1376976(','commercial_raw_rpc_'||to_regprocedure('public.fornitore_quote_per_scadenze(uuid)')::oid||'(');
 execute d;execute format('alter function private.ricevute_reader_policy_contract() owner to %I',pg_get_userbyid(o));
 for a in select distinct grantee from aclexplode(coalesce((select proacl from pg_proc where oid='private.ricevute_reader_policy_contract()'::regprocedure),acldefault('f',o)))where grantee<>o loop if a.grantee=0 then execute 'revoke all on function private.ricevute_reader_policy_contract() from public';else execute format('revoke all on function private.ricevute_reader_policy_contract() from %I',pg_get_userbyid(a.grantee));end if;end loop;
end $new$;
do $new$declare d text:=$ddl$create or replace function private.ricevuta_saldo_native_read(r public.fatture_ricevute) returns boolean language sql stable security definer set search_path=pg_catalog,public as $body$
 select not public.utente_bloccato()and(
 public.user_can_read_accountant_company((r).company_id)
 or((r).company_id=public.get_my_company_id()and public.puo_vedere_documenti_fornitore())
 or((r).company_id=any(public.aziende_con_permesso('can_view_subappaltatori'))and not public.e_solo_campo()and((r).contratto_subappalto_id is not null or(r).sal_subappaltatore_id is not null)))
$body$;$ddl$;o oid;p record;a record;normalized text;actual text[];expected text[];begin
 select proowner into o from pg_proc where oid='public.fatture_ricevute_saldi(uuid,integer)'::regprocedure;
 select *into p from pg_proc where oid=to_regprocedure('private.ricevuta_saldo_native_read(public.fatture_ricevute)');if found then normalized:=p.prosrc;normalized:=replace(normalized,'commercial_raw_rpc_'||to_regprocedure('public.fatture_ricevute_saldi(uuid,integer)')::oid||'(','commercial_raw_rpc_1436620(');normalized:=replace(normalized,'commercial_raw_rpc_'||to_regprocedure('public.dettaglio_pagamento_costo(uuid)')::oid||'(','commercial_raw_rpc_1025040(');normalized:=replace(normalized,'commercial_raw_rpc_'||to_regprocedure('public.fornitore_quote_per_scadenze(uuid)')::oid||'(','commercial_raw_rpc_1376976(');if md5(normalized)<>'f10abc2d028c386023cf6a97cfe14ade' or not p.prosecdef or p.proowner<>o or p.provolatile<>'s' or (select lanname from pg_language where oid=p.prolang)<>'sql' or p.proconfig is distinct from array['search_path=pg_catalog, public']::text[]then raise exception 'EIC_RECEIVED_FINITE_GUARD helper';end if;
expected:=array['@owner:EXECUTE:false'];select array_agg(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text order by(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text)collate "C")into actual from aclexplode(coalesce(p.proacl,acldefault('f',o)))x left join pg_roles g on g.oid=x.grantee;if actual is distinct from expected or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',o)))x where x.grantor<>o)then raise exception 'EIC_RECEIVED_FINITE_GUARD helper_acl';end if;end if;
 d:=replace(d,'commercial_raw_rpc_1436620(','commercial_raw_rpc_'||to_regprocedure('public.fatture_ricevute_saldi(uuid,integer)')::oid||'(');
 d:=replace(d,'commercial_raw_rpc_1025040(','commercial_raw_rpc_'||to_regprocedure('public.dettaglio_pagamento_costo(uuid)')::oid||'(');
 d:=replace(d,'commercial_raw_rpc_1376976(','commercial_raw_rpc_'||to_regprocedure('public.fornitore_quote_per_scadenze(uuid)')::oid||'(');
 execute d;execute format('alter function private.ricevuta_saldo_native_read(public.fatture_ricevute) owner to %I',pg_get_userbyid(o));
 for a in select distinct grantee from aclexplode(coalesce((select proacl from pg_proc where oid='private.ricevuta_saldo_native_read(public.fatture_ricevute)'::regprocedure),acldefault('f',o)))where grantee<>o loop if a.grantee=0 then execute 'revoke all on function private.ricevuta_saldo_native_read(public.fatture_ricevute) from public';else execute format('revoke all on function private.ricevuta_saldo_native_read(public.fatture_ricevute) from %I',pg_get_userbyid(a.grantee));end if;end loop;
end $new$;
do $new$declare d text:=$ddl$create or replace function private.costo_saldo_native_read(r public.company_costs) returns boolean language sql stable security definer set search_path=pg_catalog,public as $body$
 select not public.utente_bloccato()and public.commercial_ancestor_access((r).company_id,to_jsonb(r))and(
 (public.has_role(auth.uid(),'company_admin'::public.app_role)and(r).company_id=public.get_user_company_id(auth.uid()))
 or(r).company_id=any(public.aziende_con_permesso('can_view_costs')||public.aziende_con_permesso('can_manage_purchasing'))
 or(public.has_permission(auth.uid(),'can_view_forecast')and(r).company_id=public.get_user_company_id(auth.uid()))
 or public.has_role(auth.uid(),'super_admin'::public.app_role)
 or public.user_can_read_accountant_company((r).company_id))
$body$;$ddl$;o oid;p record;a record;normalized text;actual text[];expected text[];begin
 select proowner into o from pg_proc where oid='public.fatture_ricevute_saldi(uuid,integer)'::regprocedure;
 select *into p from pg_proc where oid=to_regprocedure('private.costo_saldo_native_read(public.company_costs)');if found then normalized:=p.prosrc;normalized:=replace(normalized,'commercial_raw_rpc_'||to_regprocedure('public.fatture_ricevute_saldi(uuid,integer)')::oid||'(','commercial_raw_rpc_1436620(');normalized:=replace(normalized,'commercial_raw_rpc_'||to_regprocedure('public.dettaglio_pagamento_costo(uuid)')::oid||'(','commercial_raw_rpc_1025040(');normalized:=replace(normalized,'commercial_raw_rpc_'||to_regprocedure('public.fornitore_quote_per_scadenze(uuid)')::oid||'(','commercial_raw_rpc_1376976(');if md5(normalized)<>'53f12946127bfc8608732e40b28cda56' or not p.prosecdef or p.proowner<>o or p.provolatile<>'s' or (select lanname from pg_language where oid=p.prolang)<>'sql' or p.proconfig is distinct from array['search_path=pg_catalog, public']::text[]then raise exception 'EIC_RECEIVED_FINITE_GUARD helper';end if;
expected:=array['@owner:EXECUTE:false'];select array_agg(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text order by(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text)collate "C")into actual from aclexplode(coalesce(p.proacl,acldefault('f',o)))x left join pg_roles g on g.oid=x.grantee;if actual is distinct from expected or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',o)))x where x.grantor<>o)then raise exception 'EIC_RECEIVED_FINITE_GUARD helper_acl';end if;end if;
 d:=replace(d,'commercial_raw_rpc_1436620(','commercial_raw_rpc_'||to_regprocedure('public.fatture_ricevute_saldi(uuid,integer)')::oid||'(');
 d:=replace(d,'commercial_raw_rpc_1025040(','commercial_raw_rpc_'||to_regprocedure('public.dettaglio_pagamento_costo(uuid)')::oid||'(');
 d:=replace(d,'commercial_raw_rpc_1376976(','commercial_raw_rpc_'||to_regprocedure('public.fornitore_quote_per_scadenze(uuid)')::oid||'(');
 execute d;execute format('alter function private.costo_saldo_native_read(public.company_costs) owner to %I',pg_get_userbyid(o));
 for a in select distinct grantee from aclexplode(coalesce((select proacl from pg_proc where oid='private.costo_saldo_native_read(public.company_costs)'::regprocedure),acldefault('f',o)))where grantee<>o loop if a.grantee=0 then execute 'revoke all on function private.costo_saldo_native_read(public.company_costs) from public';else execute format('revoke all on function private.costo_saldo_native_read(public.company_costs) from %I',pg_get_userbyid(a.grantee));end if;end loop;
end $new$;
do $new$declare d text:=$ddl$create or replace function private.ricevute_saldi_autorizzati(p_company uuid,p_anno integer,p_ids uuid[]) returns table(id uuid,dovuto numeric,pagato numeric,residuo numeric,iva_split numeric,pagata_il date,data_saldo date,rate_pagate integer,rate_totali integer,stornata boolean,segnata_non_registrata numeric) language plpgsql stable security definer set search_path=pg_catalog,public as $body$
begin
 if auth.uid()is null or coalesce(current_setting('role',true),'')<>'authenticated' or public.utente_bloccato()then raise exception 'Accesso negato'using errcode='42501';end if;
 perform private.ricevute_reader_policy_contract();
if public.utente_e_cliente_esterno()or not coalesce((p_company=public.get_my_company_id()and public.puo_vedere_documenti_fornitore())or public.user_can_read_accountant_company(p_company)or public.e_super_admin_dentro(p_company),false)then raise exception 'Non puoi consultare i pagamenti delle fatture ricevute.'using errcode='42501';end if;

 if p_anno is not null and p_anno not between 1 and 9998 then raise exception 'Anno non valido'using errcode='22023';end if;
 if p_ids is null or array_position(p_ids,null)is not null or exists(select 1 from unnest(p_ids)wanted(id)where not exists(select 1 from public.fatture_ricevute f where f.id=wanted.id and f.company_id=p_company and private.ricevuta_saldo_native_read(f)and(p_anno is null or(f.data_fattura>=make_date(p_anno,1,1)and f.data_fattura<make_date(p_anno+1,1,1)))))then raise exception 'Fattura non disponibile'using errcode='42501';end if;
 if cardinality(p_ids)=0 then return;end if;
 return query with saldi as materialized(select native.*from private.fatture_ricevute_calcola_saldi(p_company,p_anno,null)native where native.id=any(p_ids)),scoperte as(
 select r.fattura_ricevuta_id,sum(round(x.residuo,2))importo from public.rate_fornitori r join saldi s on s.id=r.fattura_ricevuta_id
 join public.company_costs c on c.id=r.company_cost_id and c.company_id=r.company_id and c.annullato_il is null
 cross join lateral(select private.fornitore_residuo_rata(r)residuo offset 0)x
 where r.company_id=p_company and r.stato='pagata'and x.residuo>0.005 group by r.fattura_ricevuta_id)
 select s.id,s.dovuto,s.pagato,s.residuo,s.iva_split,case when x.importo is null then s.pagata_il end,case when x.importo is null then s.data_saldo end,s.rate_pagate,s.rate_totali,s.stornata,x.importo
 from saldi s left join scoperte x on x.fattura_ricevuta_id=s.id;
end
$body$;$ddl$;o oid;p record;a record;normalized text;actual text[];expected text[];begin
 select proowner into o from pg_proc where oid='public.fatture_ricevute_saldi(uuid,integer)'::regprocedure;
 select *into p from pg_proc where oid=to_regprocedure('private.ricevute_saldi_autorizzati(uuid,integer,uuid[])');if found then normalized:=p.prosrc;normalized:=replace(normalized,'commercial_raw_rpc_'||to_regprocedure('public.fatture_ricevute_saldi(uuid,integer)')::oid||'(','commercial_raw_rpc_1436620(');normalized:=replace(normalized,'commercial_raw_rpc_'||to_regprocedure('public.dettaglio_pagamento_costo(uuid)')::oid||'(','commercial_raw_rpc_1025040(');normalized:=replace(normalized,'commercial_raw_rpc_'||to_regprocedure('public.fornitore_quote_per_scadenze(uuid)')::oid||'(','commercial_raw_rpc_1376976(');if md5(normalized)<>'336d6a9d50466b5a8e3d5e392fabc566' or not p.prosecdef or p.proowner<>o or p.provolatile<>'s' or (select lanname from pg_language where oid=p.prolang)<>'plpgsql' or p.proconfig is distinct from array['search_path=pg_catalog, public']::text[]then raise exception 'EIC_RECEIVED_FINITE_GUARD helper';end if;
expected:=array['@owner:EXECUTE:false','authenticated:EXECUTE:false'];select array_agg(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text order by(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text)collate "C")into actual from aclexplode(coalesce(p.proacl,acldefault('f',o)))x left join pg_roles g on g.oid=x.grantee;if actual is distinct from expected or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',o)))x where x.grantor<>o)then raise exception 'EIC_RECEIVED_FINITE_GUARD helper_acl';end if;end if;
 d:=replace(d,'commercial_raw_rpc_1436620(','commercial_raw_rpc_'||to_regprocedure('public.fatture_ricevute_saldi(uuid,integer)')::oid||'(');
 d:=replace(d,'commercial_raw_rpc_1025040(','commercial_raw_rpc_'||to_regprocedure('public.dettaglio_pagamento_costo(uuid)')::oid||'(');
 d:=replace(d,'commercial_raw_rpc_1376976(','commercial_raw_rpc_'||to_regprocedure('public.fornitore_quote_per_scadenze(uuid)')::oid||'(');
 execute d;execute format('alter function private.ricevute_saldi_autorizzati(uuid,integer,uuid[]) owner to %I',pg_get_userbyid(o));
 for a in select distinct grantee from aclexplode(coalesce((select proacl from pg_proc where oid='private.ricevute_saldi_autorizzati(uuid,integer,uuid[])'::regprocedure),acldefault('f',o)))where grantee<>o loop if a.grantee=0 then execute 'revoke all on function private.ricevute_saldi_autorizzati(uuid,integer,uuid[]) from public';else execute format('revoke all on function private.ricevute_saldi_autorizzati(uuid,integer,uuid[]) from %I',pg_get_userbyid(a.grantee));end if;end loop;
 execute 'grant execute on function private.ricevute_saldi_autorizzati(uuid,integer,uuid[]) to authenticated';
end $new$;
do $new$declare d text:=$ddl$create or replace function private.costo_pagamento_autorizzato(p_company uuid,p_costo uuid) returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,public as $body$
declare c public.company_costs;
begin
 if auth.uid()is null or coalesce(current_setting('role',true),'')<>'authenticated' or public.utente_bloccato()then raise exception 'Accesso negato'using errcode='42501';end if;
 perform private.ricevute_reader_policy_contract();

 select source_cost.*into c from public.company_costs source_cost where source_cost.id=p_costo and source_cost.company_id=p_company and private.costo_saldo_native_read(source_cost);
 if not found or not public.user_can_access_company(c.company_id)or not(coalesce(public.puo_vedere_costi(auth.uid(),c.company_id),false)or public.user_can_read_accountant_company(c.company_id))then raise exception 'Costo non disponibile'using errcode='42501';end if;
 return private.commercial_raw_rpc_1025040(p_costo);
end
$body$;$ddl$;o oid;p record;a record;normalized text;actual text[];expected text[];begin
 select proowner into o from pg_proc where oid='public.fatture_ricevute_saldi(uuid,integer)'::regprocedure;
 select *into p from pg_proc where oid=to_regprocedure('private.costo_pagamento_autorizzato(uuid,uuid)');if found then normalized:=p.prosrc;normalized:=replace(normalized,'commercial_raw_rpc_'||to_regprocedure('public.fatture_ricevute_saldi(uuid,integer)')::oid||'(','commercial_raw_rpc_1436620(');normalized:=replace(normalized,'commercial_raw_rpc_'||to_regprocedure('public.dettaglio_pagamento_costo(uuid)')::oid||'(','commercial_raw_rpc_1025040(');normalized:=replace(normalized,'commercial_raw_rpc_'||to_regprocedure('public.fornitore_quote_per_scadenze(uuid)')::oid||'(','commercial_raw_rpc_1376976(');if md5(normalized)<>'0b418b78450c5d80c0570dffb83992df' or not p.prosecdef or p.proowner<>o or p.provolatile<>'v' or (select lanname from pg_language where oid=p.prolang)<>'plpgsql' or p.proconfig is distinct from array['search_path=pg_catalog, public']::text[]then raise exception 'EIC_RECEIVED_FINITE_GUARD helper';end if;
expected:=array['@owner:EXECUTE:false','authenticated:EXECUTE:false'];select array_agg(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text order by(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text)collate "C")into actual from aclexplode(coalesce(p.proacl,acldefault('f',o)))x left join pg_roles g on g.oid=x.grantee;if actual is distinct from expected or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',o)))x where x.grantor<>o)then raise exception 'EIC_RECEIVED_FINITE_GUARD helper_acl';end if;end if;
 d:=replace(d,'commercial_raw_rpc_1436620(','commercial_raw_rpc_'||to_regprocedure('public.fatture_ricevute_saldi(uuid,integer)')::oid||'(');
 d:=replace(d,'commercial_raw_rpc_1025040(','commercial_raw_rpc_'||to_regprocedure('public.dettaglio_pagamento_costo(uuid)')::oid||'(');
 d:=replace(d,'commercial_raw_rpc_1376976(','commercial_raw_rpc_'||to_regprocedure('public.fornitore_quote_per_scadenze(uuid)')::oid||'(');
 execute d;execute format('alter function private.costo_pagamento_autorizzato(uuid,uuid) owner to %I',pg_get_userbyid(o));
 for a in select distinct grantee from aclexplode(coalesce((select proacl from pg_proc where oid='private.costo_pagamento_autorizzato(uuid,uuid)'::regprocedure),acldefault('f',o)))where grantee<>o loop if a.grantee=0 then execute 'revoke all on function private.costo_pagamento_autorizzato(uuid,uuid) from public';else execute format('revoke all on function private.costo_pagamento_autorizzato(uuid,uuid) from %I',pg_get_userbyid(a.grantee));end if;end loop;
 execute 'grant execute on function private.costo_pagamento_autorizzato(uuid,uuid) to authenticated';
end $new$;
do $new$declare d text:=$ddl$create or replace function private.fornitore_quote_autorizzate(p_company uuid,p_ids uuid[]) returns table(costo_id uuid,rata_id uuid,importo numeric,rettifica_totale numeric) language plpgsql stable security definer set search_path=pg_catalog,public as $body$
begin
 if auth.uid()is null or coalesce(current_setting('role',true),'')<>'authenticated' or public.utente_bloccato()then raise exception 'Accesso negato'using errcode='42501';end if;
 perform private.ricevute_reader_policy_contract();

 if not coalesce(public.puo_vedere_scadenze(p_company)and(public.user_can_read_accountant_company(p_company)or public.has_role(auth.uid(),'super_admin'::public.app_role)or p_company=any(public.aziende_con_permesso('can_view_costs')||public.aziende_con_permesso('can_manage_purchasing'))or(p_company=public.get_user_company_id(auth.uid())and(public.has_role(auth.uid(),'company_admin'::public.app_role)or public.has_permission(auth.uid(),'can_view_forecast')))),false)then raise exception 'Quote non disponibili'using errcode='42501';end if;
 if p_ids is null or array_position(p_ids,null)is not null or exists(select 1 from unnest(p_ids)wanted(id)where not exists(select 1 from public.company_costs c where c.id=wanted.id and c.company_id=p_company and private.costo_saldo_native_read(c)))then raise exception 'Costo non disponibile'using errcode='42501';end if;
 if cardinality(p_ids)=0 then return;end if;
 return query select q.*from private.commercial_raw_rpc_1376976(p_company)q where q.costo_id=any(p_ids)
 and(q.rata_id is null or exists(select 1 from public.rate_fornitori r where r.id=q.rata_id and r.company_id=p_company and r.company_cost_id=q.costo_id and exists(select 1 from public.company_costs c where c.id=r.company_cost_id and private.costo_saldo_native_read(c))));
end
$body$;$ddl$;o oid;p record;a record;normalized text;actual text[];expected text[];begin
 select proowner into o from pg_proc where oid='public.fatture_ricevute_saldi(uuid,integer)'::regprocedure;
 select *into p from pg_proc where oid=to_regprocedure('private.fornitore_quote_autorizzate(uuid,uuid[])');if found then normalized:=p.prosrc;normalized:=replace(normalized,'commercial_raw_rpc_'||to_regprocedure('public.fatture_ricevute_saldi(uuid,integer)')::oid||'(','commercial_raw_rpc_1436620(');normalized:=replace(normalized,'commercial_raw_rpc_'||to_regprocedure('public.dettaglio_pagamento_costo(uuid)')::oid||'(','commercial_raw_rpc_1025040(');normalized:=replace(normalized,'commercial_raw_rpc_'||to_regprocedure('public.fornitore_quote_per_scadenze(uuid)')::oid||'(','commercial_raw_rpc_1376976(');if md5(normalized)<>'12ecabf9d334c8939333ece79c152ee9' or not p.prosecdef or p.proowner<>o or p.provolatile<>'s' or (select lanname from pg_language where oid=p.prolang)<>'plpgsql' or p.proconfig is distinct from array['search_path=pg_catalog, public']::text[]then raise exception 'EIC_RECEIVED_FINITE_GUARD helper';end if;
expected:=array['@owner:EXECUTE:false','authenticated:EXECUTE:false'];select array_agg(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text order by(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text)collate "C")into actual from aclexplode(coalesce(p.proacl,acldefault('f',o)))x left join pg_roles g on g.oid=x.grantee;if actual is distinct from expected or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',o)))x where x.grantor<>o)then raise exception 'EIC_RECEIVED_FINITE_GUARD helper_acl';end if;end if;
 d:=replace(d,'commercial_raw_rpc_1436620(','commercial_raw_rpc_'||to_regprocedure('public.fatture_ricevute_saldi(uuid,integer)')::oid||'(');
 d:=replace(d,'commercial_raw_rpc_1025040(','commercial_raw_rpc_'||to_regprocedure('public.dettaglio_pagamento_costo(uuid)')::oid||'(');
 d:=replace(d,'commercial_raw_rpc_1376976(','commercial_raw_rpc_'||to_regprocedure('public.fornitore_quote_per_scadenze(uuid)')::oid||'(');
 execute d;execute format('alter function private.fornitore_quote_autorizzate(uuid,uuid[]) owner to %I',pg_get_userbyid(o));
 for a in select distinct grantee from aclexplode(coalesce((select proacl from pg_proc where oid='private.fornitore_quote_autorizzate(uuid,uuid[])'::regprocedure),acldefault('f',o)))where grantee<>o loop if a.grantee=0 then execute 'revoke all on function private.fornitore_quote_autorizzate(uuid,uuid[]) from public';else execute format('revoke all on function private.fornitore_quote_autorizzate(uuid,uuid[]) from %I',pg_get_userbyid(a.grantee));end if;end loop;
 execute 'grant execute on function private.fornitore_quote_autorizzate(uuid,uuid[]) to authenticated';
end $new$;
do $patch$declare target oid;d text;before text;begin target:=to_regprocedure(format('private.commercial_rls_rpc_%s(%s)',to_regprocedure('public.fatture_ricevute_saldi(uuid,integer)')::oid,oidvectortypes((select proargtypes from pg_proc where oid=to_regprocedure('public.fatture_ricevute_saldi(uuid,integer)')))));select prosrc into before from pg_proc where oid=target;if md5(before)='6018738a53d90b9c511df62c16e93bf8'then return;end if;d:=pg_get_functiondef(target);d:=replace(d,'AS $function$'||before||'$function$','AS $function$'||$replacement$
#variable_conflict use_column
declare visible_ids uuid[];
begin
  -- Stessi accessi alla lista fornitori. Restituisce solo i saldi, senza movimenti, conti o IBAN.
  if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
    or not coalesce(
      (p_company_id = public.get_my_company_id() and public.puo_vedere_documenti_fornitore())
      or public.user_can_read_accountant_company(p_company_id)
      or public.e_super_admin_dentro(p_company_id), false
    ) then
    raise exception 'Non puoi consultare i pagamenti delle fatture ricevute.' using errcode = '42501';
  end if;
  if p_anno is not null and p_anno not between 1 and 9998 then
    raise exception 'Anno non valido.' using errcode = '22023';
  end if;

 select coalesce(array_agg(f.id),'{}'::uuid[])into visible_ids from public.fatture_ricevute f where f.company_id=p_company_id and(p_anno is null or(f.data_fattura>=make_date(p_anno,1,1)and f.data_fattura<make_date(p_anno+1,1,1)));
 return query select *from private.ricevute_saldi_autorizzati(p_company_id,p_anno,visible_ids);
end
$replacement$||'$function$');execute d;end $patch$;
do $patch$declare target oid;d text;before text;begin target:=to_regprocedure(format('private.commercial_rls_rpc_%s(%s)',to_regprocedure('public.dettaglio_pagamento_costo(uuid)')::oid,oidvectortypes((select proargtypes from pg_proc where oid=to_regprocedure('public.dettaglio_pagamento_costo(uuid)')))));select prosrc into before from pg_proc where oid=target;if md5(before)='3806914f5c5a24c9888db25b567b025d'then return;end if;d:=pg_get_functiondef(target);d:=replace(d,'AS $function$'||before||'$function$','AS $function$'||$replacement$
declare c public.company_costs;
begin
 select source_cost.*into c from public.company_costs source_cost where source_cost.id=p_costo;
 if not found then raise exception 'Costo non disponibile'using errcode='42501';end if;
 return private.costo_pagamento_autorizzato(c.company_id,p_costo);
end
$replacement$||'$function$');execute d;end $patch$;
do $patch$declare target oid;d text;before text;begin target:=to_regprocedure(format('private.commercial_rls_rpc_%s(%s)',to_regprocedure('public.fornitore_quote_per_scadenze(uuid)')::oid,oidvectortypes((select proargtypes from pg_proc where oid=to_regprocedure('public.fornitore_quote_per_scadenze(uuid)')))));select prosrc into before from pg_proc where oid=target;if md5(before)='e54be114b0ea730a925c09ca56d8e342'then return;end if;d:=pg_get_functiondef(target);d:=replace(d,'AS $function$'||before||'$function$','AS $function$'||$replacement$
 with visibili as materialized(select coalesce(array_agg(c.id),'{}'::uuid[])ids from public.company_costs c where c.company_id=p_company)
 select q.*from visibili v cross join lateral private.fornitore_quote_autorizzate(p_company,v.ids)q
$replacement$||'$function$');execute d;end $patch$;
notify pgrst,'reload schema';
commit;
