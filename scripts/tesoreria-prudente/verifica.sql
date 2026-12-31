-- Proposta locale. Non applicare in produzione. Nessuna riscrittura dello storico.
begin;
create table if not exists private.tes_riscontri (
 id uuid primary key default gen_random_uuid(), company_id uuid not null, documento uuid not null,
 soggetto text not null, riferimento text not null, alias_nome text, fonte text not null,
 valido_dal date not null, creato_da uuid not null, creato_il timestamptz not null default now(),
 revocato_il timestamptz, revocato_da uuid,
 unique(company_id,riferimento)
);
create table if not exists private.tes_verifiche (
 id uuid primary key default gen_random_uuid(), company_id uuid not null, movimento uuid not null,
 documento uuid not null, tipo text not null, quota numeric not null, fonte text not null,
 dettaglio text not null, operatore uuid not null, registrata_il timestamptz not null default now(),
 transazione xid8 not null default pg_current_xact_id(), collegamento uuid unique,
 unique(transazione,movimento,documento,tipo)
);
revoke all on private.tes_verifiche,private.tes_riscontri from public,anon,authenticated,service_role;

-- Il soggetto viene dal documento aziendale, mai dal chiamante.
create or replace function private.tes_partita_v3(azienda uuid,doc uuid,con_rate boolean default false)
returns table(soggetto text,nome text,numero text,emissione date,verso text,residuo numeric)
language sql stable security definer set search_path='' as $$
 select 'C:'||public.partner_tax_key(coalesce(nullif(d.cliente_snapshot->>'partita_iva',''),d.cliente_snapshot->>'codice_fiscale')),
 coalesce(d.cliente_snapshot->>'ragione_sociale',d.cliente_snapshot->>'company_name',concat_ws(' ',d.cliente_snapshot->>'nome',d.cliente_snapshot->>'cognome')),
 d.numero::text,d.data_emissione::date,'credit',d.totale_da_pagare-coalesce(d.importo_pagato,0)-coalesce(d.stornato,0)
 from public.documenti_fiscali_elenco_operativo d where d.company_id=azienda and d.id=doc and d.deleted_at is null
 and d.stato in ('emessa','inviata_sdi','consegnata','accettata','scaduta','parzialmente_pagata')
 and d.tipo in ('fattura','fattura_pa','parcella','fattura_accompagnatoria','fattura_riepilogativa','nota_debito')
 union all
 select 'F:'||f.fornitore_id::text,f.cedente_ragione_sociale::text,f.numero_fattura::text,f.data_fattura,'debit',
 saldo.residuo
 from public.fatture_ricevute f
 cross join lateral private.fatture_ricevute_calcola_saldi(azienda,null,f.id) saldo where f.company_id=azienda and f.id=doc and f.pagata_il is null
 and coalesce(f.stato,'') not in ('annullata','scartata','rifiutata','eliminata')
 and coalesce(f.tipo_documento,'') not in ('TD04','passive_credit_note')
 and (con_rate or not exists(select 1 from public.rate_fornitori r where r.company_id=azienda and r.fattura_ricevuta_id=f.id))
$$;

-- Solo il titolare può attestare un identificativo di pagamento emesso per una singola partita.
create or replace function public.tes_registra_riscontro(p_company uuid,p_documento uuid,p_riferimento text,
 p_fonte text,p_dal date,p_alias text default null,p_revoca boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare k text; ident uuid; rif text:=upper(btrim(p_riferimento)); a text:=nullif(private.tes_nome_norm(p_alias),'');
begin
 perform private.bank_operativa_access(p_company,true);
 if not exists(select 1 from public.companies where id=p_company and titolare_user_id=auth.uid()) then
   raise exception 'Operazione riservata al titolare' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_company::text,2810));
 if p_revoca then
   update private.tes_riscontri set revocato_il=now(),revocato_da=auth.uid()
    where company_id=p_company and documento=p_documento and riferimento=rif and revocato_il is null returning id into ident;
   if ident is null then raise exception 'Riscontro non attivo'; end if;
   return ident;
 end if;
 select soggetto into strict k from private.tes_partita_v3(p_company,p_documento) where residuo>0;
 if coalesce(length(k),0)<10 or rif !~ '^[A-Z0-9][A-Z0-9./_-]{7,69}$' or rif !~ '[0-9]' or
    length(btrim(p_fonte))<8 or p_dal>current_date or (a is not null and length(a)<5) then
    raise exception 'Verifica identità, riferimento completo, data e fonte'; end if;
 if a is not null and exists(select 1 from private.tes_riscontri where company_id=p_company and alias_nome=a
    and soggetto<>k and revocato_il is null) then raise exception 'Alias già assegnato'; end if;
 insert into private.tes_riscontri(company_id,documento,soggetto,riferimento,alias_nome,fonte,valido_dal,creato_da)
 values(p_company,p_documento,k,rif,a,btrim(p_fonte),p_dal,auth.uid()) returning id into ident;
 return ident;
