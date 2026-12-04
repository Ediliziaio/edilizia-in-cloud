begin;
set local lock_timeout='3s';
set local statement_timeout='60s';
-- Solo il canceller finito: dispatcher/privacy/ACL rimangono identici.
do $guard$
declare p record;o oid;platform_postgres_acl boolean:=false;platform_postgres oid;local_id text;target text;src text;attribute text;a text[];e text[];r record;
begin
 select oid::text,proowner into local_id,o from pg_proc where oid='public.annulla_pagamento_importata(uuid)'::regprocedure;
 if not exists(select 1 from pg_roles where oid=o and(rolsuper or rolbypassrls))or exists(select 1 from pg_roles c where rolname in('anon','authenticated','service_role')and(c.oid=o or pg_has_role(c.oid,o,'MEMBER')))then raise exception 'EIC_INCASSO_CANCEL_GUARD attribute=owner_privileges';end if;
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
 ('public.annulla_pagamento_importata(uuid)','05cd2ec64ee8ff07a3fb8845da7dc152','05cd2ec64ee8ff07a3fb8845da7dc152',false,true,true),
 ('public.commercial_guard_rpc_1044690(uuid)','517e0f0052170b57561c6760c9b68219','517e0f0052170b57561c6760c9b68219',true,true,true),
 ('private.commercial_raw_rpc_1044690(uuid)','3257000e471af3eddce7d78f10f1e08b','9e34041fe25c4a8b04fe18bed74f83af',true,false,false),
 ('private.commercial_rls_rpc_1044690(uuid)','3257000e471af3eddce7d78f10f1e08b','9e34041fe25c4a8b04fe18bed74f83af',false,true,false))v(sig,before_hash,after_hash,definer,client,empty_path)loop
 target:=replace(r.sig,'rpc_1044690(','rpc_'||local_id||'(');
 select * into p from pg_proc where oid=to_regprocedure(target);src:=replace(p.prosrc,'rpc_'||local_id||'(','rpc_1044690(');
 e:=array['@owner:EXECUTE:false'];if r.client then e:=e||array['authenticated:EXECUTE:false','service_role:EXECUTE:false'];end if;
 if platform_postgres_acl and exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))x where x.grantee=platform_postgres and x.grantor=o and x.privilege_type='EXECUTE'and not x.is_grantable)then e:=array_append(e,'postgres:EXECUTE:false');end if;
 select array_agg(v order by v collate "C")into e from unnest(e)v;
 select array_agg(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text order by(case when x.grantee=o then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||x.privilege_type||':'||x.is_grantable::text)collate "C")into a from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))x left join pg_roles g on g.oid=x.grantee;
 attribute:=case when p.oid is null then 'missing'
 when md5(src)not in(r.before_hash,r.after_hash)and not(r.sig in('private.commercial_raw_rpc_1044690(uuid)','private.commercial_rls_rpc_1044690(uuid)')and md5(src)in('a2318862a117879abf39ec2e4523138f','a7e74f3c31fafd0338c1854e764af106'))then 'body'
 when p.prosecdef is distinct from r.definer then 'security_mode'when p.proowner<>o then 'owner'
 when p.proconfig is distinct from(case when r.empty_path then array['search_path=""']else array['search_path=public']end)::text[]then 'search_path'
 when a is distinct from e or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))x where x.grantor<>o)then 'acl'end;
 if attribute is not null then raise exception 'EIC_INCASSO_CANCEL_GUARD signature=% attribute=% normalized_md5=%',target,attribute,coalesce(md5(src),repeat('0',32));end if;
 end loop;
end $guard$;
do $patch$
declare target text;local_id text;d text;mode text;
begin
 local_id:='public.annulla_pagamento_importata(uuid)'::regprocedure::oid::text;
 foreach mode in array array['raw','rls']loop
 target:='private.commercial_'||mode||'_rpc_'||local_id||'(uuid)';
 if(select md5(prosrc)from pg_proc where oid=target::regprocedure)in('9e34041fe25c4a8b04fe18bed74f83af','a7e74f3c31fafd0338c1854e764af106')then continue;end if;
 d:=pg_get_functiondef(target::regprocedure);
 d:=replace(d,'  v_tx uuid;',E'  v_tx uuid;\n  v_invoice uuid;\n  v_company uuid;');
 d:=replace(d,$old$  SELECT ip.id, ip.invoice_id, ip.company_id, ip.amount, ip.reference, i.external_provider
    INTO p
    FROM public.invoice_payments ip
    JOIN public.invoices i ON i.id = ip.invoice_id
   WHERE ip.id = p_payment_id
   FOR UPDATE OF ip;$old$,$new$  SELECT ip.id, ip.invoice_id, ip.company_id, ip.amount, ip.reference, i.external_provider
    INTO p
    FROM public.invoice_payments ip
    JOIN public.invoices i ON i.id = ip.invoice_id
   WHERE ip.id = p_payment_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pagamento non trovato' USING ERRCODE='P0002';END IF;
  IF auth.uid() IS NOT NULL AND (public.user_can_access_company(p.company_id)IS NOT TRUE
    OR public.puo_incassare_fatture(p.company_id)IS NOT TRUE)THEN
    RAISE EXCEPTION 'Non hai il permesso di annullare incassi.'USING ERRCODE='42501';END IF;
  v_invoice:=p.invoice_id;v_company:=p.company_id;
  -- Stesso ordine del ledger100, banca16 e annullo scadenza18.
  PERFORM 1 FROM public.invoices WHERE id=v_invoice AND company_id=v_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Fattura non disponibile'USING ERRCODE='42501';END IF;
  SELECT ip.id, ip.invoice_id, ip.company_id, ip.amount, ip.reference, i.external_provider
    INTO p
    FROM public.invoice_payments ip
    JOIN public.invoices i ON i.id = ip.invoice_id
   WHERE ip.id = p_payment_id AND ip.invoice_id=v_invoice AND ip.company_id=v_company
   FOR UPDATE OF ip;$new$);
 execute d;
 end loop;
end $patch$;
notify pgrst,'reload schema';
commit;
