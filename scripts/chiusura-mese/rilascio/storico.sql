-- Solo da storico.py, con due aziende fittizie e trigger sospesi per il caricamento.
insert into public.f24_entries(id,company_id,anno,mese,tributo_code,tributo_descrizione,importo,stato,data_scadenza,data_pagamento,note)
select gen_random_uuid(),id,2025,3,'1001','Modello precedente',100,'pagato','2025-04-16','2025-04-14','Nota storica senza origine'
from public.companies where id::text like 'af310000-%';

insert into public.prima_nota_entries(id,company_id,entry_date,direction,description,amount,f24_id)
select gen_random_uuid(),company_id,'2025-04-14','uscita','Vecchia registrazione',100,id
from public.f24_entries where company_id='af310000-0000-4000-a000-000000000001';
insert into public.bank_reconciliations(company_id,transaction_id,prima_nota_id,matched_amount,ripartita,payment_source)
select p.company_id,t.id,p.id,100,true,'{"tipo":"prova"}'::jsonb
from public.prima_nota_entries p join public.bank_transactions t on t.company_id=p.company_id
where p.f24_id is not null and t.reference='LAB-300';
update public.bank_transactions set reconciliation_status='reconciled' where id in
(select transaction_id from public.bank_reconciliations);
update public.companies set contabilita_generale_attiva=true;
set local session_replication_role=origin;
create temp table storico(tab text primary key, n bigint, impronta text);
create function pg_temp.controlla(salva boolean) returns void language plpgsql as $$
declare t text; righe bigint; firma text;
begin
 foreach t in array array['bank_transactions','bank_reconciliations','invoices','prima_nota_entries','f24_entries','tesoreria_esiti'] loop
  execute format('select count(*),md5(string_agg(md5((to_jsonb(x)-''origine_prima_nota'')::text),'''' order by md5((to_jsonb(x)-''origine_prima_nota'')::text))) from public.%I x',t) into righe,firma;
  if righe=0 then raise exception 'Campione assente %',t; end if;
  if salva then insert into storico values(t,righe,firma);
  elsif not exists(select from storico where tab=t and n=righe and impronta=firma) then
    raise exception 'Storico diverso %',t;
  end if;
 end loop;
end $$;
select pg_temp.controlla(true);
select tab,n from storico order by tab;
-- MIGRAZIONE
select pg_temp.controlla(false);
do $$begin
 if exists(select from public.f24_entries where origine_prima_nota is not null) then raise exception 'Origine retroattiva';end if;
 if exists(select from private.tes_verifiche) then raise exception 'Attestazione retroattiva';end if;
end $$;
-- Una registrazione nuova e una bozza devono sopravvivere al ritorno.
insert into private.tes_bozze(azienda,operatore,movimento,revisione,residuo,scelte)
select company_id,'af310000-0000-4000-a000-000000000010',id,1,100,'[]'
from public.bank_transactions where external_transaction_id='LAB-44';
set local request.headers='{"x-azienda-scheda":"af310000-0000-4000-a000-000000000001"}';
set local request.jwt.claim.role='authenticated';
set local request.jwt.claim.sub='af310000-0000-4000-a000-000000000010';
set local request.jwt.claims='{"sub":"af310000-0000-4000-a000-000000000010","role":"authenticated"}';
insert into public.f24_entries(id,company_id,anno,mese,tributo_code,tributo_descrizione,importo,stato,data_scadenza,note)
values('af310000-0000-4000-a000-000000000077','af310000-0000-4000-a000-000000000001',2025,4,'1001','Nuovo',55,'da_pagare','2025-05-16','Modello di laboratorio');
insert into public.prima_nota_entries(id,company_id,entry_date,direction,description,amount,f24_id)
values('af310000-0000-4000-a000-000000000078','af310000-0000-4000-a000-000000000001','2025-05-14','uscita','Nuovo',55,'af310000-0000-4000-a000-000000000077');
truncate storico;
select pg_temp.controlla(true);
-- RIPRISTINO
select pg_temp.controlla(false);
do $$begin
 if to_regprocedure('public.tes_quadro(uuid,boolean)') is not null or
 exists(select from pg_trigger where tgname in ('zz_tes_guardia_v3','tes_rivedi_v3')) then raise exception 'Ritorno incompleto';end if;
end $$;
-- MIGRAZIONE
-- MIGRAZIONE
select pg_temp.controlla(false);
do $$begin
 if (select count(*) from private.tes_bozze)<>1 or (select count(*) from private.f24_eventi)<>1
 or not exists(select from public.f24_entries where stato='pagato' and origine_prima_nota='af310000-0000-4000-a000-000000000078')
 or (select count(*) from public.f24_entries where stato='pagato' and origine_prima_nota is null)<>2
 then raise exception 'Perdita di provenienza o archivio';end if;
end $$;
rollback;
select 'OK storico, ritorno, riapplicazione e idempotenza';
