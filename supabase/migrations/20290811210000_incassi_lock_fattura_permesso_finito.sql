begin;
set local lock_timeout='3s';
set local statement_timeout='60s';
-- Capability limitata: acquisisce un lock, non modifica/esponde alcun dato.
-- L'INSERT/DELETE economico resta nelle RPC invoker e sotto le policy native.
do $guard$
declare p record;o oid;local_id text;target text;attribute text;a text[];e text[];r record;
 platform_postgres_acl boolean:=false;platform_postgres oid;
begin
 select proowner into o from pg_proc where oid='public.registra_incasso_importato_idempotente(uuid,uuid,uuid,numeric,date,text)'::regprocedure;
 local_id:='public.annulla_pagamento_importata(uuid)'::regprocedure::oid::text;
 if not exists(select 1 from pg_roles where oid=o and(rolsuper or rolbypassrls))or exists(select 1 from pg_roles c where rolname in('anon','authenticated','service_role')and(c.oid=o or pg_has_role(c.oid,o,'MEMBER')))then raise exception 'EIC_INCASSO_LOCK_GUARD attribute=owner_privileges';end if;
 select technical_role.oid into platform_postgres from pg_roles technical_role where technical_role.rolname='postgres'
  and(technical_role.rolsuper or technical_role.rolbypassrls)
  and not exists(select 1 from pg_roles client where client.rolname in('anon','authenticated','service_role')
   and(client.oid=technical_role.oid or pg_has_role(client.oid,technical_role.oid,'MEMBER')));
 select exists(select 1 from pg_roles owner_role
  join pg_default_acl d on d.defaclrole=owner_role.oid and d.defaclobjtype='f' and d.defaclnamespace='public'::regnamespace
  cross join lateral aclexplode(d.defaclacl)a
  where owner_role.oid=o and owner_role.rolname='supabase_admin'
   and owner_role.rolsuper and owner_role.rolbypassrls
   and a.grantee=platform_postgres and a.grantor=o
   and a.privilege_type='EXECUTE' and not a.is_grantable)
 into platform_postgres_acl;
 for r in select * from(values
 ('public.registra_incasso_importato_idempotente(uuid,uuid,uuid,numeric,date,text)','e35d65fcec7bd690d66d557b56cd20ae','245ffb777727402b82407a1518841ad7',true,false),
 ('private.scadenza_incasso_comando(uuid,numeric,text,date,text,text,uuid)','8fdc4e54c0f23aa1c3bcf224a29ddd0e','671ae5725335b5ac330f577ee9f0affa',true,false),
 ('private.scadenza_annulla_incasso_comando(uuid)','823dbc09ddaf20ac5a12bf98acdc726c','9ac22597e84cd06108b1b646746fbd8e',true,false),
 ('private.commercial_rls_rpc_1044690(uuid)','9e34041fe25c4a8b04fe18bed74f83af','03950dbbfe2323e6c7ab9578d92570f9',true,true))v(sig,before_hash,after_hash,client,service)loop
 target:=replace(r.sig,'rpc_1044690(','rpc_'||local_id||'(');
 select * into p from pg_proc where oid=to_regprocedure(target);
 e:=array['@owner:EXECUTE:false'];if r.client then e:=array_append(e,'authenticated:EXECUTE:false');end if;if r.service then e:=array_append(e,'service_role:EXECUTE:false');end if;
 if platform_postgres_acl and exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))x where x.grantee=platform_postgres and x.grantor=o and x.privilege_type='EXECUTE'and not x.is_grantable)then e:=array_append(e,'postgres:EXECUTE:false');end if;
 select array_agg(v order by v collate "C")into e from unnest(e)v;
 select array_agg(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text order by(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text)collate "C")into a from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))x left join pg_roles g on g.oid=x.grantee;
 attribute:=case when p.oid is null then 'missing'when md5(p.prosrc)not in(r.before_hash,r.after_hash)and not(r.sig='private.commercial_rls_rpc_1044690(uuid)'and md5(p.prosrc)in('a7e74f3c31fafd0338c1854e764af106','76522fe28cdb081aff6eb42e43879879'))then 'body'
 when p.prosecdef is not false then 'security_mode'when p.proowner<>o then 'owner'
 when p.proconfig is distinct from(case when r.sig like 'private.commercial_rls_rpc_%'then array['search_path=public']else array['search_path=""']end)::text[]then 'search_path'
 when a is distinct from e or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))x where x.grantor<>o)then 'acl'end;
 if attribute is not null then raise exception 'EIC_INCASSO_LOCK_GUARD signature=% attribute=% normalized_md5=%',target,attribute,coalesce(md5(p.prosrc),repeat('0',32));end if;
 end loop;
 select * into p from pg_proc where oid=to_regprocedure('private.incasso_importato_blocca_fattura(uuid,uuid)');
 if found then
 e:=array['@owner:EXECUTE:false','authenticated:EXECUTE:false'];
 if platform_postgres_acl and exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))x where x.grantee=platform_postgres and x.grantor=o and x.privilege_type='EXECUTE'and not x.is_grantable)then e:=array_append(e,'postgres:EXECUTE:false');end if;
 select array_agg(v order by v collate "C")into e from unnest(e)v;
 select array_agg(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text order by(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text)collate "C")into a from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))x left join pg_roles g on g.oid=x.grantee;
 if md5(p.prosrc)<>'efd7222b9a671d82a0a34a73ff9a427b'or p.prosecdef is not true or p.proowner<>o or p.prorettype<>'void'::regtype or p.proconfig is distinct from array['search_path=""']::text[] or a is distinct from e or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))x where x.grantor<>o)then raise exception 'EIC_INCASSO_LOCK_GUARD signature=private.incasso_importato_blocca_fattura(uuid,uuid) attribute=capability normalized_md5=%',md5(p.prosrc);end if;
 end if;
