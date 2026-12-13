-- Regressione transazionale sullo schema completo: dati esclusivamente inventati.
begin;
set local statement_timeout='30s';
set local session_replication_role=replica;
insert into public.companies(id,name,email,status,payment_method,billing_mode) values
('d3130000-0000-4000-a000-000000000001','Collaudo letture puntuali','puntuali@example.invalid','active','comped','native'),
('d3130000-0000-4000-a000-000000000002','Altra azienda sintetica','altra@example.invalid','active','comped','native');
insert into auth.users(id,email) select ('83130000-0000-4000-a000-'||lpad(i::text,12,'0'))::uuid,'puntuali-'||i||'@example.invalid' from generate_series(1,4) i;
insert into public.profiles(id,company_id,first_name,last_name,email)
select id,case when right(id::text,1)='4' then 'd3130000-0000-4000-a000-000000000002'::uuid else 'd3130000-0000-4000-a000-000000000001'::uuid end,'Utente','Sintetico',email
from auth.users where id::text like '83130000-%';
insert into public.user_roles(user_id,role) select id,case when right(id::text,1) in ('1','4') then 'company_admin'::public.app_role else 'company_staff'::public.app_role end
from public.profiles where id::text like '83130000-%';
insert into public.staff_permissions(user_id,company_id,permessi_dettagliati,can_view_orders,can_view_order_amounts)
select id,company_id,true,true,right(id::text,1)='2' from public.profiles where id::text like '83130000-%' and right(id::text,1) in ('2','3');
-- Una pipeline riservata attiva il ramo resource-aware anche per lo staff.
insert into public.marketing_pipelines(id,company_id,name) values(md5('puntuali:private-pipeline')::uuid,'d3130000-0000-4000-a000-000000000001','Pipeline sintetica riservata');
insert into public.commercial_resource_policies(company_id,resource_type,resource_id,mode) values('d3130000-0000-4000-a000-000000000001','pipeline',md5('puntuali:private-pipeline')::uuid,'admin');
insert into public.orders(id,company_id,description,order_code,total_amount,vat_rate,order_type,valorizzazione,payment_type,financing_amount,financing_cost,financing_cost_mode,commercial_pipeline_id)
select md5('puntuali:order:'||i)::uuid,'d3130000-0000-4000-a000-000000000001','Commessa sintetica '||i,'PUNT-'||i,100,case when i=2 then 22 else 0 end,
case when i in (3,5,6) then 'appaltatore_lavoro' else 'cliente' end,case when i in (3,5,6) then 'a_misura' end,
case when i=2 then 'financing' else 'standard' end,case when i=2 then 100 else 0 end,case when i=2 then 5 else 0 end,case when i=2 then 'trattenuto' end,case when i=7 then md5('puntuali:private-pipeline')::uuid end
from generate_series(1,8) i;
insert into public.orders(id,company_id,description,total_amount,vat_rate) values(md5('puntuali:foreign')::uuid,'d3130000-0000-4000-a000-000000000002','Commessa di altra azienda',100,0);
insert into public.documenti_fiscali(id,company_id,ordine_id,tipo,numero,numero_progressivo,anno,data_emissione,stato,totale_documento,totale_da_pagare,importo_pagato)
select md5('puntuali:doc:'||i)::uuid,'d3130000-0000-4000-a000-000000000001',case when i<>5 then md5('puntuali:order:'||i)::uuid end,'fattura','PUNT-F-'||i,i,2026,'2026-12-01','emessa',case when i=5 then 200 else 100 end,case when i=5 then 200 else 100 end,0 from generate_series(1,8) i where i<>6;
insert into public.fattura_ordine(company_id,fattura_id,ordine_id)
select 'd3130000-0000-4000-a000-000000000001',md5('puntuali:doc:5')::uuid,md5('puntuali:order:'||i)::uuid from generate_series(5,6) i;
insert into private.fattura_commessa_quote(company_id,fattura_id,ordine_id,importo)
select 'd3130000-0000-4000-a000-000000000001',md5('puntuali:doc:5')::uuid,md5('puntuali:order:'||i)::uuid,100 from generate_series(5,6) i;
insert into private.fattura_commessa_ripartizioni(company_id,fattura_id) values('d3130000-0000-4000-a000-000000000001',md5('puntuali:doc:5')::uuid);
-- Nota di credito sulla quarta commessa: il netto deve rimanere80.
insert into public.documenti_fiscali(id,company_id,ordine_id,tipo,numero,numero_progressivo,anno,data_emissione,stato,totale_documento,totale_da_pagare,importo_pagato,documento_correlato_id)
values(md5('puntuali:credit')::uuid,'d3130000-0000-4000-a000-000000000001',md5('puntuali:order:4')::uuid,'nota_credito','PUNT-NC',99,2026,'2026-12-02','emessa',20,20,0,md5('puntuali:doc:4')::uuid);
insert into public.order_installments(id,order_id,position,label,type,amount,is_paid,expected_date,documento_fiscale_id,documento_quota_lorda,documento_quota_offset)
select md5('puntuali:rate:'||i)::uuid,md5('puntuali:order:'||i)::uuid,1,'Rata sintetica',case when i=2 then 'financing' else 'balance' end,100,false,'2026-01-01',case when i not in (5,6) then md5('puntuali:doc:'||i)::uuid end,case when i=4 then 100 end,case when i=4 then 0 end from generate_series(1,8) i;
insert into public.unita_immobiliari(id,company_id,order_id,sigla,stato_vendita)
select md5('puntuali:unit:'||i)::uuid,'d3130000-0000-4000-a000-000000000001',md5('puntuali:order:'||i)::uuid,'UNIT-'||i,'rogitata' from generate_series(1,8) i where i not in (3,5,6);
insert into private.fattura_collisioni_candidati(archivio,id,company_id,numero,anno,tipo,stato,cestino)
select 'documenti_fiscali',id,company_id,numero,anno,tipo,stato,false from public.documenti_fiscali where company_id='d3130000-0000-4000-a000-000000000001';
insert into private.fattura_collisioni_bucket(company_id,numero)
select company_id,numero from public.documenti_fiscali where company_id='d3130000-0000-4000-a000-000000000001';
set local session_replication_role=origin;
set local request.jwt.claims='{"sub":"83130000-0000-4000-a000-000000000001","role":"authenticated"}';
set local request.jwt.claim.sub='83130000-0000-4000-a000-000000000001';

