-- Solo dati sintetici e rollback; esercita i due rami effettivi della lettura.
begin;
set local statement_timeout='30s';
set local session_replication_role=replica;
insert into public.companies(id,name,email,status,payment_method,billing_mode) values
('d3230000-0000-4000-a000-000000000001','Collaudo uscite','uscite@example.invalid','active','comped','native'),
('d3230000-0000-4000-a000-000000000002','Collaudo altra azienda','uscite-altra@example.invalid','active','comped','native');
insert into auth.users(id,email) select ('83230000-0000-4000-a000-'||lpad(i::text,12,'0'))::uuid,'uscite-'||i||'@example.invalid' from generate_series(1,4) i;
insert into public.profiles(id,company_id,first_name,last_name,email)
select id,case when right(id::text,1)='4' then 'd3230000-0000-4000-a000-000000000002'::uuid else 'd3230000-0000-4000-a000-000000000001'::uuid end,'Utente','Sintetico',email
from auth.users where id::text like '83230000-%';
insert into public.user_roles(user_id,role) select id,case when right(id::text,1) in ('1','4') then 'company_admin'::public.app_role else 'company_staff'::public.app_role end
from public.profiles where id::text like '83230000-%';
insert into public.staff_permissions(user_id,company_id,permessi_dettagliati,can_view_orders,can_view_costs,can_view_order_amounts)
select id,company_id,true,true,right(id::text,1)='2',false from public.profiles where id::text like '83230000-%' and right(id::text,1) in ('2','3');
insert into public.marketing_pipelines(id,company_id,name) values(md5('uscite:pipeline')::uuid,'d3230000-0000-4000-a000-000000000001','Pipeline riservata');
insert into public.commercial_resource_policies(company_id,resource_type,resource_id,mode) values('d3230000-0000-4000-a000-000000000001','pipeline',md5('uscite:pipeline')::uuid,'admin');
insert into public.orders(id,company_id,description,total_amount,vat_rate,commercial_pipeline_id)
select md5('uscite:order:'||i)::uuid,'d3230000-0000-4000-a000-000000000001','Commessa costi '||i,100,0,case when i=2 then md5('uscite:pipeline')::uuid end from generate_series(1,4) i;
insert into public.orders(id,company_id,description,total_amount,vat_rate) values(md5('uscite:foreign')::uuid,'d3230000-0000-4000-a000-000000000002','Commessa estranea',100,0);
insert into public.unita_immobiliari(id,company_id,order_id,sigla,stato_vendita) values(md5('uscite:unit')::uuid,'d3230000-0000-4000-a000-000000000001',md5('uscite:order:1')::uuid,'Unità con costi','rogitata');
insert into public.company_costs(id,company_id,order_id,name,amount,vat_rate,due_date,is_paid,paid_date) values
(md5('uscite:cost:1')::uuid,'d3230000-0000-4000-a000-000000000001',md5('uscite:order:1')::uuid,'Costo aperto',100,0,'2026-01-01',false,null),
(md5('uscite:cost:2')::uuid,'d3230000-0000-4000-a000-000000000001',md5('uscite:order:1')::uuid,'Costo pagato',40,0,'2026-01-01',true,'2026-01-01'),
(md5('uscite:cost:hidden')::uuid,'d3230000-0000-4000-a000-000000000001',md5('uscite:order:2')::uuid,'Costo riservato',999,0,'2026-01-01',false,null);
insert into public.company_costs(id,company_id,name,amount,vat_rate,due_date,is_paid,allocations) values
(md5('uscite:cost:split')::uuid,'d3230000-0000-4000-a000-000000000001','Costo ripartito',200,0,'2026-01-01',false,
 jsonb_build_array(jsonb_build_object('order_id',md5('uscite:order:1')::uuid::text,'pct',50),jsonb_build_object('order_id',md5('uscite:order:3')::uuid::text,'pct',50)));