end $guard$;
create or replace function private.incasso_importato_blocca_fattura(p_company uuid,p_invoice uuid)
returns void language plpgsql security definer set search_path='' as $f$
begin
 if auth.uid()is null or p_company is null or p_invoice is null
 or public.user_can_access_company(p_company)is not true or public.puo_incassare_fatture(p_company)is not true
 or public.utente_sola_lettura(p_company)is not false or public.utente_bloccato()is not false
 or public.utente_e_cliente_esterno()is not false
 or public.commercial_document_access(p_company,'invoices',p_invoice,'view')is not true then raise exception 'Accesso negato'using errcode='42501';end if;
 perform 1 from public.invoices where id=p_invoice and company_id=p_company and deleted_at is null for update;
 if not found then raise exception 'Fattura non disponibile'using errcode='42501';end if;
 -- Una revoca durante l'attesa non viene conservata nel contesto del lock.
 if auth.uid()is null or public.user_can_access_company(p_company)is not true or public.puo_incassare_fatture(p_company)is not true
 or public.utente_sola_lettura(p_company)is not false or public.utente_bloccato()is not false
 or public.utente_e_cliente_esterno()is not false
 or public.commercial_document_access(p_company,'invoices',p_invoice,'view')is not true then raise exception 'Accesso negato'using errcode='42501';end if;