end $$;

-- La ricerca precedente continua a ordinare. Questa decisione è indipendente dai punteggi.
create or replace function private.tes_decidi_v3(azienda uuid,mov uuid,doc uuid,quota numeric,indiretto boolean default false)
returns text language plpgsql stable security definer set search_path='' as $$
declare t public.bank_transactions; d record; k text; n int; iban_tx text; nome_tx text; testo text; rif text; terzo boolean:=false; prova private.tes_riscontri;
begin
 select * into t from public.bank_transactions where company_id=azienda and id=mov;
 if not found or t.status is distinct from 'booked' or t.currency is distinct from 'EUR' or t.booking_date is null
    or t.chiuso_senza_documento is not null or t.reconciliation_status in ('ignored','reconciled')
    or quota is null or quota<=0 or quota<>round(quota,2) or t.amount is null or abs(t.amount)<quota
    or t.transaction_type is distinct from (case when t.amount>0 then 'credit' else 'debit' end)
    or not exists(select 1 from public.bank_accounts b where b.company_id=azienda and b.id=t.account_id and b.is_active)
 then return 'escluso'; end if;
 select * into d from private.tes_partita_v3(azienda,doc,indiretto);
 if not found or d.verso<>t.transaction_type or d.residuo is null or d.residuo<quota then return 'escluso'; end if;
 testo:=private.tes_norm(concat_ws(' ',t.description,t.reference,t.metadata->>'descriptor',t.metadata->>'remittance_information'));
 if testo ~ '\m(giroconto|giro conto|f24|stipendio|storno|insoluto|rimborso|girofondi)\M' then return 'escluso'; end if;
 iban_tx:=private.tes_iban(coalesce(nullif(btrim(case when t.amount>0 then t.debtor_iban else t.creditor_iban end),''),
   nullif(btrim(to_jsonb(t)->>'counterparty_iban'),''),t.metadata->>'counterparty_iban'));
 nome_tx:=nullif(private.tes_nome_norm(coalesce(nullif(btrim(case when t.amount>0 then t.debtor_name else t.creditor_name end),''),
   nullif(btrim(to_jsonb(t)->>'counterparty_name'),''),t.metadata->>'counterparty_name')),'');
 rif:=upper(btrim(t.reference));
 select * into prova from private.tes_riscontri where company_id=azienda and riferimento=rif and revocato_il is null;
 if found and (prova.documento<>doc or prova.soggetto is distinct from d.soggetto) then return 'conflitto'; end if;
 if testo ~ '\m(factoring|anticipo fatture|anticipo su fatture|cessione credito|cessione del credito)\M' then return 'escluso';end if;
 if iban_tx is not null then
  if exists(select 1 from public.bank_accounts where company_id=azienda and private.tes_iban(iban)=iban_tx) then return 'escluso';end if;
  select count(distinct chiave),min(chiave) into n,k from (
   select 'C:'||v.chiave_fiscale chiave from public.tesoreria_iban_verificati v where v.company_id=azienda
     and v.revocato_at is null and v.iban=iban_tx and v.confermato_at::date<=t.booking_date
   union all select 'F:'||v.fornitore_id::text from public.fornitori_iban_storico v where v.company_id=azienda
     and v.confermato and private.tes_iban(v.iban)=iban_tx and v.confermato_at::date<=t.booking_date
  ) identita;
  if n=1 and k is distinct from d.soggetto then return 'conflitto';end if;
 end if;
 if t.amount>0 and iban_tx is not null and nome_tx is not null and coalesce(n,0)<=1 then
   terzo:=exists(select from public.tesoreria_paganti_autorizzati pa
    where pa.company_id=azienda and pa.revocato_at is null and pa.created_at::date<=t.booking_date
    and nullif(btrim(pa.prova),'') is not null
    and private.tes_nome_norm(pa.soggetto_nome)=private.tes_nome_norm(d.nome)
    and private.tes_nome_norm(pa.pagante_nome)=nome_tx and private.tes_iban(pa.pagante_iban)=iban_tx);
 end if;
 if not terzo and nome_tx is not null and nome_tx is distinct from nullif(private.tes_nome_norm(d.nome),'')
    and not exists(select 1 from private.tes_riscontri a where a.company_id=azienda and a.soggetto=d.soggetto
      and a.alias_nome=nome_tx and a.revocato_il is null and a.valido_dal<=t.booking_date)
 then return 'conflitto'; end if;
 if testo ~ '\m(distinta|effetti|ri ba|riba|s b f|sbf)\M' then return 'distinta';end if;
 if terzo then return 'terzo_documentato'; end if;
 if n>1 then return 'ambiguo';end if;
 if testo ~ '\m(ritenuta|trattenuta|garanzia|parlante|compensazione|detrazione)\M' then return 'da_verificare';end if;
 if indiretto then return 'da_verificare';end if;
 if testo ~ '\m(pos|carta|carte|commissione|commissioni|saldo carta|factoring|finanziamento|mutuo|sdd)\M' then return 'da_verificare'; end if;
 if iban_tx is null and nome_tx is null then return 'da_identificare';end if;
 if coalesce(t.metadata->>'duplicated','false')='true' or coalesce(t.metadata->>'pending','false')='true'
   or exists(select 1 from unnest(array[t.metadata->>'reference_number',t.metadata->>'structured_reference',t.metadata->>'end_to_end_id']) x
      where nullif(btrim(x),'') is not null and upper(btrim(x)) is distinct from rif)
   or exists(select 1 from unnest(array[to_jsonb(t)->>'counterparty_iban',t.metadata->>'counterparty_iban']) x
      where private.tes_iban(x) is not null and private.tes_iban(x) is distinct from iban_tx)
   or n is distinct from 1 or prova.id is null or prova.valido_dal>t.booking_date
   or d.emissione is null or d.emissione>t.booking_date or d.residuo<>quota or abs(t.amount)<>quota
   or t.proposta_rifiutata_at is not null or public.azienda_collegamento_automatico(azienda) is not true
   or exists(select 1 from public.bank_transactions x where x.company_id=azienda and x.id<>mov and upper(btrim(x.reference))=rif)
   or exists(select 1 from public.bank_reconciliations r where r.company_id=azienda and r.transaction_id=mov)
   or exists(select 1 from public.tesoreria_esiti e where e.company_id=azienda and e.transaction_id=mov
        and (e.scartato_at is not null or cardinality(e.scartato_chiavi)>0))
 then return 'da_verificare'; end if;
 return 'verificato';
