begin;
set local lock_timeout='3s';set local statement_timeout='60s';set local search_path=pg_catalog,public;
-- Existing INVOKER entrypoint and native scope/ACL retained. No data changes.
do $guard$
declare p record;owner_oid oid;actual text[];expected text[];attribute text;platform_postgres oid;platform_postgres_acl boolean:=false;
begin
 select proowner into owner_oid from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;
 if not exists(select 1 from pg_roles where oid=owner_oid and(rolsuper or rolbypassrls))or exists(select 1 from pg_roles client where rolname in('anon','authenticated','service_role')and(client.oid=owner_oid or pg_has_role(client.oid,owner_oid,'MEMBER')))then raise exception 'EIC_SCADENZE_OPERATIVE_FONTI_GUARD signature=public.scadenzario_fonti(uuid) attribute=owner_privileges';end if;
 select prosrc,prosecdef,proacl,proowner,proconfig into p from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;
 expected:=array['@owner:EXECUTE:false','authenticated:EXECUTE:false','service_role:EXECUTE:false'];
 -- Solo il grant tecnico ereditato dai default ACL ufficiali public.
 select technical_role.oid into platform_postgres from pg_roles technical_role where technical_role.rolname='postgres'
  and(technical_role.rolsuper or technical_role.rolbypassrls)
  and not exists(select 1 from pg_roles client where client.rolname in('anon','authenticated','service_role')
   and(client.oid=technical_role.oid or pg_has_role(client.oid,technical_role.oid,'MEMBER')));
 select exists(select 1 from pg_roles owner_role
  join pg_default_acl d on d.defaclrole=owner_role.oid and d.defaclobjtype='f' and d.defaclnamespace='public'::regnamespace
  cross join lateral aclexplode(d.defaclacl)a
  where owner_role.oid=owner_oid and owner_role.rolname='supabase_admin' and owner_role.rolsuper and owner_role.rolbypassrls
   and a.grantee=platform_postgres and a.grantor=owner_oid and not a.is_grantable and a.privilege_type='EXECUTE')into platform_postgres_acl;
 if platform_postgres_acl and exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a where a.grantee=platform_postgres)then
  expected:=array_append(expected,'postgres:EXECUTE:false');
  select array_agg(x order by x collate "C")into expected from unnest(expected)x;
 end if;
 select array_agg(case when a.grantee=owner_oid then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||a.privilege_type||':'||a.is_grantable::text order by(case when a.grantee=owner_oid then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||a.privilege_type||':'||a.is_grantable::text)collate "C")into actual from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a left join pg_roles g on g.oid=a.grantee;
 attribute:=case when md5(p.prosrc)not in('5a43a466a36d0f345200db0061c284d3','8ab7e254a5ab712ef8229a7cd63b3e96','1722b27e4fc459d6d508717ac7ab3c1c','52265ab5998333436d1ebe69af68ff86')then 'body'when p.prosecdef is distinct from false then 'security_mode'when p.proconfig is distinct from array['search_path=public, pg_temp']::text[]then 'search_path'when actual is distinct from expected or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a where a.grantor<>owner_oid)then 'acl'end;
 if attribute is not null then raise exception 'EIC_SCADENZE_OPERATIVE_FONTI_GUARD signature=public.scadenzario_fonti(uuid) attribute=% body_md5=%',attribute,md5(p.prosrc);end if;