end $f$;
revoke all on function private.incasso_importato_blocca_fattura(uuid,uuid)from public,anon,authenticated,service_role;
grant execute on function private.incasso_importato_blocca_fattura(uuid,uuid)to authenticated;
do $owner$declare o text;begin select pg_get_userbyid(proowner)into o from pg_proc where oid='public.registra_incasso_importato_idempotente(uuid,uuid,uuid,numeric,date,text)'::regprocedure;execute format('alter function private.incasso_importato_blocca_fattura(uuid,uuid)owner to %I',o);end $owner$;
do $patch$declare target text;d text;local_id text;begin
 local_id:='public.annulla_pagamento_importata(uuid)'::regprocedure::oid::text;
 target:=replace('public.registra_incasso_importato_idempotente(uuid,uuid,uuid,numeric,date,text)','rpc_1044690(','rpc_'||local_id||'(');
 if(select md5(prosrc)from pg_proc where oid=target::regprocedure)='e35d65fcec7bd690d66d557b56cd20ae'then
 d:=pg_get_functiondef(target::regprocedure);execute replace(d,$old$ select * into fattura from public.invoices i where i.id=p_invoice and i.company_id=p_company and i.deleted_at is null for update;$old$,$new$ perform private.incasso_importato_blocca_fattura(p_company,p_invoice);
 select * into fattura from public.invoices i where i.id=p_invoice and i.company_id=p_company and i.deleted_at is null;$new$);end if;
 target:=replace('private.scadenza_incasso_comando(uuid,numeric,text,date,text,text,uuid)','rpc_1044690(','rpc_'||local_id||'(');
 if(select md5(prosrc)from pg_proc where oid=target::regprocedure)='8fdc4e54c0f23aa1c3bcf224a29ddd0e'then
 d:=pg_get_functiondef(target::regprocedure);execute replace(d,$old$ perform 1 from public.invoices where id=i.id and company_id=s.company_id for update;
 if not found then raise exception 'Fattura non disponibile'using errcode='42501';end if;$old$,$new$ perform private.incasso_importato_blocca_fattura(s.company_id,i.id);$new$);end if;
 target:=replace('private.scadenza_annulla_incasso_comando(uuid)','rpc_1044690(','rpc_'||local_id||'(');
 if(select md5(prosrc)from pg_proc where oid=target::regprocedure)='823dbc09ddaf20ac5a12bf98acdc726c'then
 d:=pg_get_functiondef(target::regprocedure);execute replace(d,$old$ perform 1 from public.invoices where id=s.invoice_id and company_id=s.company_id for update;$old$,$new$ perform private.incasso_importato_blocca_fattura(s.company_id,s.invoice_id);$new$);end if;
 target:=replace('private.commercial_rls_rpc_1044690(uuid)','rpc_1044690(','rpc_'||local_id||'(');
 if(select md5(prosrc)from pg_proc where oid=target::regprocedure)in('9e34041fe25c4a8b04fe18bed74f83af','a7e74f3c31fafd0338c1854e764af106')then
 d:=pg_get_functiondef(target::regprocedure);execute replace(d,$old$  PERFORM 1 FROM public.invoices WHERE id=v_invoice AND company_id=v_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Fattura non disponibile'USING ERRCODE='42501';END IF;$old$,$new$  PERFORM private.incasso_importato_blocca_fattura(v_company,v_invoice);$new$);end if;
end $patch$;
do $guard$
declare p record;o oid;local_id text;target text;attribute text;a text[];e text[];r record;
 platform_postgres_acl boolean:=false;platform_postgres oid;
begin
 select proowner into o from pg_proc where oid='public.registra_incasso_importato_idempotente(uuid,uuid,uuid,numeric,date,text)'::regprocedure;
 local_id:='public.annulla_pagamento_importata(uuid)'::regprocedure::oid::text;
 if not exists(select 1 from pg_roles where oid=o and(rolsuper or rolbypassrls))or exists(select 1 from pg_roles c where rolname in('anon','authenticated','service_role')and(c.oid=o or pg_has_role(c.oid,o,'MEMBER')))then raise exception 'EIC_INCASSO_LOCK_GUARD attribute=owner_privileges';end if;
 select technical_role.oid into platform_postgres from pg_roles technical_role where technical_role.rolname='postgres'
  and(technical_role.rolsuper or technical_role.rolbypassrls)
  and not exists(select 1 from pg_roles client where client.rolname in('anon','authenticated','service_role')
   and(client.oid=technical_role.oid or pg_has_role(client.oid,technical_role.oid,'MEMBER')));
 select exists(select 1 from pg_roles owner_role
  join pg_default_acl d on d.defaclrole=owner_role.oid and d.defaclobjtype='f' and d.defaclnamespace='public'::regnamespace
  cross join lateral aclexplode(d.defaclacl)a
  where owner_role.oid=o and owner_role.rolname='supabase_admin'
   and owner_role.rolsuper and owner_role.rolbypassrls
   and a.grantee=platform_postgres and a.grantor=o
   and a.privilege_type='EXECUTE' and not a.is_grantable)
 into platform_postgres_acl;
 for r in select * from(values
 ('public.registra_incasso_importato_idempotente(uuid,uuid,uuid,numeric,date,text)','245ffb777727402b82407a1518841ad7','245ffb777727402b82407a1518841ad7',true,false),
 ('private.scadenza_incasso_comando(uuid,numeric,text,date,text,text,uuid)','671ae5725335b5ac330f577ee9f0affa','671ae5725335b5ac330f577ee9f0affa',true,false),
 ('private.scadenza_annulla_incasso_comando(uuid)','9ac22597e84cd06108b1b646746fbd8e','9ac22597e84cd06108b1b646746fbd8e',true,false),
 ('private.commercial_rls_rpc_1044690(uuid)','03950dbbfe2323e6c7ab9578d92570f9','03950dbbfe2323e6c7ab9578d92570f9',true,true))v(sig,before_hash,after_hash,client,service)loop
 target:=replace(r.sig,'rpc_1044690(','rpc_'||local_id||'(');
 select * into p from pg_proc where oid=to_regprocedure(target);
 e:=array['@owner:EXECUTE:false'];if r.client then e:=array_append(e,'authenticated:EXECUTE:false');end if;if r.service then e:=array_append(e,'service_role:EXECUTE:false');end if;
 if platform_postgres_acl and exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))x where x.grantee=platform_postgres and x.grantor=o and x.privilege_type='EXECUTE'and not x.is_grantable)then e:=array_append(e,'postgres:EXECUTE:false');end if;
 select array_agg(v order by v collate "C")into e from unnest(e)v;
 select array_agg(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text order by(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text)collate "C")into a from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))x left join pg_roles g on g.oid=x.grantee;
 attribute:=case when p.oid is null then 'missing'when md5(p.prosrc)not in(r.before_hash,r.after_hash)and not(r.sig='private.commercial_rls_rpc_1044690(uuid)'and md5(p.prosrc)='76522fe28cdb081aff6eb42e43879879')then 'body'
 when p.prosecdef is not false then 'security_mode'when p.proowner<>o then 'owner'
 when p.proconfig is distinct from(case when r.sig like 'private.commercial_rls_rpc_%'then array['search_path=public']else array['search_path=""']end)::text[]then 'search_path'
 when a is distinct from e or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))x where x.grantor<>o)then 'acl'end;
 if attribute is not null then raise exception 'EIC_INCASSO_LOCK_GUARD signature=% attribute=% normalized_md5=%',target,attribute,coalesce(md5(p.prosrc),repeat('0',32));end if;
 end loop;
 select * into p from pg_proc where oid=to_regprocedure('private.incasso_importato_blocca_fattura(uuid,uuid)');
 if found then
 e:=array['@owner:EXECUTE:false','authenticated:EXECUTE:false'];
 if platform_postgres_acl and exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))x where x.grantee=platform_postgres and x.grantor=o and x.privilege_type='EXECUTE'and not x.is_grantable)then e:=array_append(e,'postgres:EXECUTE:false');end if;
 select array_agg(v order by v collate "C")into e from unnest(e)v;
 select array_agg(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text order by(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text)collate "C")into a from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))x left join pg_roles g on g.oid=x.grantee;
 if md5(p.prosrc)<>'efd7222b9a671d82a0a34a73ff9a427b'or p.prosecdef is not true or p.proowner<>o or p.prorettype<>'void'::regtype or p.proconfig is distinct from array['search_path=""']::text[] or a is distinct from e or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))x where x.grantor<>o)then raise exception 'EIC_INCASSO_LOCK_GUARD signature=private.incasso_importato_blocca_fattura(uuid,uuid) attribute=capability normalized_md5=%',md5(p.prosrc);end if;
 end if;
end $guard$;
notify pgrst,'reload schema';
commit;
