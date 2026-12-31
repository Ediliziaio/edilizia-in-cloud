-- Solo nel container dedicato del replay integrale, senza rete.
\set ON_ERROR_STOP 1
begin;
set local statement_timeout='180s';
set local lock_timeout='3s';
do $$begin
 if current_setting('eic.banca_fixture',true) is distinct from 'isolata' or
    exists(select from public.bank_transactions) then raise exception 'Richiesto ambiente sintetico vuoto'; end if;
 if has_function_privilege('anon','public.tes_conferma_verificata(uuid,uuid,jsonb,text,text,text,text,numeric)','execute')
 or has_table_privilege('authenticated','private.tes_verifiche','select')
 or has_table_privilege('authenticated','private.tes_riscontri','insert')
 then raise exception 'Privilegi eccessivi'; end if;
end$$;
set local session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)VALUES
 ('af310000-0000-4000-a000-000000000001','Payments permission laboratory','payments-lab@example.test','active','comped','native'),
 ('af310000-0000-4000-a000-000000000002','Foreign payments laboratory','payments-other@example.test','active','comped','native');
INSERT INTO auth.users(id,email)VALUES('af310000-0000-4000-a000-000000000010','payments-admin@example.test'),('af310000-0000-4000-a000-000000000011','payments-office@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)VALUES
 ('af310000-0000-4000-a000-000000000010','af310000-0000-4000-a000-000000000001','Synthetic','Administrator','payments-admin@example.test',false),
 ('af310000-0000-4000-a000-000000000011','af310000-0000-4000-a000-000000000001','Synthetic','Office','payments-office@example.test',false);
INSERT INTO public.user_roles(user_id,role)VALUES('af310000-0000-4000-a000-000000000010','company_admin'),('af310000-0000-4000-a000-000000000011','company_staff');
-- Native area flags stay off: only the saved action grants may open the commands.
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,can_view_billing,can_manage_payments,can_view_prima_nota,can_view_costs,can_view_tesoreria,can_view_scadenzario,only_assigned)
 VALUES('af310000-0000-4000-a000-000000000011','af310000-0000-4000-a000-000000000001',false,true,false,false,false,true,false,false,false);
INSERT INTO private.commercial_access_serialization(company_id)VALUES('af310000-0000-4000-a000-000000000001'),('af310000-0000-4000-a000-000000000002');
INSERT INTO public.invoices(id,company_id,client_company_name,invoice_number,issue_date,document_type,status,total,paid_amount,external_provider)
 VALUES('af310000-0000-4000-a000-000000000030','af310000-0000-4000-a000-000000000001','Synthetic imported customer','PAYMENTS-XML','2026-01-01','invoice','issued',100,0,'xml_import');
update public.companies set titolare_user_id='af310000-0000-4000-a000-000000000010' where id='af310000-0000-4000-a000-000000000001';
update public.invoices set client_vat_number='12345678901' where id='af310000-0000-4000-a000-000000000030';
insert into public.bank_accounts(id,company_id,connection_id,external_account_id,account_name)
select gen_random_uuid(),id,gen_random_uuid(),'lab-'||id,'Conto laboratorio' from public.companies where id::text like 'af310000-%';
insert into public.bank_transactions(id,company_id,account_id,external_transaction_id,amount,transaction_type,booking_date,description,status,currency,reconciliation_status)
select 'af310000-0000-4000-a000-000000000044',company_id,id,'LAB-44',100,'credit',current_date,'Ri.Ba. distinta 23456','booked','EUR','pending'
 from public.bank_accounts where external_account_id='lab-af310000-0000-4000-a000-000000000001';
\timing on
insert into public.bank_transactions(company_id,account_id,external_transaction_id,amount,transaction_type,booking_date,description,status,currency,reconciliation_status,reference)
select a.company_id,a.id,'MOV-'||a.id||'-'||i,
 case when i%3=0 then -1 else 1 end*(case when i%100=0 then 100 else 1+(i*137%99999)::numeric/100 end),
 case when i%3=0 then 'debit' else 'credit' end,current_date-(i%730),'Bonifico SEPA','booked','EUR','pending','LAB-'||i
 from public.bank_accounts a cross join generate_series(1,25000) i where external_account_id like 'lab-af310000-%';
