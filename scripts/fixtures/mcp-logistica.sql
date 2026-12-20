-- Verifica transazionale sullo schema completo nel contenitore senza rete.
begin;
set local session_replication_role=replica;
insert into companies(id,name,email,status,payment_method) values('d2000000-0000-4000-a000-000000000002','Collaudo logistica','logistica@example.test','active','comped');
insert into auth.users(id) values ('80000000-0000-4000-a000-000000000001');
insert into profiles(id,company_id,first_name,last_name,email) values ('80000000-0000-4000-a000-000000000001','d2000000-0000-4000-a000-000000000002','Test','Logistica','logistica@example.test');
insert into user_roles(user_id,role) values ('80000000-0000-4000-a000-000000000001','company_admin');
insert into warehouses(company_id,name,is_default,is_active) values('d2000000-0000-4000-a000-000000000002','Magazzino QA',true,true);
set local session_replication_role=origin;
SET LOCAL request.jwt.claim.sub='80000000-0000-4000-a000-000000000001';
SET LOCAL request.jwt.claims='{"sub":"80000000-0000-4000-a000-000000000001","role":"authenticated"}';
SET LOCAL request.headers='{"x-azienda-scheda":"d2000000-0000-4000-a000-000000000002"}';
CREATE TEMP TABLE qa_ids AS SELECT gen_random_uuid() supplier_id,gen_random_uuid() order_id,gen_random_uuid() stock_id,
gen_random_uuid() order_item_id,gen_random_uuid() po_id,gen_random_uuid() poi_id,gen_random_uuid() invoice_id,
gen_random_uuid() ddt_id,gen_random_uuid() ddt_riga_id,gen_random_uuid() receive_key,gen_random_uuid() invoice_key,
gen_random_uuid() ddt_key,w.id warehouse_id FROM public.warehouses w
WHERE w.company_id='d2000000-0000-4000-a000-000000000002' ORDER BY w.is_default DESC,w.id LIMIT 1;
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM qa_ids) THEN RAISE EXCEPTION 'Magazzino sintetico assente'; END IF; END $$;
INSERT INTO public.suppliers(id,company_id,name) SELECT supplier_id,'d2000000-0000-4000-a000-000000000002','Fornitore QA' FROM qa_ids;
INSERT INTO public.orders(id,company_id,description,order_code) SELECT order_id,'d2000000-0000-4000-a000-000000000002','Collaudo QA','QA-'||order_id FROM qa_ids;
INSERT INTO public.warehouse_stock(id,company_id,warehouse_id,name,quantity,unit_cost,unita_misura,tracking_mode) SELECT stock_id,'d2000000-0000-4000-a000-000000000002',warehouse_id,'Articolo QA',0,10,'pz','serialized' FROM qa_ids;
INSERT INTO public.order_items(id,order_id,name,quantity,stock_item_id,unita_misura,purchase_price) SELECT order_item_id,order_id,'Posizione QA',2,stock_id,'pz',10 FROM qa_ids;
INSERT INTO public.purchase_orders(id,company_id,supplier_id,oda_number,status,order_id,delivery_warehouse_id) SELECT po_id,'d2000000-0000-4000-a000-000000000002',supplier_id,'QA-'||po_id,'confermato',order_id,warehouse_id FROM qa_ids;
INSERT INTO public.purchase_order_items(id,company_id,purchase_order_id,order_item_id,stock_item_id,description,quantity,unit_of_measure,unit_price) SELECT poi_id,'d2000000-0000-4000-a000-000000000002',po_id,order_item_id,stock_id,'Posizione QA',2,'pz',10 FROM qa_ids;
INSERT INTO public.fatture_ricevute(id,company_id,cedente_ragione_sociale,numero_fattura,data_fattura,fornitore_id,righe) SELECT invoice_id,'d2000000-0000-4000-a000-000000000002','Fornitore QA','QA-'||invoice_id,CURRENT_DATE,supplier_id,'[{"numero_linea":1,"quantita":2,"unita_misura":"pz","imponibile":40}]'::jsonb FROM qa_ids;
INSERT INTO public.fatture_ricevute(company_id,cedente_ragione_sociale,numero_fattura,data_fattura,fornitore_id,tipo_documento,righe)
SELECT 'd2000000-0000-4000-a000-000000000002','Fornitore QA','NC-QA',CURRENT_DATE,supplier_id,'TD04','[{"numero_linea":3,"quantita":1,"unita_misura":"pz","imponibile":20}]'::jsonb FROM qa_ids;
GRANT SELECT ON qa_ids TO authenticated;
SET LOCAL ROLE authenticated;
savepoint prima;
-- Le colonne lette via PostgREST devono essere accessibili nella sessione personale.
select id,numero_fattura,cedente_ragione_sociale,data_fattura,stato,fornitore_id,righe from fatture_ricevute limit 0;
select id,stock_item_id,quantity,quantity_received,warehouse_id,unit_of_measure,ripartito,destinazioni_previste,misura_tipo,updated_at from purchase_order_items limit 0;
select id,quantita,unita_misura,tipo,consegna_origine_id,destinazione,warehouse_id,order_id,stock_item_id,purchase_order_item_id from ddt_consegne limit 0;
select id,name,quantity,unita_misura,tracking_mode,requires_warranty from warehouse_stock limit 0;
select id,stock_item_id,serial_number,status,warehouse_id,warranty_expires_at from stock_units limit 0;
do $$
declare x record; payload jsonb; esito jsonb; pagina jsonb; rid uuid; quota uuid; nota uuid; rettifica uuid:=gen_random_uuid(); rientro uuid:=gen_random_uuid();
begin
 select * into x from qa_ids;
 perform public.programmazione_calendario('d2000000-0000-4000-a000-000000000002',current_date,current_date,true);
 payload:=jsonb_build_array(jsonb_build_object('stock_item_id',x.stock_id,'oda_item_id',x.poi_id,'quantity',2,'expected_received',0,'serial_numbers','["QA1","QA2"]'::jsonb));
 for n in 1..2 loop
  esito:=public.warehouse_receive_oda_autonoma(x.po_id,x.warehouse_id,payload,current_date,x.receive_key,null);
  if esito->>'created_units' is distinct from '2' or esito->>'shipped_items' is distinct from '1' then raise exception 'Carico errato %',esito; end if;
 end loop;
 if (select count(*) from stock_units where stock_item_id=x.stock_id)<>2 then raise exception 'Matricole duplicate o non visibili'; end if;
 perform public.fattura_ddt_riepilogo(x.invoice_id);
 pagina:=public.fattura_ricezioni_autonome_candidati(x.invoice_id,'1',null);
 rid:=(pagina#>>'{candidati,0,ricezione_id}')::uuid;
 if rid is null or pagina#>>'{candidati,0,unita_da_verificare}' is distinct from 'false' or pagina#>>'{candidati,0,compatibile}' is distinct from 'true'
 or pagina#>>'{candidati,0,puo_collegare}' is distinct from 'true' then raise exception 'Candidato errato %',pagina; end if;
 for n in 1..2 loop
  esito:=public.fattura_collega_ricezione_autonoma(x.invoice_id,'1',rid,1,x.invoice_key,true);
  if esito->>'collegamento_id' is null then raise exception 'Collegamento assente'; end if;
 end loop;
 pagina:=public.fattura_ricezioni_autonome_candidati(x.invoice_id,'1',null);
 if (pagina#>>'{riga,residuo}')::numeric is distinct from 1 or (pagina#>>'{candidati,0,residuo_ricezione}')::numeric is distinct from 1 then raise exception 'Residui errati %',pagina; end if;
 quota:=(pagina#>>'{candidati,0,quote,0,quota_id}')::uuid;
 pagina:=public.fattura_ricezione_note_candidati(quota,null,null);
 nota:=(pagina#>>'{candidati,0,nota_id}')::uuid;
 if nota is null or pagina->>'unita_da_verificare' is distinct from 'false' then raise exception 'Nota non disponibile %',pagina; end if;
 for n in 1..2 loop
  esito:=public.fattura_rettifica_ricezione_autonoma(quota,1,'Nota di prova',nota,'3',rettifica,true);
  if esito->>'rettifica_id' is null then raise exception 'Rettifica non registrata'; end if;
 end loop;
 pagina:=public.fattura_ricezioni_autonome_candidati(x.invoice_id,'1',null);
 if (pagina#>>'{candidati,0,quote,0,residuo}')::numeric is distinct from 0 then raise exception 'Quota residua incoerente'; end if;
 perform public.warehouse_register_uscita_v2(x.warehouse_id,jsonb_build_object('tipo','cantiere','order_id',x.order_id),
 jsonb_build_array(jsonb_build_object('stock_item_id',x.stock_id,'order_item_id',x.order_item_id,'quantity',1,'serial_numbers','["QA1"]'::jsonb)),gen_random_uuid(),null,null);
 pagina:=public.warehouse_return_candidates_v2(x.order_id);
 if pagina#>>'{0,serials,0,serial_number}' is distinct from 'QA1' or pagina#>>'{0,blocked}' is not null then raise exception 'Rientro non disponibile %',pagina; end if;
 for n in 1..2 loop
  esito:=public.warehouse_return_material_v2(x.order_id,x.stock_id,x.order_item_id,1,'["QA1"]'::jsonb,rientro,0);
  if (esito->>'avanzano')::numeric is distinct from 0 then raise exception 'Rientro errato %',esito; end if;
 end loop;
 if (select quantity from warehouse_stock where id=x.stock_id) is distinct from 2 or (select count(*) from stock_units where stock_item_id=x.stock_id and status='available')<>2 then raise exception 'Giacenza incoerente'; end if;
end $$;
reset role;
INSERT INTO public.ddt_ricezione(id,company_id,purchase_order_id,warehouse_id,numero_ddt,supplier_id) SELECT ddt_id,'d2000000-0000-4000-a000-000000000002',po_id,warehouse_id,'DDT-QA',supplier_id FROM qa_ids;
INSERT INTO public.ddt_righe(id,company_id,ddt_ricezione_id,descrizione,unita_misura,quantita,purchase_order_item_id) SELECT ddt_riga_id,'d2000000-0000-4000-a000-000000000002',ddt_id,'Posizione QA','pz',2,poi_id FROM qa_ids;
set local role authenticated;
do $$
declare x record; pagina jsonb; c jsonb; esito jsonb;
begin
 select * into x from qa_ids;
 pagina:=public.ricezione_autonoma_candidati_ddt(x.po_id,null,null);
 c:=pagina#>'{candidati,0}';
 if c->>'compatibile' is distinct from 'true' or c->>'unita_da_verificare' is distinct from 'false' or c->>'esclusa' is distinct from 'false' then raise exception 'Bolla non abbinabile %',pagina; end if;
 for n in 1..2 loop
  esito:=public.ricezione_autonoma_collega_ddt(x.ddt_id,x.ddt_riga_id,(c->>'ricezione_id')::uuid,2,2,2,x.ddt_key);
  if esito->>'collegamento_id' is null then raise exception 'Associazione assente'; end if;
 end loop;
 if (select quantity from warehouse_stock where id=x.stock_id) is distinct from 2 or (select quantita from public.ddt_ricezioni_documentali_riepilogo(x.ddt_id) where riga_id=x.ddt_riga_id) is distinct from 2 then raise exception 'Doppio carico o documento assente'; end if;
end $$;
rollback to prima;
reset role;
update warehouse_stock set tracking_mode='fungible' where id=(select stock_id from qa_ids);
INSERT INTO public.ddt_ricezione(id,company_id,purchase_order_id,warehouse_id,numero_ddt,supplier_id) SELECT ddt_id,'d2000000-0000-4000-a000-000000000002',po_id,warehouse_id,'DDT-QA',supplier_id FROM qa_ids;
INSERT INTO public.ddt_righe(id,company_id,ddt_ricezione_id,descrizione,unita_misura,quantita,purchase_order_item_id) SELECT ddt_riga_id,'d2000000-0000-4000-a000-000000000002',ddt_id,'Posizione QA','pz',2,poi_id FROM qa_ids;
set local role authenticated;
do $$
declare x record; riga jsonb; origine uuid; chiave uuid:=gen_random_uuid();
begin
 select * into x from qa_ids;
 perform public.ddt_ricezioni_documentali_riepilogo(x.ddt_id);
 riga:=jsonb_build_object('riga_id',x.ddt_riga_id,'quantita',2,'tipo','ingresso','residuo_atteso',2,'warehouse_id',x.warehouse_id,'stock_item_id',x.stock_id,'order_id',x.order_id,'destinazione','magazzino','crea_articolo',false,'accetta_eccedenza',false,'conferma_unita',false);
 perform public.ddt_conferma_consegna(x.ddt_key,x.ddt_id,jsonb_build_array(riga));
 select id into strict origine from ddt_consegne where riga_id=x.ddt_riga_id and tipo='ingresso';
 riga:=riga||jsonb_build_object('tipo','reso','quantita',1,'residuo_atteso',0,'consegna_origine_id',origine);
 for n in 1..2 loop
  perform public.ddt_conferma_consegna(chiave,x.ddt_id,jsonb_build_array(riga));
 end loop;
 if (select quantity from warehouse_stock where id=x.stock_id) is distinct from 1 or (select quantity_received from purchase_order_items where id=x.poi_id) is distinct from 1 then raise exception 'Reso errato'; end if;
end $$;
-- Lo stesso ordine riparte privo di carichi e con articolo serializzato.
rollback to prima;
reset role;
INSERT INTO public.ddt_ricezione(id,company_id,purchase_order_id,warehouse_id,numero_ddt,supplier_id) SELECT ddt_id,'d2000000-0000-4000-a000-000000000002',po_id,warehouse_id,'DDT-QA',supplier_id FROM qa_ids;
INSERT INTO public.ddt_righe(id,company_id,ddt_ricezione_id,descrizione,unita_misura,quantita,purchase_order_item_id) SELECT ddt_riga_id,'d2000000-0000-4000-a000-000000000002',ddt_id,'Posizione QA','pz',2,poi_id FROM qa_ids;
set local role authenticated;
savepoint parziale;
do $$
declare cid uuid:='d2000000-0000-4000-a000-000000000002';
 x record; dati jsonb; ante jsonb;
begin
 select * into x from qa_ids;
 for j in 1..2 loop
  dati:=jsonb_build_object('ddt_id',x.ddt_id,'riga_id',x.ddt_riga_id,'matricole',jsonb_build_array('P'||j),'data_ricezione',current_date);
  ante:=public.magazzino_matricole_documento(cid,'ricevi_ddt',dati,null,null);
  if (ante->>'residuo_ddt_dopo')::numeric is distinct from 2-j then raise exception 'Residuo errato'; end if;
  perform public.magazzino_matricole_documento(cid,'ricevi_ddt',dati,gen_random_uuid(),ante->>'versione');
 end loop;
 if (select count(*) from stock_units where stock_item_id=x.stock_id and purchase_ddt_ricezione_id=x.ddt_id)<>2 then raise exception 'Secondo arrivo mancante'; end if;
end $$;
rollback to parziale;
reset role;
create function pg_temp.blocca_collegamento() returns trigger language plpgsql as $$
begin raise exception 'Simulazione bolla non collegabile' using errcode='PT408'; end $$;
create trigger prova_roll_back before insert on public.ricezione_autonoma_ddt_quote for each row execute function pg_temp.blocca_collegamento();
set local role authenticated;
do $$
declare cid uuid:='d2000000-0000-4000-a000-000000000002';
 x record; dati jsonb; ante jsonb;
begin
 select * into x from qa_ids;
 dati:=jsonb_build_object('ddt_id',x.ddt_id,'riga_id',x.ddt_riga_id,'matricole','["P1"]'::jsonb,'data_ricezione',current_date);
 ante:=public.magazzino_matricole_documento(cid,'ricevi_ddt',dati,null,null);
 begin
  perform public.magazzino_matricole_documento(cid,'ricevi_ddt',dati,gen_random_uuid(),ante->>'versione');
  raise exception 'Errore non rilevato';
 exception when sqlstate 'PT408' then null;
 end;
 if exists(select from stock_units where stock_item_id=x.stock_id) or
  (select quantity from warehouse_stock where id=x.stock_id) is distinct from 0 or
  (select quantity_received from purchase_order_items where id=x.poi_id) is distinct from 0 then raise exception 'Carico rimasto senza bolla'; end if;
end $$;
rollback to parziale;
do $$
declare
 cid uuid:='d2000000-0000-4000-a000-000000000002';
 x record;
 dati jsonb;
 ante jsonb;
 res jsonb;
 chiave uuid:=gen_random_uuid();
 lotto uuid;
begin
 select * into x from qa_ids;
 dati:=jsonb_build_object('ddt_id',x.ddt_id,'riga_id',x.ddt_riga_id,'matricole','["P1","P2"]'::jsonb,'data_ricezione',current_date);
 ante:=public.magazzino_matricole_documento(cid,'ricevi_ddt',dati,null,null);
 if (ante->>'residuo_ddt_dopo')::numeric is distinct from 0 then raise exception 'Residuo anteprima inatteso'; end if;
 begin
  perform public.magazzino_matricole_documento(cid,'ricevi_ddt',dati,chiave,'obsoleta');
  raise exception 'Revisione non valida accettata';
 exception when sqlstate 'PT409' then null;
 end;
 if exists(select from stock_units where stock_item_id=x.stock_id) then raise exception 'Scrittura prima della conferma'; end if;
 for j in 1..2 loop
  res:=public.magazzino_matricole_documento(cid,'ricevi_ddt',dati,chiave,ante->>'versione');
  if res->>'collegamento_id' is null or res->>'ricezione_id' is null then raise exception 'Bolla non collegata'; end if;
 end loop;
 if (select quantita from public.ddt_ricezioni_documentali_riepilogo(x.ddt_id) where riga_id=x.ddt_riga_id) is distinct from 2 then raise exception 'Quantità bolla errata'; end if;
 dati:=jsonb_build_object('articolo_id',x.stock_id,'codice_lotto','P-2026','matricole','["P1"]'::jsonb,'scadenza',current_date+60);
 ante:=public.magazzino_matricole_documento(cid,'crea_lotto',dati,null,null);
 chiave:=gen_random_uuid();
 for j in 1..2 loop
  res:=public.magazzino_matricole_documento(cid,'crea_lotto',dati,chiave,ante->>'versione');
 end loop;
 lotto:=(res->>'lotto_id')::uuid;
 if (select lotto_id from stock_units where stock_item_id=x.stock_id and serial_number='P1') is distinct from lotto or lotto is null then raise exception 'Lotto mancante'; end if;
 dati:=jsonb_build_object('articolo_id',x.stock_id,'lotto_id',lotto,'matricole','["P2"]'::jsonb);
 begin
  perform public.magazzino_matricole_documento(cid,'assegna_lotto',dati,null,null);
  raise exception 'Lotto oltre capacità';
 exception when sqlstate 'PT409' then null;
 end;
 insert into stock_lotti(company_id,warehouse_id,stock_item_id,codice_lotto,descrizione,quantita) values(cid,x.warehouse_id,x.stock_id,'P-ALT','Prova',2) returning id into lotto;
 dati:=dati||jsonb_build_object('lotto_id',lotto);
 begin
  perform public.magazzino_matricole_documento(cid,'assegna_lotto',dati||'{"matricole":["P1","P2"]}'::jsonb,null,null);
  raise exception 'Consentito spostare matricole già assegnate';
 exception when sqlstate 'PT409' then null;
 end;
 ante:=public.magazzino_matricole_documento(cid,'assegna_lotto',dati,null,null);
 perform public.magazzino_matricole_documento(cid,'assegna_lotto',dati,gen_random_uuid(),ante->>'versione');
 if (select count(distinct lotto_id) from stock_units where stock_item_id=x.stock_id and status='available')<>2 or
  (select quantity from warehouse_stock where id=x.stock_id) is distinct from 2 or
  (select quantity_received from purchase_order_items where id=x.poi_id) is distinct from 2 then raise exception 'Verificare giacenza e lotti'; end if;
 begin
  perform public.magazzino_matricole_documento(gen_random_uuid(),'assegna_lotto',dati,null,null);
  raise exception 'Operazione tra aziende consentita';
 exception when insufficient_privilege then null;
 end;
end $$;
rollback to prima;
reset role;
insert into private.programmazione_opzioni(company_id,disponibile,attiva,origine,vista)
 values('d2000000-0000-4000-a000-000000000002',true,true,'manuale','lavagna');
insert into public.hr_profili(id,company_id,nome,cognome,attivo,user_id)
 values('00000000-0000-4000-a000-000000000031','d2000000-0000-4000-a000-000000000002','Utente','Prova',true,'80000000-0000-4000-a000-000000000001');
set local role authenticated;
do $$
declare cid uuid:='d2000000-0000-4000-a000-000000000002';
 x record; giorno date:=date_trunc('week', current_date)::date + 8; -- martedì della prossima settimana
 turni jsonb; verifica jsonb; stato jsonb; esito jsonb;
begin
 select * into x from qa_ids;
 turni:=jsonb_build_array(jsonb_build_object('giorno',giorno,'parziale',false,'interventi',
  jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'tipo','commessa','orderId',x.order_id,'titolo','Lavori',
   'persone','["00000000-0000-4000-a000-000000000031"]'::jsonb,'mezzi','[]'::jsonb,'esterni','[]'::jsonb,
   'inizio','08:00','fine','12:00','richiede','[]'::jsonb))));
 stato:=public.programmazione_leggi(cid,giorno);
 if stato->>'completa' is distinct from 'true' or stato->>'stato' is distinct from 'bozza' or stato->>'versione' is distinct from '0' then raise exception 'Anteprima prima giornata non disponibile'; end if;
 verifica:=public.programmazione_verifica_giorni(cid,turni);
 if verifica->'problemi' is distinct from '[]'::jsonb then raise exception 'Programma non valido %',verifica; end if;
 esito:=public.programmazione_salva_giorni(cid,turni,verifica->'versioni',gen_random_uuid());
 stato:=public.programmazione_lettura_operativa(cid,giorno);
 if stato->>'versione' is distinct from '1' or stato->>'stato' is distinct from 'bozza' then raise exception 'Bozza non salvata'; end if;
 turni:=jsonb_set(turni,'{0,interventi}',stato->'interventi');
 turni:=jsonb_set(turni,'{0,interventi,0,inizio}','"09:00"');
 verifica:=public.programmazione_verifica_giorni(cid,turni);
 esito:=public.programmazione_salva_giorni(cid,turni,verifica->'versioni',gen_random_uuid());
 begin
  perform public.programmazione_pubblica_operativa(cid,giorno,1);
  raise exception 'Pubblicata versione superata';
 exception when sqlstate 'PT409' then null;
 end;
 esito:=public.programmazione_pubblica_operativa(cid,giorno,2);
 stato:=public.programmazione_lettura_operativa(cid,giorno);
 if stato->>'stato' is distinct from 'pubblicata' or stato#>>'{interventi,0,inizio}' is distinct from '09:00' then raise exception 'Pubblicazione errata'; end if;
 if (esito->>'avvisati')::int is distinct from 1 then raise exception 'Avviso di prova mancante'; end if;
end $$;
rollback;