end $$;

-- Risolve la partita nella stessa azienda anche quando la UI invia una rata.
create or replace function private.tes_documento_v3(azienda uuid,tipo text,chiave uuid)
returns uuid language sql stable security definer set search_path='' as $$
 select case $2
   when 'rata_fornitore' then (select r.fattura_ricevuta_id from public.rate_fornitori r where r.company_id=$1 and r.id=$3)
   when 'scadenza' then (select coalesce(s.invoice_id,s.fattura_ricevuta_id) from public.scadenze s where s.company_id=$1 and s.id=$3)
   else $3 end
$$;

-- Stessa verifica per la scrittura singola, il job e il lotto. La prova manuale
-- è utilizzabile solo nella transazione che la registra e per la singola quota.
create or replace function private.tes_autorizza_v3(azienda uuid,mov uuid,righe jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare r record; stato text; v private.tes_verifiche; partita uuid; fattura record;
begin
 for r in select * from jsonb_to_recordset(righe) as x(tipo text,id uuid,importo numeric) loop
  if r.tipo not in ('invoice','documento','ricevuta','rata_fornitore','scadenza') then continue; end if;
  select * into v from private.tes_verifiche where transazione=pg_current_xact_id() and company_id=azienda
    and movimento=mov and documento=r.id and tipo=r.tipo and quota=r.importo and operatore=auth.uid() and collegamento is null;
  partita:=private.tes_documento_v3(azienda,r.tipo,r.id);
  if partita is null and r.tipo='scadenza' then continue; end if;
  stato:=private.tes_decidi_v3(azienda,mov,partita,r.importo,r.tipo in ('rata_fornitore','scadenza'));
  -- Mantiene i codici di errore del registro incassi. Il residuo operativo può
  -- includere pagamenti che il gestionale esterno non ha ancora sincronizzato.
  if stato='escluso' and r.tipo='invoice' then
    select i.invoice_number,round(i.total-coalesce(i.paid_amount,0),2) residuo_locale,p.residuo
    into fattura from public.invoices i cross join lateral private.tes_partita_v3(azienda,i.id) p
    where i.company_id=azienda and i.id=r.id;
    if found and r.importo>fattura.residuo then
      if r.importo>fattura.residuo_locale then
        raise exception 'Sulla fattura n. % restano % €: non puoi abbinarne %.',fattura.invoice_number,fattura.residuo_locale,r.importo using errcode='22023';
      end if;
      raise exception 'Importo superiore al residuo: aggiorna la fattura.' using errcode='23514';
    end if;
  end if;
  if stato in ('escluso','conflitto') then raise exception 'Documento incompatibile o non disponibile. Controlla intestatario e residuo.'; end if;
  if v.id is not null then
    if stato='distinta' and v.fonte<>'distinta' then raise exception 'Verifica il dettaglio della distinta prima di collegare gli effetti.'; end if;
  elsif stato='verificato' and jsonb_array_length(righe)=1 then
    insert into private.tes_verifiche(company_id,movimento,documento,tipo,quota,fonte,dettaglio,operatore)
     values(azienda,mov,r.id,r.tipo,r.importo,'riscontro','IBAN esclusivo e riferimento univoco',auth.uid());
  else raise exception 'Apri il movimento in Tesoreria e verifica la prova. Importo e nome non bastano.'; end if;
 end loop;
end $$;

create or replace function public.tes_conferma_verificata(p_company uuid,p_tx uuid,p_rows jsonb,p_note text,
 p_fonte text,p_riferimento text,p_dettaglio text,p_residuo numeric)
returns jsonb language plpgsql security definer set search_path='' as $$
declare t public.bank_transactions; r record; usato numeric; esito jsonb; rif text:=btrim(p_riferimento); numero_doc text; partita uuid;
begin
 perform private.bank_operativa_access(p_company,true);
 if auth.uid() is null or p_fonte is null or p_fonte not in ('distinta','contabile','quietanza')
   or coalesce(length(rif),0) not between 4 and 80 or rif !~ '[[:alnum:]]'
   or coalesce(length(btrim(p_dettaglio)),0) not between 12 and 400
   or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 100
 then raise exception 'Indica riferimento della prova e dettaglio verificato.';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_company::text,2810));
 select * into strict t from public.bank_transactions where id=p_tx and company_id=p_company for update;
 if t.status is distinct from 'booked' or t.currency is distinct from 'EUR' or t.chiuso_senza_documento is not null
   or not exists(select 1 from public.bank_accounts where id=t.account_id and company_id=p_company and is_active)
 then raise exception 'Movimento non disponibile';end if;
 select sum(abs(matched_amount)) into usato from public.bank_reconciliations
  where company_id=p_company and transaction_id=p_tx and unmatched_at is null;
 if p_residuo is distinct from abs(t.amount)-coalesce(usato,0) then raise exception 'Residuo cambiato. Aggiorna il movimento.';end if;
 if p_fonte='distinta' then
   if exists(select 1 from regexp_matches(lower(concat_ws(' ',t.description,t.reference,t.metadata->>'descriptor',t.metadata->>'remittance_information')),
       'distinta[^0-9]{0,15}([0-9]+)','g') as m where m[1]<>rif) or rif !~ '[0-9]' or p_dettaglio !~ '[0-9]' or p_dettaglio !~ '[[:alpha:]]'
   then raise exception 'Controlla numero distinta, riga e documento.';end if;
 end if;
 for r in select * from jsonb_to_recordset(p_rows) as x(tipo text,id uuid,importo numeric) loop
   partita:=private.tes_documento_v3(p_company,r.tipo,r.id);
   if p_fonte='distinta' and partita is not null and r.tipo in ('invoice','documento','ricevuta','rata_fornitore','scadenza') then
     select numero into numero_doc from private.tes_partita_v3(p_company,partita,true);
     if numero_doc is null then raise exception 'Documento incompatibile o non disponibile';end if;
     if not (upper(btrim(numero_doc))=any(regexp_split_to_array(upper(btrim(p_dettaglio)),'[[:space:],;:]+'))) then
       raise exception 'Trascrivi il numero completo della fattura indicata nella distinta, inclusa la serie.';
     end if;
   end if;
   if r.tipo in ('invoice','documento','ricevuta','rata_fornitore','scadenza') then
    insert into private.tes_verifiche(company_id,movimento,documento,tipo,quota,fonte,dettaglio,operatore)
     values(p_company,p_tx,r.id,r.tipo,r.importo,p_fonte,rif||' · '||btrim(p_dettaglio),auth.uid());
   end if;
 end loop;
 esito:=public.tesoreria_conferma_alternativa(p_company,p_tx,p_rows,p_note);
 return esito;