insert into public.tesoreria_esiti(transaction_id,company_id,esito,natura,regola,versione,risultato,impronta)
 select id,company_id,'da_gestire','documento','LAB',2,'{}',id::text from public.bank_transactions where external_transaction_id like 'MOV-%';
insert into public.invoices(company_id,client_company_name,invoice_number,issue_date,document_type,status,total,paid_amount,external_provider)
select a.company_id,'Cliente '||(i%350),'LAB-'||i,current_date-(i%730),'invoice','issued',case when i%100=0 then 100 else 1+(i*137%99999)::numeric/100 end,0,'xml_import'
 from public.bank_accounts a cross join generate_series(1,5000) i where external_account_id like 'lab-af310000-%';
insert into public.orders(id,company_id,description) values('af310000-0000-4000-a000-000000000081','af310000-0000-4000-a000-000000000001','Cantiere sintetico Z89');
insert into public.fattura_ordine(company_id,fattura_id,ordine_id,importo_associato) values('af310000-0000-4000-a000-000000000001','af310000-0000-4000-a000-000000000030','af310000-0000-4000-a000-000000000081',100);
set local session_replication_role=origin;
analyze public.bank_transactions;
analyze public.tesoreria_esiti;
analyze public.invoices;
select count(*) as movimenti from public.bank_transactions;
select count(*) as fatture from public.invoices where invoice_number like 'LAB-%';
do $$begin
 if (select count(*) from public.bank_transactions)<>50001 or
 (select count(*) from public.invoices where invoice_number like 'LAB-%')<>10000 then raise exception 'Volume insufficiente';end if;
end$$;
-- Usare il percorso di scrittura ordinario dopo il precaricamento.
insert into public.invoices(company_id,client_company_name,invoice_number,issue_date,document_type,status,total,paid_amount,external_provider)
 values('af310000-0000-4000-a000-000000000001','Cliente prova','RIC-100',current_date,'invoice','issued',100,0,'xml_import');
do $$begin
 if not exists(select from public.tesoreria_esiti where calcolato_at='1970-01-01 00:00:00+00' and company_id='af310000-0000-4000-a000-000000000001')
 or exists(select from public.tesoreria_esiti where calcolato_at='1970-01-01 00:00:00+00' and company_id='af310000-0000-4000-a000-000000000002')
 then raise exception 'Rivalutazione non isolata';end if;
end$$;
set local request.jwt.claim.role='service_role';
set local request.jwt.claims='{"role":"service_role"}';
set local role service_role;
do $$declare giro jsonb;begin
 giro:=public.tesoreria_classifica_movimenti('af310000-0000-4000-a000-000000000001',5,false);
 if (giro->>'analizzati')::int is distinct from 5 then raise exception 'Lotto incompleto';end if;
end$$;
reset role;
do $$begin
 if exists(select from public.bank_reconciliations) or
    not exists(select from public.tesoreria_esiti where transaction_id='af310000-0000-4000-a000-000000000044' and esito<>'automatico')
 then raise exception 'Il classificatore deve sospendere la distinta';end if;
end$$;
savepoint con_nome;
update public.bank_transactions set description='Saldo fattura PAYMENTS-XML',debtor_name='Synthetic imported customer',
 debtor_iban='IT00X0000000000000000000000' where id='af310000-0000-4000-a000-000000000044';
