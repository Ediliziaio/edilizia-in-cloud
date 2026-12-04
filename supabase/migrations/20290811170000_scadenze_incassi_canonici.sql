begin;
set local lock_timeout='3s';
set local statement_timeout='60s';
set local search_path=pg_catalog,public;
-- Sola lettura: delta non speculare, allocato una volta alle rate fisiche.
do $guard$
declare p record;owner_oid oid;actual text[];expected text[];attribute text;platform_postgres oid;platform_postgres_acl boolean:=false;
begin
 select proowner into owner_oid from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;
 if not exists(select 1 from pg_roles where oid=owner_oid and(rolsuper or rolbypassrls))or exists(select 1 from pg_roles client where rolname in('anon','authenticated','service_role')and(client.oid=owner_oid or pg_has_role(client.oid,owner_oid,'MEMBER')))then raise exception 'EIC_SCADENZE_PROJECTION_GUARD signature=public.scadenzario_fonti(uuid) attribute=owner_privileges';end if;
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
 attribute:=case when md5(p.prosrc)not in('25068778ae4ae182cd9d53e610b44a79','bd8eb92b28131927294efd1793fa32f1','8de9ba6a0a05ddc87e212e752bb2d4c0','b03d3c04f51bf6b6358351db139533d2','5a43a466a36d0f345200db0061c284d3','8ab7e254a5ab712ef8229a7cd63b3e96')then 'body'when p.prosecdef is distinct from false then 'security_mode'when p.proconfig is distinct from array['search_path=public, pg_temp']::text[]then 'search_path'when actual is distinct from expected or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a where a.grantor<>owner_oid)then 'acl'end;
 if attribute is not null then raise exception 'EIC_SCADENZE_PROJECTION_GUARD signature=public.scadenzario_fonti(uuid) attribute=% body_md5=%',attribute,md5(p.prosrc);end if;