end $$;

create or replace function private.tes_guardia_quota_v3() returns trigger
language plpgsql security definer set search_path='' as $$
declare v private.tes_verifiche; doc uuid;
begin
 if new.unmatched_at is not null or new.payment_source->>'tipo'='prova' then return new; end if;
 doc:=coalesce(new.rata_fornitore_id,new.fattura_ricevuta_id,new.invoice_id,new.documento_id);
 if doc is null and new.scadenza_id is not null and exists(select 1 from public.scadenze where id=new.scadenza_id
    and company_id=new.company_id and (invoice_id is not null or fattura_ricevuta_id is not null)) then doc:=new.scadenza_id;end if;
 if doc is null then return new;end if;
 update private.tes_verifiche set collegamento=new.id where transazione=pg_current_xact_id() and movimento=new.transaction_id
  and documento=doc and company_id=new.company_id and quota=new.matched_amount and operatore=auth.uid() and collegamento is null returning * into v;
 if not found then raise exception 'Verifica il documento dal dettaglio del movimento in Tesoreria.'; end if;
 new.prove:=coalesce(new.prove,'{}'::jsonb)||jsonb_build_object('verifica',v.id,'fonte',v.fonte,'politica',3);
 return new;
end $$;
drop trigger if exists zz_tes_guardia_v3 on public.bank_reconciliations;
create trigger zz_tes_guardia_v3 before insert on public.bank_reconciliations for each row execute function private.tes_guardia_quota_v3();