set local session_replication_role=origin;
set local request.jwt.claims='{"sub":"83230000-0000-4000-a000-000000000001","role":"authenticated"}';
set local request.jwt.claim.sub='83230000-0000-4000-a000-000000000001';
create temp table uscite_attese(order_id uuid primary key,quadro jsonb);
grant select,insert on uscite_attese to authenticated;
set local role authenticated;
do $admin$
declare r record;expected jsonb;total numeric;
begin
 for r in select * from public.commesse_costi_da_pagare('d3230000-0000-4000-a000-000000000001',array(select md5('uscite:order:'||i)::uuid from generate_series(1,4) i)) loop
  expected:=public.commessa_quadro_pagamenti(r.order_id);
  insert into uscite_attese values(r.order_id,expected);
  -- Il vecchio ordinamento ha parità senza chiave finale: confrontare tutte
  -- le righe con molteplicità, senza attribuire significato all'ordine a pari data.
  if exists((select value from jsonb_array_elements(r.quadro->'uscite') except all select value from jsonb_array_elements(expected->'uscite'))
    union all (select value from jsonb_array_elements(expected->'uscite') except all select value from jsonb_array_elements(r.quadro->'uscite'))) then raise exception 'Valori delle uscite differenti';end if;
  if r.quadro->'incassi_unita'<>'null'::jsonb or r.quadro->'rate'<>'[]'::jsonb or r.quadro->'sal_cliente'<>'[]'::jsonb then raise exception 'Il lettore costi ricostruisce dati cliente';end if;
 end loop;
 select sum(greatest(0,(v->>'residuo')::numeric)) into total from public.commesse_costi_da_pagare('d3230000-0000-4000-a000-000000000001',array[md5('uscite:order:1')::uuid]) q
 cross join lateral jsonb_array_elements(q.quadro->'uscite') v where v->>'stato' in ('scaduto','da_pagare','parziale');
 if total is distinct from 200 then raise exception 'Somma costi aperti o ripartiti incoerente: %',total;end if;
 if (select count(*) from public.commesse_costi_da_pagare('d3230000-0000-4000-a000-000000000001',array[md5('uscite:order:1')::uuid,md5('uscite:order:1')::uuid]))<>1 then raise exception 'ID duplicati sommati due volte';end if;
 if exists(select from public.commesse_costi_da_pagare('d3230000-0000-4000-a000-000000000001','{}')) then raise exception 'Lotto vuoto non vuoto';end if;
 begin
  perform * from public.commesse_costi_da_pagare('d3230000-0000-4000-a000-000000000001',array_fill(md5('uscite:order:1')::uuid,array[101]));
  raise exception 'Lotto oltre il limite ammesso';
 exception when invalid_parameter_value then null;end;
 begin
  perform * from public.commesse_costi_da_pagare('d3230000-0000-4000-a000-000000000001',array[md5('uscite:foreign')::uuid]);
  raise exception 'ID di altra azienda ammesso';
 exception when insufficient_privilege then null;end;
end $admin$;
reset role;

-- Prova causale: un errore negli incassi non deve essere letto né nascosto.
create or replace function private.commessa_rate_riepilogo_puntuale(p_company uuid,p_ordine uuid)
returns table(incassato numeric,residuo numeric,scaduto numeric)
language plpgsql stable security definer set search_path='' as $$begin raise exception 'QA_INCASSI_NON_RICHIESTI';end$$;
set local role authenticated;
do $indipendente$
declare failed boolean:=false;
begin
 begin perform public.commessa_quadro_pagamenti(md5('uscite:order:1')::uuid);
 exception when others then if sqlerrm='QA_INCASSI_NON_RICHIESTI' then failed:=true;else raise;end if;end;
 if not failed then raise exception 'La controprova non ha attraversato il vecchio percorso';end if;
 if (select jsonb_array_length(quadro->'uscite') from public.commesse_costi_da_pagare('d3230000-0000-4000-a000-000000000001',array[md5('uscite:order:1')::uuid]))<>3 then raise exception 'Uscite non disponibili quando gli incassi falliscono';end if;
end $indipendente$;
reset role;

set local request.jwt.claims='{"sub":"83230000-0000-4000-a000-000000000002","role":"authenticated"}';
set local request.jwt.claim.sub='83230000-0000-4000-a000-000000000002';
set local role authenticated;
do $staff$
declare q jsonb;expected jsonb;
begin
 select quadro into strict q from public.commesse_costi_da_pagare('d3230000-0000-4000-a000-000000000001',array[md5('uscite:order:1')::uuid]);
 select quadro into strict expected from uscite_attese where order_id=md5('uscite:order:1')::uuid;
 if exists((select value from jsonb_array_elements(q->'uscite') except all select value from jsonb_array_elements(expected->'uscite'))
   union all (select value from jsonb_array_elements(expected->'uscite') except all select value from jsonb_array_elements(q->'uscite')))
   or jsonb_array_length(q->'uscite')<>3 then raise exception 'Ramo RLS o ruolo senza importi incoerente';end if;
 begin
  perform * from public.commesse_costi_da_pagare('d3230000-0000-4000-a000-000000000001',array[md5('uscite:order:2')::uuid]);
  raise exception 'Costi della commessa riservata esposti';
 exception when insufficient_privilege then null;end;
end $staff$;
reset role;
set local request.jwt.claims='{"sub":"83230000-0000-4000-a000-000000000003","role":"authenticated"}';
set local request.jwt.claim.sub='83230000-0000-4000-a000-000000000003';
set local role authenticated;
do $$begin
 begin
  perform * from public.commesse_costi_da_pagare('d3230000-0000-4000-a000-000000000001',array[md5('uscite:order:1')::uuid]);
  raise exception 'Staff senza costi ammesso';
 exception when insufficient_privilege then null;end;
end$$;
reset role;
set local request.jwt.claims='{"role":"anon"}';set local request.jwt.claim.sub='';set local role anon;
do $$begin
 begin
  perform * from public.commesse_costi_da_pagare('d3230000-0000-4000-a000-000000000001',array[md5('uscite:order:1')::uuid]);
  raise exception 'Costi anonimi ammessi';
 exception when insufficient_privilege then null;end;
end$$;
reset role;
do $$begin
 if has_function_privilege('authenticated','private.commessa_uscite_legacy(uuid)','execute') or has_function_privilege('anon','public.commesse_costi_da_pagare(uuid,uuid[])','execute') then raise exception 'Concessioni oltre il necessario';end if;
 if has_table_privilege('authenticated','public.orders','select') then raise exception 'Accesso grezzo agli ordini restituito ai client';end if;
 raise notice 'PASS costi identici, pagati esclusi, quote50/50, nessuna lettura incassi, RLS senza importi e dinieghi';
end$$;
rollback;
