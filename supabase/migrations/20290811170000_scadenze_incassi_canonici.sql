begin;
set local lock_timeout='3s';
set local statement_timeout='60s';
set local search_path=pg_catalog,public;
-- Sola lettura: delta non speculare, allocato una volta alle rate fisiche.
do $guard$
declare p record;owner_oid oid;actual text[];expected text[];attribute text;
begin
 select proowner into owner_oid from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;
 if not exists(select 1 from pg_roles where oid=owner_oid and(rolsuper or rolbypassrls))or exists(select 1 from pg_roles client where rolname in('anon','authenticated','service_role')and(client.oid=owner_oid or pg_has_role(client.oid,owner_oid,'MEMBER')))then raise exception 'EIC_SCADENZE_PROJECTION_GUARD attribute=owner_privileges';end if;
 select prosrc,prosecdef,proacl,proowner,proconfig into p from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;
 expected:=array['@owner:EXECUTE:false','authenticated:EXECUTE:false','service_role:EXECUTE:false'];
 select array_agg(case when a.grantee=owner_oid then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||a.privilege_type||':'||a.is_grantable::text order by(case when a.grantee=owner_oid then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||a.privilege_type||':'||a.is_grantable::text)collate "C")into actual from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a left join pg_roles g on g.oid=a.grantee;
 attribute:=case when md5(p.prosrc)not in('25068778ae4ae182cd9d53e610b44a79','bd8eb92b28131927294efd1793fa32f1')then 'body'when p.prosecdef is distinct from false then 'security_mode'when p.proconfig is distinct from array['search_path=public, pg_temp']::text[]then 'search_path'when actual is distinct from expected or exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner)))a where a.grantor<>owner_oid)then 'acl'end;
 if attribute is not null then raise exception 'EIC_SCADENZE_PROJECTION_GUARD attribute=%',attribute;end if;
end $guard$;
do $view_guard$
declare v record;owner_oid oid;actual text[];expected text[];attribute text;
begin
 select proowner into owner_oid from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;
 select pg_get_viewdef(c.oid,true)definition,c.reloptions,c.relacl,c.relowner into v from pg_class c where c.oid=to_regclass('public.scadenze_incassi_canonici');
 if not found then return;end if;
 select array_agg(role||':'||priv||':false'order by(role||':'||priv||':false')collate "C")into expected from(
 select '@owner'::text role,priv from(values('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('REFERENCES'),('TRIGGER'),('MAINTAIN'))p(priv)
 union all select 'authenticated','SELECT' union all select 'service_role','SELECT')e;
 select array_agg(case when a.grantee=owner_oid then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||a.privilege_type||':'||a.is_grantable::text order by(case when a.grantee=owner_oid then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||a.privilege_type||':'||a.is_grantable::text)collate "C")into actual from aclexplode(coalesce(v.relacl,acldefault('r',v.relowner)))a left join pg_roles g on g.oid=a.grantee;
 attribute:=case when md5(v.definition)<>'3898255669419bd1121fd40897c927cd'then 'body'when v.relowner<>owner_oid then 'owner'when v.reloptions is distinct from array['security_invoker=true']::text[]then 'security_mode'when actual is distinct from expected or exists(select 1 from aclexplode(coalesce(v.relacl,acldefault('r',v.relowner)))a where a.grantor<>owner_oid)then 'acl'end;
 if attribute is not null then raise exception 'EIC_SCADENZE_PROJECTION_VIEW_GUARD attribute=%',attribute;end if;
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
 , chiuse_da_nota as (
 select i.id,i.company_id from public.documenti_fiscali_elenco_con_importate i
 where i.origine='importata' and i.deleted_at is null and i.stato='stornata'
 and i.tipo not in('nota_credito','proforma') and i.totale_documento>0 and i.totale_da_pagare<=0
 and not exists(select 1 from public.documenti_fiscali n where n.id=i.id and n.company_id=i.company_id and n.deleted_at is null)
)
select projected.* from public.scadenze s left join quote q on q.id=s.id
left join chiuse_da_nota c on c.id=s.invoice_id and c.company_id=s.company_id
cross join lateral jsonb_populate_record(null::public.scadenze,to_jsonb(s)||case
 when c.id is not null and s.direction='entrata' then jsonb_build_object('status','annullata')
 when q.id is not null then
 jsonb_build_object('paid_amount',q.pagato,
 'status',case when q.pagato>=s.amount and s.amount>0 then 'pagata' when q.pagato>0 then 'parziale' when s.status='pagata' then 'da_pagare' else s.status end,
 'paid_date',case when q.pagato>coalesce(s.paid_amount,0) then coalesce((q.pagato_at at time zone 'Europe/Rome')::date,s.paid_date)else s.paid_date end)
 else '{}'::jsonb end)projected;
do $owner$declare o oid;begin select proowner into o from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;execute format('alter view public.scadenze_incassi_canonici owner to %I',pg_get_userbyid(o));end $owner$;
revoke all on public.scadenze_incassi_canonici from public,anon,authenticated,service_role;
grant select on public.scadenze_incassi_canonici to authenticated,service_role;
do $view_guard$
declare v record;owner_oid oid;actual text[];expected text[];attribute text;
begin
 select proowner into owner_oid from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;
 select pg_get_viewdef(c.oid,true)definition,c.reloptions,c.relacl,c.relowner into v from pg_class c where c.oid=to_regclass('public.scadenze_incassi_canonici');
 if not found then return;end if;
 select array_agg(role||':'||priv||':false'order by(role||':'||priv||':false')collate "C")into expected from(
 select '@owner'::text role,priv from(values('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('REFERENCES'),('TRIGGER'),('MAINTAIN'))p(priv)
 union all select 'authenticated','SELECT' union all select 'service_role','SELECT')e;
 select array_agg(case when a.grantee=owner_oid then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||a.privilege_type||':'||a.is_grantable::text order by(case when a.grantee=owner_oid then '@owner'else coalesce(g.rolname,'PUBLIC')end||':'||a.privilege_type||':'||a.is_grantable::text)collate "C")into actual from aclexplode(coalesce(v.relacl,acldefault('r',v.relowner)))a left join pg_roles g on g.oid=a.grantee;
 attribute:=case when md5(v.definition)<>'3898255669419bd1121fd40897c927cd'then 'body'when v.relowner<>owner_oid then 'owner'when v.reloptions is distinct from array['security_invoker=true']::text[]then 'security_mode'when actual is distinct from expected or exists(select 1 from aclexplode(coalesce(v.relacl,acldefault('r',v.relowner)))a where a.grantor<>owner_oid)then 'acl'end;
 if attribute is not null then raise exception 'EIC_SCADENZE_PROJECTION_VIEW_GUARD attribute=%',attribute;end if;
end $view_guard$;

do $patch$declare d text;begin if(select md5(prosrc)from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure)='bd8eb92b28131927294efd1793fa32f1'then return;end if;d:=pg_get_functiondef('public.scadenzario_fonti(uuid)'::regprocedure);d:=replace(d,'    from public.scadenze s
    cross join lateral','    from public.scadenze_incassi_canonici s
    cross join lateral');execute d;end $patch$;
notify pgrst,'reload schema';
commit;
