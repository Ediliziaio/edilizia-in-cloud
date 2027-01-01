-- Solo ambiente di collaudo. Applicare dopo verifica.sql.
begin;
set local lock_timeout='3s';
create table if not exists private.tes_bozze(
 azienda uuid not null, operatore uuid not null, movimento uuid not null,
 revisione integer not null, residuo numeric not null, scelte jsonb not null,
 aggiornato timestamptz not null default now(), primary key(azienda,operatore,movimento));
create table if not exists private.tes_ultima_analisi(azienda uuid primary key,eseguita timestamptz not null);
revoke all on private.tes_ultima_analisi from public,anon,authenticated,service_role;
create table if not exists private.tes_controlli(
 azienda uuid not null,movimento uuid not null,codice text not null,
 aggiornato timestamptz not null default now(),primary key(azienda,movimento,codice));
revoke all on private.tes_bozze,private.tes_controlli from public,anon,authenticated,service_role;

create or replace function public.tes_bozza(p_company uuid,p_tx uuid,p_azione text,p_revision int,p_scelte jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d jsonb; b private.tes_bozze; s numeric;
begin
 perform private.bank_operativa_access(p_company,true);
 if auth.uid() is null or p_azione is null or p_azione not in ('leggi','salva','elimina') then raise exception 'Richiesta non valida';end if;
 d:=public.bank_movimento_dettaglio(p_company,p_tx);
 s:=(d#>>'{links,remaining}')::numeric;
 if s is null or s<=0 or p_revision is null or (d#>>'{links,revision}')::int is distinct from p_revision then
   raise exception 'Movimento cambiato. Aggiorna prima di riprendere la bozza.';end if;
 if p_azione='elimina' then
  delete from private.tes_bozze where azienda=p_company and operatore=auth.uid() and movimento=p_tx;
  return '[]';
 elsif p_azione='salva' then
  if jsonb_typeof(p_scelte) is distinct from 'array' or jsonb_array_length(p_scelte) not between 1 and 100 or
    length(p_scelte::text)>24000 or exists(select from jsonb_to_recordset(p_scelte) r(id uuid,tipo text,importo numeric)
     where id is null or tipo is null or tipo not in ('invoice','documento','ricevuta','rata_fornitore','scadenza','prova_fattura')
     or importo is null or importo<=0 or importo<>round(importo,2)) or
    (select sum(importo)>s or count(*)<>count(distinct (tipo,id)) from jsonb_to_recordset(p_scelte) r(id uuid,tipo text,importo numeric))
  then raise exception 'Controlla le quote della bozza';end if;
  insert into private.tes_bozze(azienda,operatore,movimento,revisione,residuo,scelte)
   select p_company,auth.uid(),p_tx,p_revision,s,jsonb_agg(to_jsonb(r)) from jsonb_to_recordset(p_scelte) r(id uuid,tipo text,importo numeric)
   on conflict(azienda,operatore,movimento) do update set revisione=excluded.revisione,residuo=excluded.residuo,scelte=excluded.scelte,aggiornato=now();
 end if;
 select * into b from private.tes_bozze where azienda=p_company and operatore=auth.uid() and movimento=p_tx and aggiornato>now()-interval '30 days';
 if not found then return '[]';end if;
 if b.revisione<>p_revision or b.residuo<>s then raise exception 'Bozza superata. Ricontrolla i documenti.';end if;
 return b.scelte;
end $$;

-- Solo i movimenti chiusi con documento partecipano al controllo delle quote mancanti.
create index if not exists tes_chiusi_con_documento_v1 on public.bank_transactions(company_id,id)
 where reconciliation_status='reconciled' and chiuso_senza_documento is null;

-- Aggregati e segnalazioni riservati al titolare. Mai rettificare movimenti o fatture.
create or replace function private.tes_esamina(az uuid) returns integer
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 perform pg_advisory_xact_lock(hashtextextended(az::text,61701));
 delete from private.tes_controlli where azienda=az;
 with attivi as materialized (
  select r.transaction_id tx,r.id,r.matched_amount quota,coalesce(r.invoice_id,r.documento_id) doc,r.fattura_ricevuta_id ricevuta,
   r.payment_source->>'tipo' origine,r.scadenza_id
  from public.bank_reconciliations r where r.company_id=az and r.unmatched_at is null
 ), tot as (select tx,sum(abs(quota)) usato from attivi group by tx),
 segnali as (
  select t.id tx,'oltre_movimento' codice from public.bank_transactions t join tot on tot.tx=t.id
    where t.company_id=az and tot.usato>abs(t.amount)
  union all select tx,'quota_ripetuta' from attivi where doc is not null and origine is distinct from 'prova'
    group by tx,doc having count(*)>1
  union all select a.tx,'documento_annullato' from attivi a join public.invoices i on i.company_id=az and i.id=a.doc
    where i.deleted_at is not null or i.status in ('cancelled','void','deleted','credited')
  union all select a.tx,'documento_annullato' from attivi a join public.documenti_fiscali f on f.company_id=az and f.id=a.doc
    where f.deleted_at is not null or f.stato::text in ('annullata','stornata')
  union all select a.tx,'documento_annullato' from attivi a join public.fatture_ricevute f on f.company_id=az and f.id=a.ricevuta
    where f.stato::text in ('annullata','scartata','rifiutata','eliminata')
  union all select a.tx,'oltre_fattura' from attivi a join public.invoices i on i.company_id=az and i.id=a.doc
    where i.paid_amount>i.total and i.total>0
  union all select a.tx,'verifica_assente' from attivi a where (a.doc is not null or a.ricevuta is not null)
    and a.origine is distinct from 'prova' and not exists(select from private.tes_verifiche v where v.company_id=az and v.collegamento=a.id)
  union all select a.tx,'prima_nota' from attivi a join public.bank_reconciliations r on r.id=a.id
    where r.prima_nota_id is not null and not exists(select from public.prima_nota_entries p where p.company_id=az and p.id=r.prima_nota_id)
  union all select a.tx,'scadenza' from attivi a join public.scadenze s on s.company_id=az and s.id=a.scadenza_id
    where s.paid_amount>s.amount and s.amount>0
  union all select a.tx,'commessa' from attivi a join public.invoices i on i.company_id=az and i.id=a.doc
    join (select fattura_id,sum(importo_associato) associato from public.fattura_ordine where company_id=az group by fattura_id) z on z.fattura_id=a.doc
    where z.associato>i.total and i.total>0
  union all select a.tx,'controparte' from attivi a join public.bank_transactions t on t.id=a.tx and t.company_id=az
    join public.invoices i on i.company_id=az and i.id=a.doc
    join public.tesoreria_iban_verificati v on v.company_id=az and v.iban=private.tes_iban(t.debtor_iban)
    where v.revocato_at is null and v.confermato_at::date<=t.booking_date and
    v.chiave_fiscale<>public.partner_tax_key(coalesce(nullif(i.client_vat_number,''),i.client_fiscal_code))
  union all select t.id,'chiuso_senza_quota' from public.bank_transactions t where t.company_id=az and t.reconciliation_status='reconciled'
    and t.chiuso_senza_documento is null and not exists(select from tot where tot.tx=t.id)
  union all select t.id,'possibile_duplicato' from public.bank_transactions t join (
    select account_id,amount,booking_date,reference from public.bank_transactions where company_id=az and status='booked'
    and length(btrim(reference))>=8 group by account_id,amount,booking_date,reference having count(*)>1
  ) z using(account_id,amount,booking_date,reference) where t.company_id=az and t.status='booked'
 )
 insert into private.tes_controlli(azienda,movimento,codice) select distinct az,tx,codice from segnali;
 get diagnostics n=row_count;
 insert into private.tes_ultima_analisi values(az,clock_timestamp()) on conflict(azienda) do update set eseguita=excluded.eseguita;
 return n;
end $$;
create or replace function private.tes_giornaliero() returns void language plpgsql security definer set search_path='' as $$
declare az uuid;
begin
 delete from private.tes_bozze where aggiornato<now()-interval '30 days';
 for az in select distinct company_id from public.bank_transactions loop
  perform private.tes_esamina(az);
 end loop;
end $$;

create or replace function public.tes_quadro(p_company uuid,p_aggiorna boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$
declare risultato jsonb; in_corso boolean:=false;
begin
 perform private.bank_operativa_access(p_company,false);
 if not exists(select from public.companies where id=p_company and titolare_user_id=auth.uid()) then
  raise exception 'Riepilogo riservato al titolare' using errcode='42501';end if;
 -- Un solo calcolo in corso per azienda. Chi arriva durante il calcolo vede
 -- l'ultima analisi confermata con un avviso esplicito, mai una versione parziale.
 if p_aggiorna then
   if pg_try_advisory_xact_lock(hashtextextended(p_company::text,61701)) then
     perform private.tes_esamina(p_company);
   else
     in_corso:=true;
   end if;
 end if;
 select jsonb_build_object('analisi_in_corso',in_corso,'totale',count(*),'chiusi',count(*) filter(where reconciliation_status='reconciled'),
  'aperti',count(*) filter(where reconciliation_status in ('pending','suggestion','parziale')),
  'ultimo',(select eseguita from private.tes_ultima_analisi where azienda=p_company),
  'senza_prova',coalesce((select jsonb_agg(to_jsonb(x)) from (
    select i.invoice_number numero,i.issue_date data from public.invoices i where i.company_id=p_company and i.status='paid'
    and i.deleted_at is null and i.total>0
    and not exists(select from public.invoice_payments p where p.company_id=i.company_id and p.invoice_id=i.id)
    and not exists(select from public.bank_reconciliations r where r.company_id=i.company_id and r.invoice_id=i.id and r.unmatched_at is null)
    and not exists(select from public.prima_nota_entries e where e.company_id=i.company_id and e.invoice_id=i.id)
    order by i.issue_date desc,i.id limit 100) x),'[]'),
  'correzioni',(select count(*) from public.bank_reconciliations r where r.company_id=p_company and unmatched_at is not null),
  'verificati',(select count(distinct v.movimento) from private.tes_verifiche v join public.bank_reconciliations r
    on r.company_id=v.company_id and r.id=v.collegamento where v.company_id=p_company and r.unmatched_at is null),
  'controllati',(select count(distinct movimento) from private.tes_controlli where azienda=p_company),
  'segnali',coalesce((select jsonb_agg(to_jsonb(q)) from (select movimento,codice from private.tes_controlli where azienda=p_company order by codice,movimento limit 100) q),'[]'),
  'memoria',coalesce((select jsonb_agg(to_jsonb(q)) from (select documento,riferimento,alias_nome,valido_dal from private.tes_riscontri where company_id=p_company and revocato_il is null order by creato_il desc limit 100) q),'[]'))
 into risultato from public.bank_transactions where company_id=p_company and status='booked';
 return risultato;
end $$;
revoke all on function private.tes_esamina(uuid),private.tes_giornaliero() from public,anon,authenticated,service_role;
revoke all on function public.tes_quadro(uuid,boolean),public.tes_bozza(uuid,uuid,text,int,jsonb) from public,anon;
grant execute on function public.tes_quadro(uuid,boolean),public.tes_bozza(uuid,uuid,text,int,jsonb) to authenticated;

-- Nessuna lettura diretta delle commesse per il ruolo di applicazione. Solo il titolare può cercare.
create or replace function public.tes_ricerca_commessa(p_company uuid,p_testo text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare risultato jsonb; q text:=lower(btrim(p_testo));
begin
 perform private.bank_operativa_access(p_company,true);
 if not exists(select from public.companies where id=p_company and titolare_user_id=auth.uid()) then
   raise exception 'Ricerca riservata al titolare' using errcode='42501';end if;
 if coalesce(length(q),0) not between 2 and 120 then return '[]';end if;
 -- Individuare prima gli ID evita di calcolare storni e residui su tutte le fatture.
 with ordini as materialized (
  select o.id from public.orders o left join public.quotes p on p.company_id=o.company_id and p.id=o.quote_id
  where o.company_id=p_company and o.deleted_at is null and strpos(lower(concat_ws(' ',o.description,o.order_code,o.quote_number,
   o.work_description,o.work_address,p.quote_number,p.description)),q)>0
 ), legami as (
  select f.fattura_id id,null::text origine from public.fattura_ordine f join ordini o on o.id=f.ordine_id
   where f.company_id=p_company
  union all
  select i.id,null::text from public.invoices i join public.quotes p on p.company_id=i.company_id and p.id=i.quote_id
   where i.company_id=p_company and strpos(lower(concat_ws(' ',p.quote_number,p.description)),q)>0
  union all
  select d.id,'nativa' from public.documenti_fiscali d join ordini o on o.id=d.ordine_id where d.company_id=p_company
  union all
  select i.id,'importata' from public.invoices i join ordini o on o.id=i.order_id where i.company_id=p_company
 ), candidati as materialized (
  select id,bool_or(origine is null) comune,array_agg(distinct origine) origini from legami
   where id is not null group by id
 ), docs as (
  select d.* from candidati c cross join lateral (
   select e.id,e.numero,e.origine,e.cliente_snapshot,e.totale_da_pagare-coalesce(e.importo_pagato,0)-coalesce(e.stornato,0) residuo
   from public.documenti_fiscali_elenco_operativo e
   where e.id=c.id and e.company_id=p_company and e.deleted_at is null and (c.comune or e.origine=any(c.origini))
   and e.stato in ('emessa','inviata_sdi','consegnata','accettata','scaduta','parzialmente_pagata')
   and e.tipo in ('fattura','fattura_pa','parcella','fattura_accompagnatoria','fattura_riepilogativa','nota_debito')
   offset 0
  ) d
 )
 select coalesce(jsonb_agg(to_jsonb(x)),'[]') into risultato from (
  select id,case when origine='nativa' then 'documento' else 'invoice' end tipo,numero titolo,
   coalesce(cliente_snapshot->>'ragione_sociale',cliente_snapshot->>'company_name',concat_ws(' ',cliente_snapshot->>'nome',cliente_snapshot->>'cognome')) sottotitolo,
   residuo from docs where residuo>0 order by numero,id limit 100) x;
 return risultato;
end $$;
revoke all on function public.tes_ricerca_commessa(uuid,text) from public,anon;
grant execute on function public.tes_ricerca_commessa(uuid,text) to authenticated;

-- Queste colonne sono tipizzate nel catalogo completo. Evita la serializzazione
-- di ogni documento, compresi gli allegati, per estrarre anno, data e origine.
do $tipi$
declare d text:=pg_get_functiondef('private.tes_classifica(uuid,uuid)'::regprocedure);
begin
 if (select count(*) from pg_attribute where attrelid='public.documenti_fiscali_elenco_operativo'::regclass
     and not attisdropped and (attname,atttypid) in (('anno','int4'::regtype),('data_emissione','date'::regtype),('origine','text'::regtype)))<>3
 then raise exception 'Colonne documenti cambiate';end if;
 if strpos(d,'to_jsonb(d)')>0 then
  d:=replace(d,$s$nullif(to_jsonb(d)->>'anno','')::int$s$,'d.anno');
  d:=replace(d,$s$nullif(to_jsonb(d)->>'data_emissione','')::date$s$,'d.data_emissione');
  d:=replace(d,$s$to_jsonb(d)->>'origine'$s$,'d.origine');
  execute d;
 end if;
end $tipi$;
create index if not exists tes_mov_aperti_v4 on public.bank_transactions(company_id,transaction_type,abs(amount))
 where status='booked' and chiuso_senza_documento is null and reconciliation_status in ('pending','suggestion') and proposta_rifiutata_at is null;

-- Usa solo correzioni documentate, senza promuovere il candidato a conferma automatica.
create or replace function public.tes_precedenti(p_company uuid,p_tx uuid,p_doc uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare t public.bank_transactions; iban text; sogg text; n int; annullate int;
begin
 perform private.bank_operativa_access(p_company,true);
 if not exists(select from public.companies where id=p_company and titolare_user_id=auth.uid()) then
   raise exception 'Memoria riservata al titolare' using errcode='42501';end if;
 select * into strict t from public.bank_transactions where company_id=p_company and id=p_tx;
 iban:=private.tes_iban(case when t.amount>0 then t.debtor_iban else t.creditor_iban end);
 select soggetto into sogg from private.tes_partita_v3(p_company,p_doc,true);
 if iban is null or sogg is null then return jsonb_build_object('disponibile',false);end if;
 select count(distinct v.movimento) filter(where r.unmatched_at is null),
        count(distinct v.movimento) filter(where r.unmatched_at is not null)
 into n,annullate
 from private.tes_verifiche v join public.bank_reconciliations r on r.id=v.collegamento and r.company_id=p_company
 join public.bank_transactions b on b.id=v.movimento and b.company_id=p_company
 join private.tes_riscontri s on s.company_id=p_company and s.documento=v.documento
  and s.soggetto=sogg and s.revocato_il is null and s.valido_dal<=b.booking_date and s.riferimento=upper(btrim(b.reference))
 where v.company_id=p_company and v.movimento<>p_tx and b.transaction_type=t.transaction_type
  and b.booking_date<=t.booking_date and b.status='booked'
  and private.tes_iban(case when b.amount>0 then b.debtor_iban else b.creditor_iban end)=iban;
 return jsonb_build_object('disponibile',true,'attive',n,'annullate',annullate);
end $$;
revoke all on function public.tes_precedenti(uuid,uuid,uuid) from public,anon;
grant execute on function public.tes_precedenti(uuid,uuid,uuid) to authenticated;
commit;