do $$declare es jsonb;begin
 es:=private.tes_classifica('af310000-0000-4000-a000-000000000001','af310000-0000-4000-a000-000000000044');
 if es->>'esito' is distinct from 'proposta' or not exists(select from jsonb_array_elements(es->'candidati') c where c#>>'{righe,0,id}'='af310000-0000-4000-a000-000000000030')
 then raise exception 'La fattura nominata deve restare una proposta, esito %',es->>'esito';end if;
end$$;
-- Percorsi di ricerca con provenienze diverse e lo stesso documento raggiungibile più volte.
set local session_replication_role=replica;
insert into public.quotes(id,company_id,quote_number,created_by)
values ('af310000-0000-4000-a000-000000000091','af310000-0000-4000-a000-000000000001','PREV-X317',
        'af310000-0000-4000-a000-000000000010');
update public.orders set work_address='Via Sintetica 871' where id='af310000-0000-4000-a000-000000000081';
update public.invoices set order_id='af310000-0000-4000-a000-000000000081',
 quote_id='af310000-0000-4000-a000-000000000091'
 where id='af310000-0000-4000-a000-000000000030';
update public.invoices set order_id='af310000-0000-4000-a000-000000000081'
 where company_id='af310000-0000-4000-a000-000000000001' and invoice_number='LAB-1';
update public.invoices set quote_id='af310000-0000-4000-a000-000000000091'
 where company_id='af310000-0000-4000-a000-000000000001' and invoice_number='LAB-2';
set local session_replication_role=origin;
set local request.headers='{"x-azienda-scheda":"af310000-0000-4000-a000-000000000001"}';
set local request.jwt.claim.role='authenticated';
set local request.jwt.claim.sub='af310000-0000-4000-a000-000000000010';
set local request.jwt.claims='{"sub":"af310000-0000-4000-a000-000000000010","role":"authenticated"}';
set local role authenticated;
select public.tes_precedenti('af310000-0000-4000-a000-000000000001','af310000-0000-4000-a000-000000000044','af310000-0000-4000-a000-000000000030');
do $$declare c uuid:='af310000-0000-4000-a000-000000000001';a jsonb;b jsonb;
begin
 a:=public.tes_ricerca_commessa(c,'  sintetica 871 ');
 b:=public.tes_ricerca_commessa(c,'prev-x317');
 if jsonb_array_length(a)<>2 or a#>>'{0,titolo}' is distinct from 'LAB-1'
 or a#>>'{1,titolo}' is distinct from 'PAYMENTS-XML'
 or jsonb_array_length(b)<>2 or b#>>'{0,titolo}' is distinct from 'LAB-2'
 or b#>>'{1,titolo}' is distinct from 'PAYMENTS-XML'
 or public.tes_ricerca_commessa(c,'inesistente-99') is distinct from '[]'::jsonb
 then raise exception 'Risultati di commessa o preventivo errati';end if;
 begin
  perform public.tes_ricerca_commessa('af310000-0000-4000-a000-000000000002','Z89');
  raise exception 'Ricerca consentita su altra azienda';
 exception when insufficient_privilege then null;end;
end $$;
rollback to con_nome;
set local request.headers='{"x-azienda-scheda":"af310000-0000-4000-a000-000000000001"}';
set local request.jwt.claim.role='authenticated';
set local request.jwt.claim.sub='af310000-0000-4000-a000-000000000011';
set local request.jwt.claims='{"sub":"af310000-0000-4000-a000-000000000011","role":"authenticated"}';
set local role authenticated;
do $$
begin
 begin
 perform public.tes_quadro('af310000-0000-4000-a000-000000000001',true);
 raise exception 'Cruscotto accessibile allo staff';
 exception when insufficient_privilege then null;end;
 begin
 perform public.tes_ricerca_commessa('af310000-0000-4000-a000-000000000001','Z89');
 raise exception 'Ricerca consentita allo staff';
 exception when insufficient_privilege then null;end;
 begin
 perform public.tes_conferma_verificata('af310000-0000-4000-a000-000000000001','af310000-0000-4000-a000-000000000044',
 '[{"tipo":"invoice","id":"af310000-0000-4000-a000-000000000030","importo":100}]',null,'distinta','23456','Riga 3 fattura PAYMENTS-XML',100);
 raise exception 'Scrittura permessa a personale senza delega';
 exception when insufficient_privilege then null;end;
end$$;
set local request.jwt.claim.sub='af310000-0000-4000-a000-000000000010';
set local request.jwt.claims='{"sub":"af310000-0000-4000-a000-000000000010","role":"authenticated"}';
do $$
declare c uuid:='af310000-0000-4000-a000-000000000001'; m uuid:='af310000-0000-4000-a000-000000000044';
 righe jsonb:='[{"tipo":"invoice","id":"af310000-0000-4000-a000-000000000030","importo":100}]';
begin
 perform public.tes_precedenti(c,m,'af310000-0000-4000-a000-000000000030');
 if public.tes_ricerca_commessa(c,'Z89')#>>'{0,id}' is distinct from 'af310000-0000-4000-a000-000000000030' then raise exception 'Documento commessa assente';end if;
 perform public.tes_bozza(c,m,'salva',(public.bank_movimento_dettaglio(c,m)#>>'{links,revision}')::int,righe);
 if public.tes_bozza(c,m,'leggi',(public.bank_movimento_dettaglio(c,m)#>>'{links,revision}')::int)<>righe then raise exception 'Bozza non ripristinata';end if;
 begin
  perform public.tes_bozza(c,m,'leggi',-1);
  raise exception 'Bozza obsoleta accettata';
 exception when raise_exception then if sqlerrm not like 'Movimento cambiato%' then raise;end if;end;
 perform public.tes_bozza(c,m,'elimina',(public.bank_movimento_dettaglio(c,m)#>>'{links,revision}')::int);
 if (public.tes_quadro(c,true)->>'totale')::int is distinct from 25001 then raise exception 'Totale fuori azienda';end if;
 if exists(select from public.bank_transactions where company_id='af310000-0000-4000-a000-000000000002') then raise exception 'RLS altra azienda';end if;
 begin
 perform public.tes_conferma_verificata('af310000-0000-4000-a000-000000000002',m,righe,null,'distinta','23456','Riga 3 fattura PAYMENTS-XML',100);
 raise exception 'Permessa altra azienda';
 exception when insufficient_privilege then null;end;
 if exists(select from jsonb_array_elements(public.bank_proposte_movimento(c,m,'PAYMENTS-XML')) x
    where (x->>'forte')::boolean or (x->>'verificato')::boolean)
 then raise exception 'Proposta forte senza controparte';end if;
 begin
 perform public.bank_conferma_lotto(c,gen_random_uuid(),jsonb_build_array(jsonb_build_object(
   'id',m,'mode','documents','rows',righe,'expected_remaining',100,
   'revision',public.bank_movimento_dettaglio(c,m)#>>'{links,revision}')));
 raise exception 'Autorizzato lotto senza prova';
 exception when raise_exception then if sqlerrm not like 'Verifica singolarmente il documento%' then raise;end if;end;
 begin
 perform public.tesoreria_conferma_alternativa(c,m,righe,null);
 raise exception 'Il percorso precedente ha accettato la quota senza prova';
 exception when raise_exception then if sqlerrm not like 'Apri il movimento%' then raise;end if;end;
 perform public.tes_registra_riscontro(c,'af310000-0000-4000-a000-000000000030','LAB-PAGAMENTO-45','Mandato prova',current_date,'Cliente sintetico');
 perform public.tes_registra_riscontro(c,'af310000-0000-4000-a000-000000000030','LAB-PAGAMENTO-45','Mandato prova',current_date,null,true);
 begin
 perform public.tes_conferma_verificata(c,m,righe,null,'distinta','23457','Riga 3 fattura PAYMENTS-XML',100);
 raise exception 'Accettata distinta errata';
 exception when raise_exception then if sqlerrm not like 'Controlla numero distinta%' then raise;end if;end;
 perform public.tes_conferma_verificata(c,m,righe,null,'distinta','23456','Riga 3 fattura PAYMENTS-XML',100);
end$$;
reset role;
do $$begin
 if (select count(*) from private.tes_verifiche where collegamento is not null)<>1 or
    (select count(*) from private.tes_riscontri where revocato_il is not null)<>1 or
    (select sum(matched_amount) from public.bank_reconciliations) is distinct from 100::numeric or
    (select paid_amount from public.invoices where id='af310000-0000-4000-a000-000000000030') is distinct from 100::numeric
 then raise exception 'Contabilità non quadrata'; end if;
end$$;
INSERT INTO public.bank_transactions(company_id,account_id,external_transaction_id,amount,transaction_type,booking_date,description,status,currency,reconciliation_status,reference)
 select company_id,id, 'CONTROL-'||i,210,'credit',current_date,'Bonifico test','booked','EUR','pending','TEST-DUPLICATO'
 from public.bank_accounts cross join generate_series(1,2)i where external_account_id='lab-af310000-0000-4000-a000-000000000001';
select private.tes_giornaliero();
do $$begin
 if (select count(*) from private.tes_controlli where codice='possibile_duplicato' and azienda='af310000-0000-4000-a000-000000000001')<>2 then raise exception 'Duplicati errati';end if;
 if exists(select from private.tes_controlli where movimento='af310000-0000-4000-a000-000000000044') then raise exception 'Falso positivo sul pagamento verificato';end if;
end$$;
rollback;
\echo OK_INTEGRALE