-- Incasso vero nel clone, attribuito alla prima quota di una fattura condivisa.
set local role authenticated;
select public.registra_incasso_quote_commesse('d3130000-0000-4000-a000-000000000001',md5('puntuali:doc:5')::uuid,md5('puntuali:receipt')::uuid,100,'contanti','2026-12-02',null,null,
 jsonb_build_array(jsonb_build_object('ordine_id',md5('puntuali:order:5')::uuid,'centesimi',10000)));
reset role;

-- Il riferimento è ancora il lettore aziendale originale, non la nuova formula.
create temp table puntuali_importi_attesi as select * from public.rate_importi('d3130000-0000-4000-a000-000000000001');
create temp table puntuali_incassi_attesi as select * from public.rate_incassi('d3130000-0000-4000-a000-000000000001');
create temp table puntuali_residui_attesi as select * from public.rate_da_incassare('d3130000-0000-4000-a000-000000000001');
grant select on puntuali_importi_attesi,puntuali_incassi_attesi,puntuali_residui_attesi to authenticated;

do $equivalenza$
declare o uuid; a jsonb;b jsonb;
begin
 for o in select id from public.orders where company_id='d3130000-0000-4000-a000-000000000001' loop
  if exists((select * from private.rate_importi_puntuali('d3130000-0000-4000-a000-000000000001',o) except all select * from puntuali_importi_attesi where order_id=o)
    union all (select * from puntuali_importi_attesi where order_id=o except all select * from private.rate_importi_puntuali('d3130000-0000-4000-a000-000000000001',o))) then raise exception 'Importi differenti';end if;
  if exists((select * from private.rate_incassi_puntuali('d3130000-0000-4000-a000-000000000001',o) except all select * from puntuali_incassi_attesi where order_id=o)
    union all (select * from puntuali_incassi_attesi where order_id=o except all select * from private.rate_incassi_puntuali('d3130000-0000-4000-a000-000000000001',o))) then raise exception 'Incassi differenti';end if;
  if exists((select * from private.rate_da_incassare_puntuali('d3130000-0000-4000-a000-000000000001',o) except all select * from puntuali_residui_attesi where order_id=o)
    union all (select * from puntuali_residui_attesi where order_id=o except all select * from private.rate_da_incassare_puntuali('d3130000-0000-4000-a000-000000000001',o))) then raise exception 'Residui differenti';end if;
 end loop;
 if (select residuo from private.commessa_rate_riepilogo_puntuale('d3130000-0000-4000-a000-000000000001',md5('puntuali:order:4')::uuid)) is distinct from 80 then raise exception 'Nota di credito conteggiata due volte';end if;
 if (select incassato from private.commessa_rate_riepilogo_puntuale('d3130000-0000-4000-a000-000000000001',md5('puntuali:order:5')::uuid)) is distinct from 100
  or (select incassato from private.commessa_rate_riepilogo_puntuale('d3130000-0000-4000-a000-000000000001',md5('puntuali:order:6')::uuid)) is distinct from 0 then raise exception 'Movimenti della fattura condivisa riassegnati';end if;
 if has_function_privilege('authenticated','private.rate_importi_puntuali(uuid,uuid)','execute') or has_function_privilege('authenticated','private.rate_incassi_puntuali(uuid,uuid)','execute')
  or has_function_privilege('authenticated','private.rate_da_incassare_puntuali(uuid,uuid)','execute') or has_function_privilege('authenticated','private.commessa_documenti_credito_puntuale(uuid,uuid)','execute') then raise exception 'Proiezione interna esposta';end if;
 if has_function_privilege('anon','private.commessa_rate_riepilogo_puntuale(uuid,uuid)','execute') then raise exception 'Ingresso anonimo esposto';end if;
 raise notice 'PASS equivalenza bidirezionale di24proiezioni, nota di credito e ACL';
