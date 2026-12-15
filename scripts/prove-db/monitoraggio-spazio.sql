-- Solo sulla fixture eic-history offline, mai su un progetto collegato.
\set ON_ERROR_STOP on
begin;
set local statement_timeout='45s';
set local session_replication_role=replica;
insert into public.companies(id,name,email,status,payment_method,billing_mode,storage_override_mb)
select md5('spazio-'||n)::uuid,'Spazio QA '||n,n||'@example.invalid','active','comped','native',1 from generate_series(1,2)n;
insert into auth.users(id,email) select md5('monitor-'||n)::uuid,'monitor'||n||'@example.invalid' from generate_series(1,2)n;
insert into public.profiles(id,company_id,first_name,last_name,email)
select md5('monitor-'||n)::uuid,md5('spazio-'||n)::uuid,'QA','Spazio','monitor'||n||'@example.invalid' from generate_series(1,2)n;
insert into public.user_roles(user_id,role) values(md5('monitor-1')::uuid,'company_admin'),(md5('monitor-2')::uuid,'super_admin');
insert into public.company_modulo_preferenze(company_id,modulo_slug,visibile) values(md5('spazio-1')::uuid,'area:sport',true);
insert into storage.objects(bucket_id,name,metadata)
select 'email-attachments',md5('spazio-'||azienda)::uuid::text||'/segreto-'||n,jsonb_build_object('size',500000,'eTag',md5('uguale'))
from (values(1,1),(1,2),(2,1)) as v(azienda,n);
insert into storage.objects(bucket_id,name,metadata) values ('company-exports',md5('spazio-1')::uuid::text||'/2026-12-01/indice.json','{"size":200}');
set local session_replication_role=origin;
select private.misura_spazio();
select private.misura_spazio();
do $$
begin
  if has_table_privilege('authenticated','private.spazio_giornaliero','select')
    or has_function_privilege('authenticated','private.misura_spazio()','execute')
    or has_function_privilege('anon','public.admin_monitoraggio_spazio()','execute')
    then raise exception 'permessi eccessivi'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub',md5('monitor-1')::uuid::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',auth.uid(),'role','authenticated')::text,true);
do $$ begin
  perform public.admin_monitoraggio_spazio();
  raise exception 'lettura consentita a non admin';
exception when insufficient_privilege then null;
end $$;
select set_config('request.jwt.claim.sub',md5('monitor-2')::uuid::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',auth.uid(),'role','authenticated')::text,true);
do $$
declare report jsonb:=public.admin_monitoraggio_spazio(); a jsonb; b jsonb;
begin
  select x into strict a from jsonb_array_elements(report->'aziende') x where x->>'azienda'='Spazio QA 1';
  select x into strict b from jsonb_array_elements(report->'aziende') x where x->>'azienda'='Spazio QA 2';
  if not (a @> '{"spazio":1000000,"backup":200,"simili":500000,"quota":1048576}' and
    b @> '{"spazio":500000,"backup":0,"simili":0}') or report::text like '%segreto-%'
    then raise exception 'errore attribuzione o dati grezzi'; end if;
  if (select count(*) from jsonb_array_elements(report->'serie') x where x->>'giorno'=(now() at time zone 'Europe/Rome')::date::text)<>1 then raise exception 'snapshot duplicato'; end if;
end $$;
reset role;
do $$
declare cid uuid:=md5('spazio-1')::uuid; prova jsonb; pid uuid; tab text; orig jsonb; copia jsonb;
begin
  prova:=public.admin_ripristino_prova_apri(cid,cid::text||'/2026-12-01/indice.json',array['company_modulo_preferenze'],2,1);
  pid:=(prova->>'prova_id')::uuid;
  foreach tab in array array['companies','company_modulo_preferenze'] loop
    execute format('select jsonb_agg(to_jsonb(r)) from public.%I r where %I=$1',tab,case when tab='companies' then 'id' else 'company_id' end) into orig using cid;
    perform public.admin_ripristino_prova_versa(pid,tab,jsonb_build_object('righe',orig));
    execute format('select jsonb_agg(to_jsonb(r)) from %I.%I r',prova->>'schema',tab) into copia;
    if orig is null or copia is distinct from orig then raise exception 'ripristino non conforme per %',tab; end if;
  end loop;
  perform public.admin_ripristino_prova_chiudi(pid);
end $$;
rollback;
select 'OK spazio, quote, ruoli, idempotenza, isolamento e ripristino';