-- Interviene nel corpo effettivo anche dopo le migrazioni che duplicano le RPC per i permessi.
do $patch$
declare f record; punto text:='v_conta := v_conta + 1;'; n int:=0;
begin
 for f in select p.oid,pg_get_functiondef(p.oid) d from pg_proc p join pg_namespace s on s.oid=p.pronamespace
 where s.nspname in ('public','private') and p.prokind='f' and p.prosrc like '%INSERT INTO public.bank_reconciliations%'
  and p.prosrc like '%p_righe%' and p.prosrc like '%v_conta := v_conta + 1;%' loop
  n:=n+1;
  if strpos(f.d,'tes_autorizza_v3(')=0 then
    execute replace(f.d,punto,'if v_conta=0 then perform private.tes_autorizza_v3(v_company,t.id,p_righe);end if; '||punto);
  end if;
 end loop;
 if n=0 then raise exception 'Funzione di ripartizione non riconosciuta'; end if;
end $patch$;

create or replace function private.tes_esito_v3(azienda uuid,mov uuid,esito jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r jsonb:=esito#>'{candidati,0,righe,0}'; stato text:='da_verificare';
begin
 if esito->>'esito'='automatico' and esito->>'natura'='documento' then
   if jsonb_array_length(esito->'candidati')=1 and jsonb_array_length(esito#>'{candidati,0,righe}')=1
     and jsonb_array_length(esito->'conflitti')=0 and r->>'tipo' in ('documento','invoice','ricevuta') then
     stato:=private.tes_decidi_v3(azienda,mov,(r->>'id')::uuid,(r->>'quota')::numeric);
   end if;
   if stato='verificato' then return esito||jsonb_build_object('politica',3,'verificato',true,
      'motivi',coalesce(esito->'motivi','[]'::jsonb)||jsonb_build_array('IBAN verificato esclusivo e riferimento univoco registrato'));end if;
   esito:=jsonb_set(esito,'{candidati,0,forza}','"media"'::jsonb);
   return esito||jsonb_build_object('politica',3,'esito',case when stato in ('escluso','conflitto') then 'conflitto' else 'proposta' end,
      'verificato',false,'verifica',stato,'mancanti',jsonb_build_array('Verifica controparte e riferimento della partita prima di collegare.'));
 end if;
 return esito;
end $$;
do $patch$
declare d text:=pg_get_functiondef('private.tes_classifica(uuid,uuid)'::regprocedure);
begin
 if strpos(d,'tes_esito_v3(')=0 then
  if strpos(d,'RETURN out;')=0 then raise exception 'Classificatore non riconosciuto';end if;
  -- Le proposte per documenti già saldati non registrano denaro ma cambiano le prove.
  -- Conservarle come suggerimenti finché non è stata controllata la contabile.
  d:=replace(d,$s$'esito',CASE WHEN abs(pend.tot-amt)<=greatest(diff_max,0.005) THEN 'automatico' ELSE 'proposta' END$s$,
     $s$'esito','proposta'$s$);
  d:=replace(d,$s$'esito',CASE WHEN jsonb_array_length(ex)=1 THEN 'automatico' ELSE 'scelta' END$s$,
     $s$'esito',CASE WHEN jsonb_array_length(ex)=1 THEN 'proposta' ELSE 'scelta' END$s$);
  execute replace(d,'RETURN out;','RETURN private.tes_esito_v3(p_company,p_tx,out);');
 end if;
end $patch$;

-- Accoda in un array PostgreSQL. Concatenare JSONB ad ogni iterazione
-- ricopiava tutti i documenti precedenti, anche con migliaia di fatture.
do $ottimizza$
declare d text:=pg_get_functiondef('private.tes_classifica(uuid,uuid)'::regprocedure);
 fine text:=E'ELSE cands:=cands||jsonb_build_array(c); END IF;\n END LOOP;';
begin
 if strpos(d,'tes_candidati_v3')=0 then
  if strpos(d,fine)=0 or strpos(d,'confl:=confl||jsonb_build_array(c);')=0 or strpos(d,'cands jsonb:=')=0
  then raise exception 'Raccolta dei candidati non riconosciuta';end if;
  d:=replace(d,'cands jsonb:=','tes_candidati_v3 jsonb[]:=ARRAY[]::jsonb[]; tes_conflitti_v3 jsonb[]:=ARRAY[]::jsonb[]; cands jsonb:=');
  d:=replace(d,'confl:=confl||jsonb_build_array(c);','tes_conflitti_v3:=array_append(tes_conflitti_v3,c);');
  d:=replace(d,fine,'ELSE tes_candidati_v3:=array_append(tes_candidati_v3,c); END IF;
 END LOOP;
 cands:=to_jsonb(tes_candidati_v3);
 confl:=to_jsonb(tes_conflitti_v3);');
  execute d;
 end if;
end $ottimizza$;

-- Per causali generiche senza pagante, confronta importi e numeri prima di
-- espandere i dati di ogni cliente. Non ridurre elenchi con commesse o riferimenti espliciti.
do $riduci$
declare d text:=pg_get_functiondef('private.tes_classifica(uuid,uuid)'::regprocedure);
 filtro text:='WHERE cred AND d.company_id=p_company AND d.deleted_at IS NULL';
 punto text:='IF cred THEN cod_ordini:=private.tes_codici_in_causale(p_company,causale); END IF;';
begin
 if strpos(d,'tes_anonimo_v3')=0 then
  if strpos(d,filtro)=0 or strpos(d,punto)=0 or strpos(d,'cands jsonb:=')=0
  then raise exception 'Filtro documenti non riconosciuto';end if;
  d:=replace(d,'cands jsonb:=','tes_anonimo_v3 boolean:=false; cands jsonb:=');
  d:=replace(d,punto,punto||$a$
  tes_anonimo_v3:=cred and tx_iban is null and tx_nome is null and cod_ordini='{}'::jsonb
    and nullif(btrim(t.metadata->>'counterparty_name'),'') is null
    and nullif(btrim(t.metadata->>'counterparty_iban'),'') is null
    and private.tes_norm(t.description) ~ '^(bonifico( sepa)?|((ri ba|riba|accredito effetti|accrediti effetti) )?distinta [0-9]+)$'
    and (t.reference is null or upper(btrim(t.reference)) ~ '^[A-Z]{0,6}[-/]?[0-9]+$')
  $a$||case when strpos(d,'rif_fatture text[]')>0 then ' and coalesce(cardinality(rif_fatture),0)=0' else '' end||';');
  d:=replace(d,filtro,filtro||$a$
    AND (NOT coalesce(tes_anonimo_v3,false) OR d.tipo='nota_credito'
      OR abs(d.totale_da_pagare-coalesce(d.importo_pagato,0)-coalesce(d.stornato,0)-amt)<=greatest(diff_max,0.005)
      OR private.tes_numero_in_causale(causale,private.tes_numero_nucleo(d.numero),
          coalesce(nullif(to_jsonb(d)->>'anno','')::int,extract(year from d.data_emissione)::int)) IS DISTINCT FROM 'no')
  $a$);
  execute d;
 end if;
end $riduci$;

-- Un nome ricorrente viene confrontato una volta per movimento. La cache è
-- locale alla chiamata, limitata e indicizzata sul nome originale completo.
do $nomi$
declare d text:=pg_get_functiondef('private.tes_classifica(uuid,uuid)'::regprocedure);
 parte text:='party:=rec.party; chiave:=private.tes_chiave_nome(party);';
 confronto text:='OR private.tes_soggetto_in_causale(party,ncaus)) THEN';
begin
 if strpos(d,'tes_nomi_v3')=0 then
  if strpos(d,parte)=0 or strpos(d,confronto)=0 or strpos(d,'cands jsonb:=')=0
  then raise exception 'Confronto nomi non riconosciuto';end if;
  d:=replace(d,'cands jsonb:=','tes_nomi_v3 jsonb:=''{}''; tes_n_v3 int:=0; tes_match_v3 boolean; cands jsonb:=');
  d:=replace(d,parte,$a$party:=rec.party;
  if party is not null and tes_nomi_v3 ? party then
    chiave:=tes_nomi_v3->party->>0;
    tes_match_v3:=(tes_nomi_v3->party->>1)::boolean;
  else
    chiave:=private.tes_chiave_nome(party);
    tes_match_v3:=case when length(chiave)>=3 then private.tes_soggetto_in_causale(party,ncaus) else false end;
    if party is not null and length(party)<=256 and tes_n_v3<512 then
      tes_nomi_v3:=jsonb_set(tes_nomi_v3,array[party],jsonb_build_array(chiave,tes_match_v3));
      tes_n_v3:=tes_n_v3+1;
    end if;
  end if;$a$);
  execute replace(d,confronto,'OR tes_match_v3) THEN');
 end if;
end $nomi$;

-- Anche le proposte apprese e le selezioni manuali in lotto passano per il medesimo controllo.
create or replace function private.tes_proposte_v3(azienda uuid,mov uuid,proposte jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare c jsonb; ok boolean; elenco jsonb:='[]'; chiavi int:=0;
begin
 for c in select value from jsonb_array_elements(proposte) loop
  ok:=false;
  if (c->>'forte')::boolean and c->>'tipo' in ('documento','invoice','ricevuta')
     and jsonb_array_length(coalesce(c->'incongruenze','[]'))=0 then
    ok:=private.tes_decidi_v3(azienda,mov,(c->>'id')::uuid,(c->>'residuo')::numeric)='verificato';
  end if;
  if ok then chiavi:=chiavi+1;end if;
  elenco:=elenco||jsonb_build_array(c||jsonb_build_object('verificato',ok,'forte',ok));
 end loop;
 if chiavi>1 then
  select jsonb_agg(x||'{"verificato":false,"forte":false}'::jsonb) into elenco from jsonb_array_elements(elenco) x;
 end if;
 return elenco;
end $$;

do $patch$
declare f record; n int:=0; m int:=0;
 finale text:=$a$RETURN coalesce((SELECT jsonb_agg(value ORDER BY (value->>'forte')::boolean DESC,$a$;
 conferma text:=$a$IF item->>'mode'='documents' THEN$a$;
begin
 for f in select p.oid,pg_get_functiondef(p.oid) d,p.prosrc corpo from pg_proc p join pg_namespace s on s.oid=p.pronamespace
 where s.nspname in ('private','public') and p.prokind='f' and
   ((strpos(p.prosrc,finale)>0 and strpos(p.prosrc,'private.tes_memoria_soggetto(')>0) or
    (strpos(p.prosrc,conferma)>0 and strpos(p.prosrc,'private.bank_reconciliation_batches')>0)) loop
  if strpos(f.corpo,finale)>0 then
   n:=n+1;
   if strpos(f.d,'tes_proposte_v3(')=0 then execute replace(f.d,finale,'result:=private.tes_proposte_v3(p_company,p_tx,result); '||finale);end if;
  else
   m:=m+1;
   if strpos(f.d,'tes_decidi_v3(')=0 then execute replace(f.d,conferma,conferma||$guard$
    IF jsonb_array_length(item->'rows') IS DISTINCT FROM 1
      OR coalesce(item#>>'{rows,0,tipo}','') NOT IN ('invoice','documento','ricevuta')
      OR private.tes_decidi_v3(p_company,t.id,(item#>>'{rows,0,id}')::uuid,(item#>>'{rows,0,importo}')::numeric) IS DISTINCT FROM 'verificato'
    THEN RAISE EXCEPTION 'Verifica singolarmente il documento. Lotto non registrato.'; END IF;
$guard$);end if;
  end if;
 end loop;
 if n=0 or m=0 then raise exception 'Corpi SQL del lotto non riconosciuti';end if;
end $patch$;

-- Alla prossima passata del classificatore le partite toccate precedono quelle già lette.
create or replace function private.tes_rivedi_v3() returns trigger language plpgsql security definer set search_path='' as $$
declare valore numeric; verso text;
begin
 if tg_table_name='fatture_ricevute' then valore:=coalesce(new.netto_a_pagare,new.totale_documento); verso:='debit';
 elsif tg_table_name='invoices' then valore:=new.total-coalesce(new.paid_amount,0); verso:='credit';
 else valore:=new.totale_da_pagare-coalesce(new.importo_pagato,0); verso:='credit';end if;
 if valore>0 then
   update public.tesoreria_esiti e set calcolato_at='1970-01-01 00:00:00+00' from public.bank_transactions t
    where t.company_id=new.company_id and e.company_id=t.company_id and t.id=e.transaction_id and t.status='booked'
      and t.transaction_type=verso and abs(t.amount)=valore and t.chiuso_senza_documento is null
      and t.reconciliation_status in ('pending','suggestion') and t.proposta_rifiutata_at is null
      and e.scartato_at is null and coalesce(cardinality(e.scartato_chiavi),0)=0
      and not exists(select 1 from public.bank_reconciliations r where r.transaction_id=t.id and r.company_id=t.company_id);
 end if;
 return new;
end $$;
do $patch$
declare tab text; f regprocedure;
begin
 foreach tab in array array['fatture_ricevute','invoices','documenti_fiscali'] loop
  execute format('drop trigger if exists tes_rivedi_v3 on public.%I',tab);
  execute format('create trigger tes_rivedi_v3 after insert on public.%I for each row execute function private.tes_rivedi_v3()',tab);
 end loop;
 for f in select oid::regprocedure from pg_proc where pronamespace='private'::regnamespace and proname in ('tes_documento_v3','tes_partita_v3','tes_decidi_v3','tes_autorizza_v3','tes_guardia_quota_v3','tes_esito_v3','tes_proposte_v3','tes_rivedi_v3') loop
  execute format('revoke all on function %s from public,anon,authenticated,service_role',f);
 end loop;
end $patch$;
revoke all on function public.tes_registra_riscontro(uuid,uuid,text,text,date,text,boolean),public.tes_conferma_verificata(uuid,uuid,jsonb,text,text,text,text,numeric) from public,anon;
grant execute on function public.tes_registra_riscontro(uuid,uuid,text,text,date,text,boolean),public.tes_conferma_verificata(uuid,uuid,jsonb,text,text,text,text,numeric) to authenticated;
commit;