end $guard$;
do $view_guard$
declare v record;owner_oid oid;actual text[];expected text[];attribute text;platform_postgres oid;platform_postgres_acl boolean:=false;
begin
 select proowner into owner_oid from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;
 select pg_get_viewdef(c.oid,true)definition,c.reloptions,c.relacl,c.relowner into v from pg_class c where c.oid=to_regclass('public.scadenze_incassi_canonici');
 if not found then return;end if;
 select array_agg(role||':'||priv||':false'order by(role||':'||priv||':false')collate "C")into expected from(
 select '@owner'::text role,priv from(values('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('REFERENCES'),('TRIGGER'),('MAINTAIN'))p(priv)
 union all select 'authenticated','SELECT' union all select 'service_role','SELECT')e;
 -- Solo il grant tecnico ereditato dai default ACL ufficiali public.
 select technical_role.oid into platform_postgres from pg_roles technical_role where technical_role.rolname='postgres'
  and(technical_role.rolsuper or technical_role.rolbypassrls)
  and not exists(select 1 from pg_roles client where client.rolname in('anon','authenticated','service_role')
   and(client.oid=technical_role.oid or pg_has_role(client.oid,technical_role.oid,'MEMBER')));
 select exists(select 1 from pg_roles owner_role
  join pg_default_acl d on d.defaclrole=owner_role.oid and d.defaclobjtype='r' and d.defaclnamespace='public'::regnamespace
  cross join lateral aclexplode(d.defaclacl)a
  where owner_role.oid=owner_oid and owner_role.rolname='supabase_admin' and owner_role.rolsuper and owner_role.rolbypassrls
   and a.grantee=platform_postgres and a.grantor=owner_oid group by d.oid having array_agg(a.privilege_type order by a.privilege_type collate "C")=array['DELETE','INSERT','MAINTAIN','REFERENCES','SELECT','TRIGGER','TRUNCATE','UPDATE']::text[] and bool_and(not a.is_grantable and a.grantor=owner_oid))into platform_postgres_acl;
 if platform_postgres_acl and exists(select 1 from aclexplode(coalesce(v.relacl,acldefault('r',v.relowner)))a where a.grantee=platform_postgres)then
  select array_agg(x order by x collate "C")into expected from(select unnest(expected)x union all select 'postgres:'||priv||':false'from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'])priv)q;
 end if;
 select array_agg(case when a.grantee=owner_oid then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||a.privilege_type||':'||a.is_grantable::text order by(case when a.grantee=owner_oid then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||a.privilege_type||':'||a.is_grantable::text)collate "C")into actual from aclexplode(coalesce(v.relacl,acldefault('r',v.relowner)))a left join pg_roles g on g.oid=a.grantee;
 attribute:=case when md5(v.definition)<>'ab52e7d1096d186e15fca1ca8514a7ed'then 'body'when v.relowner<>owner_oid then 'owner'when v.reloptions is distinct from array['security_invoker=true']::text[]then 'security_mode'when actual is distinct from expected or exists(select 1 from aclexplode(coalesce(v.relacl,acldefault('r',v.relowner)))a where a.grantor<>owner_oid)then 'acl'end;
 if attribute is not null then raise exception 'EIC_SCADENZE_PROJECTION_VIEW_GUARD signature=public.scadenze_incassi_canonici attribute=% body_md5=%',attribute,md5(v.definition);end if;
end $view_guard$;
create or replace view public.scadenze_incassi_canonici with(security_invoker=true)as
with rate as materialized (
 select s.id,s.company_id,s.invoice_id,s.amount,s.paid_amount,s.status,s.due_date,s.rata_numero,
        i.importo_pagato,i.pagato_at,
        greatest(0,s.amount-coalesce(s.paid_amount,0)) capacita
 from public.scadenze s join public.documenti_fiscali_elenco_con_importate i
   on i.id=s.invoice_id and i.company_id=s.company_id and i.origine='importata'
 where s.direction='entrata' and s.status<>'annullata' and i.deleted_at is null
   and i.tipo not in('nota_credito','proforma') and i.stato not in('bozza','annullata','stornata')
   and not(i.stato='pagata' and i.totale_da_pagare-i.importo_pagato>0.005)
   and not exists(select 1 from public.documenti_fiscali n where n.id=s.invoice_id and n.company_id=s.company_id and n.deleted_at is null)
), allocazione as (
 select r.*,sum(coalesce(r.paid_amount,0))over(partition by r.company_id,r.invoice_id) gia_pagato,
 coalesce(sum(r.capacita)over(partition by r.company_id,r.invoice_id order by r.due_date nulls last,r.rata_numero nulls last,r.id rows between unbounded preceding and 1 preceding),0) precedente
 from rate r
), quote as (
 select a.id,a.pagato_at,round(coalesce(a.paid_amount,0)+least(a.capacita,greatest(0,a.importo_pagato-a.gia_pagato-a.precedente)),2) pagato
 from allocazione a
)
 , note_parziali as materialized (
 select i.id,i.company_id,least(i.totale_documento,greatest(0,i.totale_documento-i.totale_da_pagare)) riduzione
 from public.documenti_fiscali_elenco_con_importate i
 where i.origine='importata' and i.deleted_at is null and i.tipo not in('nota_credito','proforma')
 and i.stato not in('bozza','annullata','stornata') and i.totale_documento>0 and i.totale_da_pagare>0
 and i.totale_documento-i.totale_da_pagare>0.005
 and not exists(select 1 from public.documenti_fiscali n where n.id=i.id and n.company_id=i.company_id and n.deleted_at is null)
 and abs((select sum(s.amount)from public.scadenze s where s.company_id=i.company_id and s.invoice_id=i.id and s.direction='entrata'and s.status<>'annullata')-i.totale_documento)<=0.005
), piani_da_verificare as materialized (
 select i.id,i.company_id from public.documenti_fiscali_elenco_con_importate i
 where i.origine='importata' and i.deleted_at is null and i.tipo not in('nota_credito','proforma')
 and i.stato not in('bozza','annullata','stornata','pagata')and i.totale_documento>0 and i.totale_da_pagare>0
 and i.totale_documento-i.totale_da_pagare>0.005
 and exists(select 1 from public.scadenze s where s.company_id=i.company_id and s.invoice_id=i.id and s.direction='entrata'and s.status<>'annullata')
 and abs((select sum(s.amount)from public.scadenze s where s.company_id=i.company_id and s.invoice_id=i.id and s.direction='entrata'and s.status<>'annullata')-i.totale_documento)>0.005
 and not exists(select 1 from public.documenti_fiscali n where n.id=i.id and n.company_id=i.company_id and n.deleted_at is null)
), rate_note as (
 select s.id,s.amount,n.riduzione,least(s.amount,coalesce(q.pagato,s.paid_amount,0)) paid_cap,
 greatest(0,s.amount-coalesce(q.pagato,s.paid_amount,0)) unpaid_cap,
 sum(greatest(0,s.amount-coalesce(q.pagato,s.paid_amount,0)))over(partition by s.company_id,s.invoice_id)unpaid_total,
 coalesce(sum(greatest(0,s.amount-coalesce(q.pagato,s.paid_amount,0)))over(partition by s.company_id,s.invoice_id order by s.due_date desc nulls first,s.rata_numero desc nulls first,s.id desc rows between unbounded preceding and 1 preceding),0)successive,
 coalesce(sum(least(s.amount,coalesce(q.pagato,s.paid_amount,0)))over(partition by s.company_id,s.invoice_id order by s.due_date desc nulls first,s.rata_numero desc nulls first,s.id desc rows between unbounded preceding and 1 preceding),0)paid_successive
 from public.scadenze s join note_parziali n on n.company_id=s.company_id and n.id=s.invoice_id
 left join quote q on q.id=s.id
 where s.direction='entrata'and s.status<>'annullata'
), importi_netti as (
 select r.id,round(greatest(0,r.amount
 -least(r.unpaid_cap,greatest(0,r.riduzione-r.successive))
 -least(r.paid_cap,greatest(0,r.riduzione-r.unpaid_total-r.paid_successive))),2)amount from rate_note r
), chiuse_da_nota as (
 select i.id,i.company_id from public.documenti_fiscali_elenco_con_importate i
 where i.origine='importata' and i.deleted_at is null and i.stato='stornata'
 and i.tipo not in('nota_credito','proforma') and i.totale_documento>0 and i.totale_da_pagare<=0
 and not exists(select 1 from public.documenti_fiscali n where n.id=i.id and n.company_id=i.company_id and n.deleted_at is null)
)
select projected.*,coalesce(review.id is not null and s.direction='entrata'and s.status<>'annullata',false) piano_nc_da_verificare,(net.id is not null) credit_note_applied from public.scadenze s left join quote q on q.id=s.id
left join importi_netti net on net.id=s.id
left join piani_da_verificare review on review.company_id=s.company_id and review.id=s.invoice_id
left join chiuse_da_nota c on c.id=s.invoice_id and c.company_id=s.company_id
cross join lateral jsonb_populate_record(null::public.scadenze,to_jsonb(s)||case
 when c.id is not null and s.direction='entrata' then jsonb_build_object('status','annullata')
 when q.id is not null or net.id is not null then
 jsonb_build_object('amount',coalesce(net.amount,s.amount),'paid_amount',coalesce(q.pagato,s.paid_amount),
 'status',case when coalesce(net.amount,s.amount)<=0 then case when coalesce(q.pagato,s.paid_amount,0)>0 then 'pagata'else 'annullata'end when coalesce(q.pagato,s.paid_amount,0)>=coalesce(net.amount,s.amount)then 'pagata' when coalesce(q.pagato,s.paid_amount,0)>0 then 'parziale' when s.status='pagata' then 'da_pagare' else s.status end,
 'paid_date',case when q.pagato>coalesce(s.paid_amount,0) then coalesce((q.pagato_at at time zone 'Europe/Rome')::date,s.paid_date)else s.paid_date end)
 else '{}'::jsonb end)projected;
do $owner$declare o oid;begin select proowner into o from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;execute format('alter view public.scadenze_incassi_canonici owner to %I',pg_get_userbyid(o));end $owner$;
revoke all on public.scadenze_incassi_canonici from public,anon,authenticated,service_role;
grant select on public.scadenze_incassi_canonici to authenticated,service_role;
do $view_guard$
declare v record;owner_oid oid;actual text[];expected text[];attribute text;platform_postgres oid;platform_postgres_acl boolean:=false;
begin
 select proowner into owner_oid from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;
 select pg_get_viewdef(c.oid,true)definition,c.reloptions,c.relacl,c.relowner into v from pg_class c where c.oid=to_regclass('public.scadenze_incassi_canonici');
 if not found then return;end if;
 select array_agg(role||':'||priv||':false'order by(role||':'||priv||':false')collate "C")into expected from(
 select '@owner'::text role,priv from(values('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('REFERENCES'),('TRIGGER'),('MAINTAIN'))p(priv)
 union all select 'authenticated','SELECT' union all select 'service_role','SELECT')e;
 -- Solo il grant tecnico ereditato dai default ACL ufficiali public.
 select technical_role.oid into platform_postgres from pg_roles technical_role where technical_role.rolname='postgres'
  and(technical_role.rolsuper or technical_role.rolbypassrls)
  and not exists(select 1 from pg_roles client where client.rolname in('anon','authenticated','service_role')
   and(client.oid=technical_role.oid or pg_has_role(client.oid,technical_role.oid,'MEMBER')));
 select exists(select 1 from pg_roles owner_role
  join pg_default_acl d on d.defaclrole=owner_role.oid and d.defaclobjtype='r' and d.defaclnamespace='public'::regnamespace
  cross join lateral aclexplode(d.defaclacl)a
  where owner_role.oid=owner_oid and owner_role.rolname='supabase_admin' and owner_role.rolsuper and owner_role.rolbypassrls
   and a.grantee=platform_postgres and a.grantor=owner_oid group by d.oid having array_agg(a.privilege_type order by a.privilege_type collate "C")=array['DELETE','INSERT','MAINTAIN','REFERENCES','SELECT','TRIGGER','TRUNCATE','UPDATE']::text[] and bool_and(not a.is_grantable and a.grantor=owner_oid))into platform_postgres_acl;
 if platform_postgres_acl and exists(select 1 from aclexplode(coalesce(v.relacl,acldefault('r',v.relowner)))a where a.grantee=platform_postgres)then
  select array_agg(x order by x collate "C")into expected from(select unnest(expected)x union all select 'postgres:'||priv||':false'from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'])priv)q;
 end if;
 select array_agg(case when a.grantee=owner_oid then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||a.privilege_type||':'||a.is_grantable::text order by(case when a.grantee=owner_oid then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||a.privilege_type||':'||a.is_grantable::text)collate "C")into actual from aclexplode(coalesce(v.relacl,acldefault('r',v.relowner)))a left join pg_roles g on g.oid=a.grantee;
 attribute:=case when md5(v.definition)<>'ab52e7d1096d186e15fca1ca8514a7ed'then 'body'when v.relowner<>owner_oid then 'owner'when v.reloptions is distinct from array['security_invoker=true']::text[]then 'security_mode'when actual is distinct from expected or exists(select 1 from aclexplode(coalesce(v.relacl,acldefault('r',v.relowner)))a where a.grantor<>owner_oid)then 'acl'end;
 if attribute is not null then raise exception 'EIC_SCADENZE_PROJECTION_VIEW_GUARD signature=public.scadenze_incassi_canonici attribute=% body_md5=%',attribute,md5(v.definition);end if;
end $view_guard$;

do $patch$declare d text;begin if(select md5(prosrc)from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure)in('5a43a466a36d0f345200db0061c284d3','8ab7e254a5ab712ef8229a7cd63b3e96')then return;end if;d:=pg_get_functiondef('public.scadenzario_fonti(uuid)'::regprocedure);d:=replace(d,$from$    from public.scadenze s
    cross join lateral$from$,$to$    from public.scadenze_incassi_canonici s
    cross join lateral$to$);d:=replace(d,$first$    where s.company_id = p_company_id;
$first$,$virtual$    where s.company_id = p_company_id and not s.piano_nc_da_verificare;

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
$virtual$);execute d;end $patch$;
notify pgrst,'reload schema';
commit;
