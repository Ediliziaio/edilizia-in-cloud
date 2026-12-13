-- Solo sul cluster isolato di test-migration-history.py. Tutti gli effetti sono transazionali.
\set ON_ERROR_STOP on
begin;
set local statement_timeout='30s';
set local lock_timeout='3s';
set local session_replication_role=replica;
insert into public.companies(id,name,email,status,payment_method,billing_mode)
select md5('qa-lis-'||n)::uuid,'QA Listini '||n,'qa-lis-'||n||'@example.invalid','active','comped','native' from generate_series(1,2)n;
insert into auth.users(id,email) select md5('qa-actor-'||n)::uuid,'qa-actor-'||n||'@example.invalid' from generate_series(1,4)n;
insert into public.profiles(id,company_id,first_name,last_name,email)
select md5('qa-actor-'||n)::uuid,md5('qa-lis-'||case when n=3 then 2 else 1 end)::uuid,'QA','Listino','qa-actor-'||n||'@example.invalid' from generate_series(1,4)n;
update public.profiles set customer_type='appaltatore' where id in (md5('qa-actor-2')::uuid,md5('qa-actor-4')::uuid);
insert into public.user_roles(user_id,role) select md5('qa-actor-'||n)::uuid,'company_admin' from unnest(array[1,3])n;
insert into public.anagrafica_azienda(company_id,ragione_sociale,partita_iva,codice_fiscale,indirizzo_via,indirizzo_cap,indirizzo_comune,indirizzo_provincia)
values(md5('qa-lis-1')::uuid,'QA Demo','00000000000','00000000000','Via Test 1','00100','Roma','RM');
insert into public.company_feature_overrides(company_id,feature_key,is_enabled)
select md5('qa-lis-'||n)::uuid,'preventivi_analisi_costi',true from generate_series(1,2)n;
set local session_replication_role=origin;
select set_config('request.jwt.claim.sub',md5('qa-actor-1')::uuid::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',auth.uid(),'role','authenticated')::text,true);
set local role authenticated;
savepoint storico_fasi;
reset role;
set local session_replication_role=replica;
insert into public.orders(id,company_id,description,order_code)
values(md5('storico')::uuid,md5('qa-lis-1')::uuid,'QA storico','QA-ST');
insert into public.order_work_phases(id,company_id,order_id,name,status,completata_il,position)
select md5('fase'||n)::uuid,md5('qa-lis-1')::uuid,md5('storico')::uuid,'QA','completata',now(),n from generate_series(1,2)n;
insert into public.order_work_subphases(id,phase_id,name,fatta,fatta_il,quantita_fatta,quantita_contratto)
select md5('sotto'||n)::uuid,md5('fase'||n)::uuid,'QA',true,now(),10,10 from generate_series(1,2)n;
insert into public.order_work_phase_voci(company_id,order_id,phase_id,subphase_id,descrizione,origine,origine_id,origine_codice,quantita,unita)
select md5('qa-lis-1')::uuid,md5('storico')::uuid,md5('fase'||n)::uuid,md5('sotto'||n)::uuid,'QA','piano',gen_random_uuid(),'FASE'||n,10,'mq' from generate_series(1,2)n;
insert into public.company_costs(company_id,order_id,order_work_phase_id,name,due_date,amount)
select md5('qa-lis-1')::uuid,md5('storico')::uuid,md5('fase'||n)::uuid,'QA fase '||n,current_date,100*n from generate_series(1,2)n;
set local session_replication_role=origin;
set local role authenticated;
do $storico$
declare r jsonb;
begin
 for i in 1..2 loop
  r:=public.preventivo_riferimenti_storici(md5('qa-lis-1')::uuid,'FASE'||i,'',null,null);
  if jsonb_array_length(r) is distinct from 1 or (r#>>'{0,costi,altri}')::numeric is distinct from 100*i
     or r#>>'{0,vendutoUnitario}' is not null then raise exception 'Costo di fase errato %',r; end if;
 end loop;
end $storico$;
reset role;
set local session_replication_role=replica;
insert into public.company_costs(company_id,order_id,name,due_date,amount)
values(md5('qa-lis-1')::uuid,md5('storico')::uuid,'Spesa non assegnata',current_date,50);
set local session_replication_role=origin;
set local role authenticated;
do $$begin
 if public.preventivo_riferimenti_storici(md5('qa-lis-1')::uuid,'FASE1','',null,null) is distinct from '[]'::jsonb then
  raise exception 'Costo non assegnato ammesso nello storico';
 end if;
end$$;
rollback to storico_fasi;
select 'OK storico per fase 100/200 e costo ambiguo escluso';
do $modelli$
declare
 c uuid:=md5('qa-lis-1')::uuid; altro uuid:=md5('qa-lis-2')::uuid;
 dati jsonb:='{"misure":{},"righe":[{"nome":"QA"}]}';
begin
 insert into public.computo_modelli_lavoro(company_id,nome,versione,contenuto) values(c,'QA',1,dati);
 begin
  insert into public.computo_modelli_lavoro(company_id,nome,versione,contenuto) values(c,'qa',1,dati);
  raise exception 'Collisione non rilevata';
 exception when sqlstate 'PT409' or unique_violation then null;end;
 insert into public.computo_modelli_lavoro(company_id,nome,versione,contenuto) values(c,'QA',2,dati);
 if (select count(*) from public.computo_modelli_lavoro where company_id=c and created_by=auth.uid())<>2 then raise exception 'Storico perso';end if;
 begin
  update public.computo_modelli_lavoro set versione=3 where versione=1;
  raise exception 'Modifica ammessa';
 exception when insufficient_privilege then null;end;
 begin
  insert into public.computo_modelli_lavoro(company_id,nome,versione,contenuto) values(altro,'QA',1,dati);
  raise exception 'Scrittura altra azienda';
 exception when insufficient_privilege then null;end;
end $modelli$;
select set_config('request.jwt.claim.sub',md5('qa-actor-3')::uuid::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',auth.uid(),'role','authenticated')::text,true);
do $$begin if exists(select from public.computo_modelli_lavoro) then raise exception 'Modello visibile ad altra azienda';end if;end$$;
select set_config('request.jwt.claim.sub',md5('qa-actor-1')::uuid::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',auth.uid(),'role','authenticated')::text,true);
do $articoli$
declare
 c uuid:=md5('qa-lis-1')::uuid; famiglia uuid:=gen_random_uuid(); articolo uuid:=gen_random_uuid();
 fornitore uuid; listino jsonb; ordine uuid; commessa uuid; costo numeric; lotto jsonb; prezzi numeric[];
begin
 insert into public.article_families(id,company_id,nome,codice,vertical,unit_of_measure,prezzo_base_vendita)
 values(famiglia,c,'Piastrella QA','QA-TILE','edilizia','pz',20);
 insert into public.article_templates(id,company_id,name,family_id,unit_of_measure,prezzo_vendita)
 values(articolo,c,'Piastrella QA',famiglia,'pz',20);
 foreach costo in array array[12,10,11] loop
   insert into public.suppliers(company_id,name) values(c,'QA fornitore '||costo) returning id into fornitore;
   select jsonb_agg(jsonb_build_object('id',gen_random_uuid(),'codice','QA-'||n,'descrizione','Articolo QA '||n,
     'unita','pz','prezzo',costo,'sconto_pct',0,'sort_order',n)) into lotto from generate_series(1,251)n;
   listino:=public.salva_voci_listino_fornitore(c,fornitore,null,null,lotto);
   if (listino->>'totale')::int is distinct from 251 then raise exception 'Lotto incompleto';end if;
   begin
     perform public.salva_voci_listino_fornitore(c,fornitore,(listino->>'id')::uuid,(listino->>'revisione')::bigint,lotto||jsonb_build_array(lotto->0));
     raise exception 'Doppione accettato';
   exception when invalid_parameter_value then null;end;
   if (select count(*) from public.listino_fornitore_voci where listino_id=(listino->>'id')::uuid)<>251 then raise exception 'Import parziale';end if;
   select prezzo into strict costo from public.listino_fornitore_voci where listino_id=(listino->>'id')::uuid and codice='QA-1';
   insert into public.orders(company_id,description,total_amount) values(c,'Commessa QA '||costo,20) returning id into commessa;
   insert into public.purchase_orders(company_id,supplier_id,oda_number,order_id) values(c,fornitore,'QA-'||costo,commessa) returning id into ordine;
   insert into public.purchase_order_items(company_id,purchase_order_id,description,article_template_id,quantity,unit_price)
   values(c,ordine,'Piastrella QA',articolo,1,costo);
 end loop;
 select array_agg(i.unit_price order by i.unit_price) into prezzi from public.purchase_order_items i
 join public.purchase_orders p on p.id=i.purchase_order_id and p.company_id=i.company_id where i.article_template_id=articolo and i.company_id=c
 having count(distinct p.supplier_id)=3 and count(distinct p.order_id)=3;
 if prezzi is distinct from array[10,11,12]::numeric[] or (select prezzo_vendita from public.article_templates where id=articolo) is distinct from 20
 then raise exception 'Acquisti o prezzo di vendita errati';end if;
 raise notice 'OK articolo unico, tre fornitori, tre commesse, tre lotti da 251 voci e doppioni respinti';
end $articoli$;
do $qa$
declare
 delegata text; esito_delegato jsonb;
 c uuid:=md5('qa-lis-1')::uuid; cliente uuid:=md5('qa-actor-2')::uuid;
 d uuid:=gen_random_uuid(); sicurezza uuid; o uuid:=gen_random_uuid(); k uuid:=gen_random_uuid(); t uuid:=gen_random_uuid();
 atid uuid:=gen_random_uuid(); contratto uuid:=gen_random_uuid(); q uuid:=gen_random_uuid(); voce uuid:=gen_random_uuid();
 misura uuid:=gen_random_uuid(); passivo uuid:=gen_random_uuid(); riga uuid:=gen_random_uuid();
 operaio uuid; report uuid; analisi uuid; ora uuid; nc uuid:=gen_random_uuid();
 attivo uuid; acquisto uuid:=gen_random_uuid(); doc uuid:=gen_random_uuid(); pagamento uuid:=gen_random_uuid(); incasso uuid:=gen_random_uuid();
 ce jsonb; quadro jsonb; prezzo jsonb; costo numeric; vendita numeric; totale numeric;
begin
 insert into public.subappaltatori(id,company_id,ragione_sociale) values(d,c,'QA Beta');
 insert into public.tariffe_aziendali(id,company_id,tipo,nome,codice,unita,unita_fatturazione,prezzo_vendita,costo_interno,attivo,attiva)
 values(t,c,'manodopera','Posa QA','QA-PAV','mq','mq',50,22,true,true);
 perform public.listino_ditta_salva(d,'2026-01-01',jsonb_build_array(jsonb_build_object('tariffa_id',t,'costo',25,'atteso',null)));
 select v.costo into strict costo from public.tariffa_costi_varianti v where v.tariffa_id=t and v.subappaltatore_id=d and v.attivo;
 if costo is distinct from 25 then raise exception 'Costo ditta';end if;
 raise notice 'OK tariffa e costo ditta';
 insert into public.appalto_contratti(id,company_id,committente_id,nome,valido_dal,attivo)
 values(k,c,cliente,'QA Alfa','2026-01-01',true);
 insert into public.appalto_tariffe(id,company_id,contratto_id,tipo,descrizione,unita_misura,prezzo_unitario,tariffa_id,attivo,ordine)
 values(atid,c,k,'lavorazione','Posa QA','mq',42,t,true,1);
 insert into public.orders(id,company_id,customer_id,description,total_amount,vat_rate,appalto_contratto_id,order_type,valorizzazione)
 values(o,c,cliente,'Pavimentazione QA',42000,0,k,'appaltatore_lavoro','a_misura');
 prezzo:=public.prezzo_voce_commessa(o,t,'2026-01-10');
 vendita:=(prezzo->>'prezzo')::numeric;
 if vendita is distinct from 42 or prezzo->>'fonte' is distinct from 'committente' then raise exception 'Prezzo cliente inatteso';end if;
 declare
  secondo uuid:=md5('qa-actor-4')::uuid; k2 uuid:=gen_random_uuid(); o2 uuid:=gen_random_uuid(); esito jsonb;
 begin
  insert into public.appalto_contratti(id,company_id,committente_id,nome,valido_dal,attivo)
  values(k2,c,secondo,'QA Delta','2026-01-01',true);
  insert into public.appalto_tariffe(id,company_id,contratto_id,tipo,descrizione,unita_misura,prezzo_unitario,tariffa_id,attivo,ordine)
  values(gen_random_uuid(),c,k2,'lavorazione','Posa QA','mq',57,t,true,1);
  insert into public.orders(id,company_id,customer_id,description,total_amount,vat_rate,appalto_contratto_id,order_type,valorizzazione)
  values(o2,c,secondo,'Pavimentazione Delta',57000,0,k2,'appaltatore_lavoro','a_misura');
  esito:=public.prezzo_voce_commessa(o2,t,'2026-01-10');
  if (esito->>'prezzo')::numeric is distinct from 57 or esito->>'fonte' is distinct from 'committente'
    or (public.prezzo_voce_commessa(o,t,'2026-01-10')->>'prezzo')::numeric is distinct from 42
  then raise exception 'Prezzi confusi tra due committenti'; end if;
  raise notice 'OK stessa voce per due committenti 42/57/42';
 end;
 select substring(prosrc from 'private[.](commercial_rls_rpc_[0-9]+)') into strict delegata
 from pg_proc where oid='public.prezzo_voce_commessa(uuid,uuid,date)'::regprocedure;
 if delegata is null or has_function_privilege('anon','private.prezzo_voce_commessa_raw(uuid,uuid,date)','execute') then
   raise exception 'Delega o permessi anomali sulla funzione di prezzo';
 end if;
 execute format('select private.%I($1,$2,$3)',delegata) into esito_delegato using o,t,date '2026-01-10';
 if (esito_delegato->>'prezzo')::numeric is distinct from 42 then raise exception 'Tariffa non disponibile nella RPC delegata';end if;
 perform set_config('qa.ordine',o::text,true);
 perform set_config('qa.tariffa',t::text,true);
 raise notice 'OK ramo delegato, vendita cliente 42, costo ditta 25';
 select id into sicurezza from public.subappaltatori_sicurezza where company_id=c and campo_subappaltatore_id=d;
 if sicurezza is null then
   insert into public.subappaltatori_sicurezza(company_id,campo_subappaltatore_id,ragione_sociale) values(c,d,'QA Beta') returning id into sicurezza;
 end if;
 insert into public.contratti_subappalto(id,company_id,subappaltatore_id,order_id,numero_contratto,descrizione_lavori,importo_contrattuale,ritenuta_garanzia_pct)
 values(contratto,c,sicurezza,o,'QA-001','Posa QA',1000*costo,0);
 perform public.subappalto_quadro_registra(c,contratto,q,jsonb_build_array(jsonb_build_object('id',voce,'descrizione','Posa QA','base','misura','unita','mq','quantita',1000,'prezzo',costo)),
 'sal_periodici',30,'Prima impostazione QA',1000*costo);
 perform public.subappalto_misura_registra(c,q,voce,misura,'2026-01-10',430,'Rilievo QA di posa');
 perform public.subappalto_misura_verifica(c,misura,1,420,'Verifica parziale QA');
 perform public.subappalto_sal_da_misure(c,contratto,passivo,array[misura],'2026-01-31',0,'SAL QA');
 perform public.subappalto_sal_da_misure(c,contratto,passivo,array[misura],'2026-01-31',0,'SAL QA');
 select sum(importo_lordo) into totale from public.sal_subappaltatori where contratto_id=contratto;
 if totale is distinct from 10500 then raise exception 'SAL passivo non coerente';end if;
 raise notice 'OK approvazione 420 su 430, SAL passivo 10500, ritentativo senza duplicati';
 insert into public.appalto_rendiconto_righe(id,company_id,order_id,data,tariffa_id,descrizione,unita_misura,prezzo_unitario,quantita,origine,stato,created_by,prezzo_fonte)
 values(riga,c,o,'2026-01-10',atid,'Posa QA','mq',vendita,400,'manuale','bozza',auth.uid(),'committente');
 update public.appalto_rendiconto_righe set stato='confermata',confermata_da=auth.uid(),confermata_at=now() where id=riga;
 perform public.appalto_sal_crea(cliente,'2026-01-01','2026-01-31',o,'SAL QA');
 if (select sum(s.totale) from public.appalto_sal s where order_id=o) is distinct from 16800 then raise exception 'SAL attivo non coerente';end if;
 begin
   perform public.appalto_sal_crea(cliente,'2026-01-01','2026-01-31',o,'SAL QA');
   raise exception 'Riutilizzo quantità clientela';
 exception when invalid_parameter_value then null;end;
 raise notice 'OK SAL attivo 16800, seconda generazione rifiutata';
 perform public.listino_ditta_salva(d,'2026-03-01',jsonb_build_array(jsonb_build_object('tariffa_id',t,'costo',28)));
 if (select prezzo_unitario from public.subappalto_misure where id=misura) is distinct from 25
 or (select importo_lordo from public.sal_subappaltatori where id=passivo) is distinct from 10500 then raise exception 'Prezzo storico alterato';end if;
 raise notice 'OK prezzi storici su misura e SAL';
 perform public.subappalto_variante_registra(c,contratto,26000,0,'Ampliamento autorizzato QA');
 if (select importo_contrattuale from public.contratti_subappalto where id=contratto) is distinct from 26000
 or (select importo_lordo from public.sal_subappaltatori where id=passivo) is distinct from 10500 then raise exception 'Variante errata'; end if;
 raise notice 'OK variante contrattuale, storico invariato';
 update public.sal_subappaltatori set stato='verificato' where id=passivo;
 insert into public.fatture_ricevute(id,company_id,cedente_ragione_sociale,numero_fattura,data_fattura,imponibile_totale,totale_documento,tipo_documento,stato)
 values(acquisto,c,'QA Beta','QA-BETA-01','2026-01-31',10500,10500,'TD01','letta');
 perform public.subappalto_collega_fattura(acquisto,contratto,passivo,'manuale','subappalto_controllo_fattura','[]',false);
 if (select sal_subappaltatore_id from public.fatture_ricevute where id=acquisto) is distinct from passivo then raise exception 'Fattura non associata'; end if;
 raise notice 'OK fattura passiva';
 perform public.registra_pagamento_sal_sub(passivo,pagamento,1500,'2026-02-01','bonifico');
 perform public.registra_pagamento_sal_sub(passivo,pagamento,1500,'2026-02-01','bonifico');
 if (select pagato_registrato from public.sal_subappaltatori where id=passivo) is distinct from 1500 then raise exception 'Pagamento parziale'; end if;
 raise notice 'OK pagamento parziale e ripetizione';
 select id into strict attivo from public.appalto_sal where order_id=o;
 update public.appalto_sal set stato='inviato' where id=attivo;
 update public.appalto_sal set stato='approvato',accettato_da_nome='QA Alfa',accettato_come='carta',accettato_il=current_date where id=attivo;
 insert into public.documenti_fiscali(id,company_id,ordine_id,tipo,numero,numero_progressivo,anno,data_emissione,stato,imponibile_totale,totale_documento,totale_da_pagare,importo_pagato)
 values(doc,c,o,'fattura','Bozza QA',0,2026,'2026-01-31','bozza',16800,16800,16800,0);
 update public.documenti_fiscali set cliente_snapshot='{"ragione_sociale":"QA Alfa","partita_iva":"00000000000"}',righe='[{"descrizione":"Posa QA","quantita":400,"prezzo_unitario":42,"imponibile":16800,"aliquota_iva":0}]' where id=doc;
 perform public.appalto_sal_collega_fattura(attivo,doc);
 perform public.documento_emetti(doc);
 if (select stato from public.appalto_sal where id=attivo) is distinct from 'fatturato' then raise exception 'Stato fattura cliente';end if;
 raise notice 'OK fattura attiva associata';
 perform public.registra_incasso_singolo_idempotente(c,doc,incasso,3000,'bonifico','2026-02-01',null,null);
 perform public.registra_incasso_singolo_idempotente(c,doc,incasso,3000,'bonifico','2026-02-01',null,null);
 if (select importo_pagato from public.documenti_fiscali where id=doc) is distinct from 3000 then raise exception 'Incasso parziale';end if;
 raise notice 'OK incasso parziale e ripetizione';
 insert into public.documenti_fiscali(id,company_id,ordine_id,tipo,numero,numero_progressivo,anno,data_emissione,stato,imponibile_totale,totale_documento,totale_da_pagare,cliente_snapshot,righe)
 values(nc,c,o,'nota_credito','Bozza NC QA',0,2026,'2026-02-02','bozza',100,100,100,'{"ragione_sociale":"QA Alfa","partita_iva":"00000000000"}','[{"descrizione":"Rettifica QA","quantita":1,"prezzo_unitario":100,"imponibile":100,"aliquota_iva":0}]');
 update public.documenti_fiscali set documento_correlato_id=doc where id=nc;
 perform public.documento_emetti(nc);
 if (select sum(segno*imponibile) from public.v_cg_fatture_emesse where company_id=c and order_id=o) is distinct from 16700 then raise exception 'Saldo ricavi dopo NC errato';end if;
 raise notice 'OK nota di credito e ricavi netti 16700';
 ce:=public.cg_get_conto_economico_riclassificato(c,2026);
 quadro:=public.commessa_quadro_pagamenti(o);
 if (select (v->>'valore')::numeric from jsonb_array_elements(ce->'voci') v where v->>'codice'='01') is distinct from 16700
 or (ce#>>'{meta,costi_non_classificati}')::numeric is distinct from 10500
 or jsonb_array_length(quadro->'uscite') is distinct from 1
 or (quadro#>>'{uscite,0,importo}')::numeric is distinct from 10500
 or (quadro#>>'{uscite,0,pagato}')::numeric is distinct from 1500
 or (quadro#>>'{uscite,0,residuo}')::numeric is distinct from 9000
 then raise exception 'Disallineamento conto economico o quadro pagamenti'; end if;
 if (quadro#>>'{crediti_misura,fatturato}')::numeric is distinct from 16700
 or (quadro#>>'{crediti_misura,incassato}')::numeric is distinct from 3000
 or (quadro#>>'{crediti_misura,residuo}')::numeric is distinct from 13700
 then raise exception 'Crediti a misura incoerenti'; end if;
 raise notice 'OK CE e uscite, crediti misura 16700/3000/13700';
 if (select sum(importo_imponibile) from public.v_cg_ricavi_classificati where company_id=c and order_id=o) is distinct from 16700
 or (select sum(amount) from public.company_costs where order_id=o) is distinct from 10500
 or (select amount from public.company_costs where id=(select company_cost_id from public.fatture_ricevute where id=acquisto)) is distinct from 10500
 then raise exception 'Disallineamento tra costi e ricavi della commessa'; end if;
 raise notice 'OK costo unico da SAL e fattura, ricavi al netto della nota';
 insert into public.analisi_prezzo(company_id,tariffa_id,created_by) values(c,t,auth.uid()) returning id into analisi;
 insert into public.analisi_prezzo_componenti(company_id,analisi_id,tipo,descrizione,unita,quantita,prezzo_unitario)
 values(c,analisi,'materiale','Piastrella','mq',1,18),(c,analisi,'manodopera','Posa','h',0.5,24),
 (c,analisi,'nolo','Attrezzature','h',1,3),(c,analisi,'altro','Accessori','pz',1,2);
 select sum(quantita*prezzo_unitario) into totale from public.analisi_prezzo_componenti where analisi_id=analisi;
 if totale is distinct from 35 or (50-totale)*100/50<>30 then raise exception 'Analisi lavorazione errata';end if;
 raise notice 'OK lavorazione composta 35 su 50';
 insert into public.employees(company_id,first_name,last_name,costo_orario,user_id) values(c,'QA','Operaia',22,auth.uid()) returning id into operaio;
 insert into public.tariffe_aziendali(company_id,tipo,nome,codice,unita,unita_fatturazione,prezzo_vendita,costo_interno,attivo,attiva)
 values(c,'manodopera','Operaio QA','QA-ORE','h','h',38,22,true,true) returning id into ora;
 begin
   insert into public.campo_rapportini(company_id,order_id,user_id,role_type,data_lavoro,stato,ore_lavorate)
   values(c,o,auth.uid(),'employee',current_date,'inviato',8);
   raise exception 'Rapportino senza incarico accettato';
 exception when insufficient_privilege then null;end;
 insert into public.order_employees(order_id,employee_id,hourly_rate,hours_worked) values(o,operaio,22,0);
 insert into public.campo_rapportini(company_id,order_id,user_id,role_type,data_lavoro,stato,ore_lavorate,presenze)
 values(c,o,auth.uid(),'employee',current_date,'inviato',8,jsonb_build_array(jsonb_build_object('employee_id',operaio,'nome','QA Operaia','ore',8))) returning id into report;
 prezzo:=public.rapportino_quadro_economico(report);
 if (prezzo#>>'{persone,0,costo}')::numeric is distinct from 176 then raise exception 'Costo rapportino errato %',prezzo->'persone';end if;
 raise notice 'OK rapportino 8 ore, costo 176';
 insert into public.tariffe_aziendali(company_id,tipo,nome,codice,unita,unita_fatturazione,prezzo_vendita,costo_interno,attivo,attiva)
 values(c,'manodopera','Scaduta QA','QA-EXP','h','h',null,22,true,true) returning id into ora;
 insert into public.appalto_tariffe(company_id,contratto_id,tipo,descrizione,unita_misura,prezzo_unitario,tariffa_id,attivo,ordine,valido_dal,valido_al)
 values(c,k,'manodopera','Scaduta QA','ora',38,ora,true,2,'2026-01-01','2026-01-31');
 if (public.prezzo_voce_commessa(o,ora,'2026-01-31')->>'prezzo')::numeric is distinct from 38
 or public.prezzo_voce_commessa(o,ora,'2026-02-01')->>'fonte' is distinct from 'mancante'
 or public.prezzo_voce_commessa(o,ora,'2026-02-01')->'prezzo' is distinct from 'null'::jsonb then raise exception 'Scadenza non rispettata'; end if;
 raise notice 'OK tariffa valida fino alla scadenza, poi prezzo assente';
end $qa$;
set constraints all immediate;
select set_config('request.jwt.claim.sub',md5('qa-actor-3')::uuid::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',auth.uid(),'role','authenticated')::text,true);
do $$begin
 if exists(select from public.tariffe_aziendali where company_id=md5('qa-lis-1')::uuid)
 or exists(select from public.appalto_sal where company_id=md5('qa-lis-1')::uuid)
 or exists(select from public.sal_subappaltatori where company_id=md5('qa-lis-1')::uuid)
 then raise exception 'Dati altra azienda visibili'; end if;
 if private.prezzo_voce_commessa_raw(current_setting('qa.ordine')::uuid,current_setting('qa.tariffa')::uuid,date '2026-01-10') is not null then
   raise exception 'Prezzo visibile da altra azienda';
 end if;
 raise notice 'OK isolamento altra azienda';
end$$;
rollback;