end $equivalenza$;

set local role authenticated;
do $utente$
begin
 if (public.commessa_incassi_unita(md5('puntuali:order:1')::uuid)->>'residuo')::numeric is distinct from 100 then raise exception 'RPC autentica non coerente';end if;
 begin
  perform private.commessa_rate_riepilogo_puntuale('d3130000-0000-4000-a000-000000000002',md5('puntuali:foreign')::uuid);
  raise exception 'Altra azienda ammessa';
 exception when insufficient_privilege then null;end;
 begin
  perform private.commessa_rate_riepilogo_puntuale('d3130000-0000-4000-a000-000000000002',md5('puntuali:order:1')::uuid);
  raise exception 'Azienda e risorsa discordanti ammesse';
 exception when insufficient_privilege then null;end;
end $utente$;
reset role;

-- Staff autorizzato e staff senza importi: stesso accesso alla commessa, diritti diversi.
set local request.jwt.claims='{"sub":"83130000-0000-4000-a000-000000000002","role":"authenticated"}';
set local request.jwt.claim.sub='83130000-0000-4000-a000-000000000002';
set local role authenticated;
do $$begin
 if (select residuo from private.commessa_rate_riepilogo_puntuale('d3130000-0000-4000-a000-000000000001',md5('puntuali:order:1')::uuid)) is distinct from 100 then raise exception 'Staff autorizzato bloccato';end if;
 if (public.commessa_incassi_unita(md5('puntuali:order:1')::uuid)->>'residuo')::numeric is distinct from 100 then raise exception 'Ramo RLS della RPC non coerente';end if;
 begin
  perform private.commessa_rate_riepilogo_puntuale('d3130000-0000-4000-a000-000000000001',md5('puntuali:order:7')::uuid);
  raise exception 'Commessa commerciale riservata ammessa';
 exception when insufficient_privilege then null;end;
end$$;
reset role;
set local request.jwt.claims='{"sub":"83130000-0000-4000-a000-000000000003","role":"authenticated"}';
set local request.jwt.claim.sub='83130000-0000-4000-a000-000000000003';
set local role authenticated;
do $$begin
 begin
  perform private.commessa_rate_riepilogo_puntuale('d3130000-0000-4000-a000-000000000001',md5('puntuali:order:1')::uuid);
  raise exception 'Staff senza importi ammesso';
 exception when insufficient_privilege then null;end;
end$$;
reset role;
set local request.jwt.claims='{"role":"anon"}';
set local request.jwt.claim.sub='';
set local role anon;
do $$begin
 begin
  perform private.commessa_rate_riepilogo_puntuale('d3130000-0000-4000-a000-000000000001',md5('puntuali:order:1')::uuid);
  raise exception 'Anonimo ammesso';
 exception when insufficient_privilege then null;end;
end$$;
reset role;
do $$begin raise notice 'PASS RPC reale, staff autorizzato, dinieghi importi/azienda/anonimo';end$$;
rollback;