end $guard$;
do $patch$declare d text;body text;begin
 select prosrc into body from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;
 if md5(body)in('1722b27e4fc459d6d508717ac7ab3c1c','52265ab5998333436d1ebe69af68ff86')then return;end if;
 d:=pg_get_functiondef('public.scadenzario_fonti(uuid)'::regprocedure);
 d:=replace(d,$before$    where s.company_id = p_company_id and not s.piano_nc_da_verificare;

  -- A partial credit note does not prove a distribution across an incomplete plan.
  -- Preserve the canonical invoice residual once, without inventing a due date.
  return query
  select built.* from public.documenti_fiscali_elenco_con_importate i
  cross join lateral jsonb_populate_record(null::public.scadenze,jsonb_build_object(
    'id',md5('scadenzario:fattura_importata:verificare:'||i.company_id::text||':'||i.id::text)::uuid,
    'company_id',i.company_id,'invoice_id',i.id,'tipo','incasso_cliente','direction','entrata',
    'description','Fattura '||coalesce(i.numero,'')||' – piano scadenze da verificare',
    'amount',i.totale_da_pagare,'paid_amount',i.importo_pagato,
    'status',case when i.importo_pagato>=i.totale_da_pagare then 'pagata'when i.importo_pagato>0 then 'parziale'else 'da_pagare'end,
    'due_date',null,'is_auto_generated',true,'auto_source','fonte_fattura_importata',
    'created_at',i.created_at,'updated_at',i.updated_at))built
  where i.company_id=p_company_id and i.origine='importata'and exists(
    select 1 from public.scadenze_incassi_canonici s where s.company_id=i.company_id and s.invoice_id=i.id and s.piano_nc_da_verificare);
$before$,$after$    where s.company_id = p_company_id and not s.piano_nc_da_verificare;

  -- Native Scadenzario permission is sufficient for the finite financial hints.
  -- No raw invoice SELECT or invoice header is needed for this review source.
  if exists(select 1 from public.scadenze_saldi_operativi s where s.company_id=p_company_id and s.piano_nc_da_verificare
    group by s.invoice_id having s.invoice_id is null or count(s.fattura_netto_canonico)<>count(*)or count(s.fattura_incassato_canonico)<>count(*)
      or min(s.fattura_netto_canonico)<>max(s.fattura_netto_canonico)or min(s.fattura_incassato_canonico)<>max(s.fattura_incassato_canonico)
      or min(s.fattura_netto_canonico)<0 or min(s.fattura_incassato_canonico)<0)then
    raise exception 'Saldo scadenze non disponibile'using errcode='42501';end if;
  return query
  with source as materialized(
    select s.company_id,s.invoice_id,min(s.description)description,
      max(s.fattura_netto_canonico)netto,max(s.fattura_incassato_canonico)incassato,
      min(s.created_at)created_at,max(s.updated_at)updated_at
    from public.scadenze_saldi_operativi s
    where s.company_id=p_company_id and s.piano_nc_da_verificare and s.invoice_id is not null
      and s.fattura_netto_canonico is not null and s.fattura_incassato_canonico is not null
    group by s.company_id,s.invoice_id
    having min(s.fattura_netto_canonico)=max(s.fattura_netto_canonico)
      and min(s.fattura_incassato_canonico)=max(s.fattura_incassato_canonico)
  )
  select built.* from source s
  cross join lateral jsonb_populate_record(null::public.scadenze,jsonb_build_object(
    'id',md5('scadenzario:fattura_importata:verificare:'||s.company_id::text||':'||s.invoice_id::text)::uuid,
    'company_id',s.company_id,'invoice_id',s.invoice_id,'tipo','incasso_cliente','direction','entrata',
    'description',coalesce(s.description,'Fattura')||' – piano scadenze da verificare',
    'amount',s.netto,'paid_amount',s.incassato,
    'status',case when s.incassato>=s.netto then 'pagata'when s.incassato>0 then 'parziale'else 'da_pagare'end,
    'due_date',null,'is_auto_generated',true,'auto_source','fonte_fattura_importata',
    'created_at',s.created_at,'updated_at',s.updated_at))built;
$after$);
 d:=replace(d,'public.scadenze_incassi_canonici','public.scadenze_saldi_operativi');
 execute d;
 if(select md5(prosrc)from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure)not in('1722b27e4fc459d6d508717ac7ab3c1c','52265ab5998333436d1ebe69af68ff86')then raise exception 'EIC_SCADENZE_OPERATIVE_FONTI_GUARD patch';end if;
end $patch$;
notify pgrst,'reload schema';commit;
