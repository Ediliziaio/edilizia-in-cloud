-- Eseguito dal runner esclusivamente nel laboratorio locale, prima del rollback.
create temp table qa_ciclo as
select x.*, q.id quota, gen_random_uuid() rapporto, q.company_id azienda
from qa_ids x join public.fattura_ricezione_autonoma_quote q on q.fattura_id=x.invoice_id;
grant select on qa_ciclo to authenticated;
insert into public.campo_rapportini(id,company_id,order_id,role_type,data_lavoro,stato,materiali_usati)
select rapporto,azienda,order_id,'employee',current_date,'approvato',
       '[{"nome":"Posizione QA","unita":"m","quantita":30,"provenienza":"magazzino"}]'::jsonb from qa_ciclo;

set local role authenticated;
do $$
declare x record; proposta jsonb; esito jsonb; righe jsonb; rend jsonb;
begin
  select * into strict x from qa_ciclo;
  proposta := public.listino_da_ricezione(x.azienda,'fattura',x.invoice_id,x.quota,'1');
  if proposta->>'azione' is distinct from 'crea' or (proposta->>'prezzo')::numeric is distinct from 20 then
    raise exception 'Proposta di listino errata';
  end if;
  esito := public.listino_da_ricezione(x.azienda,'fattura',x.invoice_id,x.quota,'1',null,proposta->>'impronta');
  if esito->>'azione' is distinct from 'salvato' then raise exception 'Listino non salvato'; end if;
  esito := public.listino_da_ricezione(x.azienda,'fattura',x.invoice_id,x.quota,'1',null,proposta->>'impronta');
  if esito->>'azione' is distinct from 'presente' then raise exception 'Replay listino'; end if;
  -- Rilascio esplicito della sola riserva della posizione di prova.
  perform public.warehouse_reserve_v2(x.order_item_id,0,gen_random_uuid());
  righe := jsonb_build_array(jsonb_build_object('rapportino_id',x.rapporto,'chiave','posizione qa|m',
    'stock_item_id',x.stock_id,'order_item_id',x.order_item_id,'quantita',30));
  if public.materiali_scarica_magazzino(x.order_id,righe) is distinct from 1 then raise exception 'Scarico mancante'; end if;
  if (select disponibili from public.saldi_materiali_cantiere(x.order_id) where riga=x.order_item_id and usati=30) is distinct from 0
  then raise exception 'Il materiale libero scaricato risulta ancora disponibile'; end if;
  rend := public.rendiconto_giornaliero_del_giorno(x.order_id,current_date);
  if public.materiali_scarica_magazzino(x.order_id,righe) is distinct from 0 then raise exception 'Scarico duplicato'; end if;
  if public.rendiconto_giornaliero_del_giorno(x.order_id,current_date)->>'id' is distinct from rend->>'id' then
    raise exception 'Rendiconto duplicato';
  end if;
end $$;
reset role;
do $$
declare x record;
begin
  select * into strict x from qa_ciclo;
  if (select quantity from public.warehouse_stock where id=x.stock_id) is distinct from 70
    or (select count(*) from public.warehouse_movements where stock_item_id=x.stock_id) <> 2
    or (select quantity*unit_cost from public.warehouse_movements where stock_item_id=x.stock_id and movement_type='scarico' and order_item_id=x.order_item_id) is distinct from 600
    or (select count(*) from public.article_families where supplier_id=x.supplier_id and prezzo_base_acquisto=20) <> 1
    or (select quantita from public.appalto_rendiconto_righe r join public.rendiconto_giornaliero_rapportini g using(rendiconto_giornaliero_id)
        where g.rapportino_id=x.rapporto and r.categoria='materiale') is distinct from 30
  then raise exception 'Quantità, costo o collegamento non coerente'; end if;
end $$;
\echo CICLO SQL SUPERATO - ricevuti 100, consumati 30, residui 70, costo scarico 600

-- Le prove indipendenti ripartono dalla stessa ricezione.
savepoint qa_rifiuto;
update public.campo_rapportini set stato='rifiutato' where id=(select rapporto from qa_ciclo);
update public.campo_rapportini set stato='rifiutato' where id=(select rapporto from qa_ciclo);
do $$
begin
  if (select quantity from public.warehouse_stock where id=(select stock_id from qa_ciclo)) is distinct from 100
    or (select count(*) from public.warehouse_movements where stock_item_id=(select stock_id from qa_ciclo))<>3
    or exists(select from public.appalto_rendiconto_righe where da_rapportino_id=(select rapporto from qa_ciclo))
  then raise exception 'Rifiuto non coerente con magazzino e rendiconto'; end if;
end $$;
rollback to savepoint qa_rifiuto;

savepoint qa_manuale;
set local eic.rendiconto_giornaliero='1';
update public.appalto_rendiconto_righe set quantita=25,prezzo_fonte='manuale',prezzo_a_mano=true,prezzo_unitario=30
where da_rapportino_id=(select rapporto from qa_ciclo);
update public.campo_rapportini set materiali_usati=jsonb_set(materiali_usati,'{0,quantita}','15')
where id=(select rapporto from qa_ciclo);
do $$
begin
  if (select importo from public.appalto_rendiconto_righe where da_rapportino_id=(select rapporto from qa_ciclo)) is distinct from 750
  then raise exception 'Riga manuale modificata'; end if;
end $$;
rollback to savepoint qa_manuale;
\echo RIFIUTO RIPETUTO E PROTEZIONE PREZZO MANUALE SUPERATI

-- Si modifica soltanto il rapportino sintetico. Le rettifiche sono del trigger reale.
do $$
declare x record;
begin
  select * into strict x from qa_ciclo;
  update public.campo_rapportini set materiali_usati=jsonb_set(materiali_usati,'{0,note}','"verificato"') where id=x.rapporto;
  if (public.warehouse_return_state_v2(x.order_id,x.stock_id,x.order_item_id)->>'remaining')::numeric is distinct from 0 then
    raise exception 'V2 propone il reso di materiale consumato dal rapporto libero';
  end if;
  if (select count(*) from public.warehouse_movements where stock_item_id=x.stock_id)<>2 then
    raise exception 'La sola nota ha generato un movimento';
  end if;
  update public.campo_rapportini set materiali_usati=jsonb_set(materiali_usati,'{0,quantita}','20') where id=x.rapporto;
  update public.campo_rapportini set materiali_usati=jsonb_set(materiali_usati,'{0,quantita}','15') where id=x.rapporto;
  if (select disponibili from public.saldi_materiali_cantiere(x.order_id) where riga=x.order_item_id and usati=15) is distinct from 0
    or (select quantity from public.warehouse_stock where id=x.stock_id) is distinct from 85
     or (select quantita_netta from public.rapportino_materiali_regolarizzati where rapportino_id=x.rapporto) is distinct from 15
     or (select sum(quantity*unit_cost) from public.warehouse_movements where stock_item_id=x.stock_id and rientro_commessa) is distinct from 300
  then raise exception 'Rientro parziale o valorizzazione incoerente'; end if;
  if (select quantita from public.appalto_rendiconto_righe where da_rapportino_id=x.rapporto and categoria='materiale') is distinct from 15
  then raise exception 'Rendiconto non aggiornato dopo la rettifica'; end if;
  update public.campo_rapportini set annullato_at=now() where id=x.rapporto;
  update public.campo_rapportini set annullato_at=now() where id=x.rapporto;
  if exists(select from public.appalto_rendiconto_righe where da_rapportino_id=x.rapporto and categoria='materiale')
    or (select quantity from public.warehouse_stock where id=x.stock_id) is distinct from 100
     or (select count(*) from public.warehouse_movements where stock_item_id=x.stock_id)<>5
     or exists(select from public.appalto_rendiconto_righe where da_rapportino_id=x.rapporto)
     or exists(select from public.rapportino_materiali_regolarizzati where rapportino_id=x.rapporto)
  then raise exception 'Annullamento non idempotente'; end if;
end $$;
\echo RETTIFICHE MAGAZZINO SUPERATE - 30, nota, 20, 15, due annullamenti, saldo 100

-- Accompagnatoria senza ordine, con trasporto. Il documento non è un carico.
create temp table qa_diretta as select gen_random_uuid() id, azienda, supplier_id,warehouse_id from qa_ciclo;
grant select on qa_diretta to authenticated;
insert into public.fatture_ricevute(id,company_id,cedente_ragione_sociale,numero_fattura,data_fattura,fornitore_id,righe)
select id,azienda,'Fornitore QA','QA-'||id,current_date,supplier_id,
'[{"numero_linea":1,"descrizione":"Malta QA","codice_articolo":"TEST-MALTA","quantita":50,"unita_misura":"pz","imponibile":500},
  {"numero_linea":2,"descrizione":"Trasporto","quantita":1,"imponibile":20}]'::jsonb from qa_diretta;
set local role authenticated;
do $$
declare x record; a jsonb; b jsonb;
begin
  select * into strict x from qa_diretta;
  a:=public.fattura_crea_bolle(x.id);
  b:=public.fattura_crea_bolle(x.id);
  if jsonb_array_length(a->'creati') is distinct from 1
     or jsonb_array_length(b->'creati') is distinct from 0
     or b#>>'{collegati,0,id}' is distinct from a#>>'{creati,0,id}' then
    raise exception 'La fattura non riutilizza il documento';
  end if;
end $$;
reset role;
create temp table qa_merce as
select x.*,r.id riga,r.ddt_ricezione_id documento,gen_random_uuid() richiesta
from qa_diretta x join public.fattura_ddt f on f.fattura_ricevuta_id=x.id
join public.ddt_righe r on r.ddt_ricezione_id=f.ddt_ricezione_id;
grant select on qa_merce to authenticated;
do $$
declare x record;
begin
  select * into strict x from qa_merce;
  if exists(select from public.ddt_consegne where ddt_id=x.documento)
    or exists(select from public.warehouse_stock where supplier_id=x.supplier_id and name='Malta QA')
  then raise exception 'Carico prima della conferma'; end if;
end $$;
savepoint consegna_diretta;
set local role authenticated;
do $$
declare x record; r jsonb;
begin
  select * into strict x from qa_merce;
  r:=jsonb_build_array(jsonb_build_object('riga_id',x.riga,'quantita',50,'residuo_atteso',50,
     'destinazione','cantiere','order_id',(select order_id from qa_ciclo),'tipo','ingresso','crea_articolo',true));
  perform public.ddt_conferma_consegna(x.richiesta,x.documento,r);
  perform public.ddt_conferma_consegna(x.richiesta,x.documento,r);
end $$;
reset role;
do $$
declare x record;
begin
  select * into strict x from qa_merce;
  if (select count(*) from public.ddt_consegne where ddt_id=x.documento)<>1
     or (select quantity_received from public.order_items where ddt_riga_origine_id=x.riga
       and order_id=(select order_id from qa_ciclo) and stock_item_id is null and purchase_price=10) is distinct from 50
     or exists(select from public.warehouse_stock where supplier_id=x.supplier_id and name='Malta QA')
  then raise exception 'Consegna diretta incoerente'; end if;
end $$;
-- Stessa riga operativa per consegna, rapporto di campo e rendiconto.
do $$
declare x record; voce uuid; rapporto_id uuid:=gen_random_uuid(); bozza jsonb;
begin
  select * into strict x from qa_ciclo;
  select id into strict voce from public.order_items where ddt_riga_origine_id=(select riga from qa_merce);
  update public.order_items set quantity=100 where id=voce;
  insert into public.campo_rapportini(id,company_id,order_id,role_type,data_lavoro,stato,materiali_usati)
    values(rapporto_id,x.azienda,x.order_id,'employee',current_date-1,'approvato',
      jsonb_build_array(jsonb_build_object('nome','Malta QA','unita','pz','quantita',20,'order_item_id',voce,'provenienza','cantiere')));
  if (select disponibili from public.saldi_materiali_cantiere(x.order_id) where riga=voce and consegnati=50 and usati=20) is distinct from 30
  then raise exception 'Il preventivo è stato usato come giacenza'; end if;
  bozza:=public.rendiconto_giornaliero_del_giorno(x.order_id,current_date-1);
  perform public.rendiconto_giornaliero_del_giorno(x.order_id,current_date-1);
  if (select quantita from public.appalto_rendiconto_righe where da_rapportino_id=rapporto_id and categoria='materiale') is distinct from 20
    or exists(select from public.warehouse_stock where supplier_id=x.supplier_id and name='Malta QA')
  then raise exception 'Consumo in cantiere duplicato o mancante'; end if;
  update public.campo_rapportini set materiali_usati=jsonb_set(materiali_usati,'{0,quantita}','15') where id=rapporto_id;
  if (select disponibili from public.saldi_materiali_cantiere(x.order_id) where riga=voce) is distinct from 35 then raise exception 'Rettifica errata'; end if;
  update public.campo_rapportini set annullato_at=now() where id=rapporto_id;
  if (select disponibili from public.saldi_materiali_cantiere(x.order_id) where riga=voce) is distinct from 50 then raise exception 'Annullamento errato'; end if;
end $$;
\echo SALDO CANTIERE SUPERATO - previsti 100, consegnati 50, posati 20, residuo 30, correzione 35, annullamento 50
rollback to consegna_diretta;
\echo CANTIERE DIRETTO SUPERATO - 50 ricevuti in commessa senza creare scorta centrale

set local role authenticated;
do $$
declare x record; r jsonb;
begin
  select * into strict x from qa_merce;
  r:=jsonb_build_array(jsonb_build_object('riga_id',x.riga,'quantita',50,'residuo_atteso',50,
     'destinazione','magazzino','warehouse_id',x.warehouse_id,'tipo','ingresso','crea_articolo',true));
  perform public.ddt_conferma_consegna(x.richiesta,x.documento,r);
  perform public.ddt_conferma_consegna(x.richiesta,x.documento,r);
end $$;
reset role;
do $$
declare x record;
begin
  select * into strict x from qa_merce;
  if (select count(*) from public.ddt_consegne where ddt_id=x.documento)<>1
     or (select quantity from public.warehouse_stock where supplier_id=x.supplier_id and name='Malta QA' and unit_cost=10) is distinct from 50
     or (select count(*) from public.warehouse_movements m join public.warehouse_stock s on s.id=m.stock_item_id
         where s.supplier_id=x.supplier_id and s.name='Malta QA')<>1
  then raise exception 'Ricezione da fattura incoerente'; end if;
end $$;
\echo FATTURA SENZA ORDINE SUPERATA - nessun carico alla lettura, 50 dopo conferma, trasporto escluso

set local role authenticated;
do $$
declare x record; ingresso uuid; a jsonb; b jsonb;
begin
  select * into strict x from qa_merce;
  select id into strict ingresso from public.ddt_consegne where ddt_id=x.documento;
  a:=public.listino_da_ricezione(x.azienda,'ddt',x.documento,ingresso);
  if a->>'azione' is distinct from 'crea' or (a->>'prezzo')::numeric is distinct from 10
    or a#>>'{origine,fatturato}' is distinct from 'true'
  then raise exception 'Costo da fattura non riconosciuto nel DDT'; end if;
  b:=public.listino_da_ricezione(x.azienda,'ddt',x.documento,ingresso,null,null,a->>'impronta');
  if b->>'azione' is distinct from 'salvato' then raise exception 'Scheda materiale non salvata'; end if;
  b:=public.listino_da_ricezione(x.azienda,'ddt',x.documento,ingresso,null,null,a->>'impronta');
  if b->>'azione' is distinct from 'presente' then raise exception 'Articolo duplicato da DDT'; end if;
end $$;
reset role;
\echo LISTINO DA FATTURA ACCOMPAGNATORIA SUPERATO - costo 10, replay senza duplicazione

-- Trasferimento fisico e consumo con identità di riga. Nessun DDT di uscita.
savepoint trasferimento;
do $$
declare x record; rid uuid:=gen_random_uuid(); richiesta uuid:=gen_random_uuid(); mov jsonb; esito jsonb;
begin
  select * into strict x from qa_ciclo;
  mov:=jsonb_build_array(jsonb_build_object('stock_item_id',x.stock_id,'order_item_id',x.order_item_id,'quantity',30));
  perform public.warehouse_register_uscita_v2(x.warehouse_id,jsonb_build_object('tipo','cantiere','order_id',x.order_id),mov,richiesta,null,null);
  perform public.warehouse_register_uscita_v2(x.warehouse_id,jsonb_build_object('tipo','cantiere','order_id',x.order_id),mov,richiesta,null,null);
  insert into public.campo_rapportini(id,company_id,order_id,role_type,data_lavoro,stato,materiali_usati)
    values(rid,x.azienda,x.order_id,'employee',current_date-2,'approvato',
      jsonb_build_array(jsonb_build_object('nome','Posizione QA','unita','m','quantita',20,'order_item_id',x.order_item_id)));
  if (select quantity from public.warehouse_stock where id=x.stock_id) is distinct from 70
    or (select disponibili from public.saldi_materiali_cantiere(x.order_id) where riga=x.order_item_id) is distinct from 10
    then raise exception 'Trasferimento o consumo duplicato'; end if;
  begin
    perform public.materiale_rientro_magazzino(x.order_item_id,11,null,30);
    raise exception 'Accettato reso superiore al residuo';
  exception when sqlstate '22023' then
    if sqlerrm not like '%ne avanzano 10%' then raise; end if;
  end;
  if (public.warehouse_return_state_v2(x.order_id,x.stock_id,x.order_item_id)->>'remaining')::numeric is distinct from 10
    then raise exception 'Disponibilità v2 incoerente con il trasferimento'; end if;
  update public.campo_rapportini set materiali_usati=jsonb_set(materiali_usati,'{0,unita}','"mq"') where id=rid;
  esito:=public.warehouse_return_state_v2(x.order_id,x.stock_id,x.order_item_id);
  if not (esito @> '{"used":null,"remaining":0,"da_verificare":true}'::jsonb)
    or (select disponibili from public.saldi_materiali_cantiere(x.order_id) where riga=x.order_item_id) is not null
    then raise exception 'Unità incompatibile scambiata per consumo certo'; end if;
  update public.campo_rapportini set materiali_usati=jsonb_set(materiali_usati,'{0,unita}','"m"') where id=rid;
  update public.campo_rapportini set annullato_at=now() where id=rid;
  if (public.warehouse_return_state_v2(x.order_id,x.stock_id,x.order_item_id)->>'remaining')::numeric is distinct from 30
    then raise exception 'Rapportino annullato ancora conteggiato nel reso'; end if;
  update public.campo_rapportini set annullato_at=null where id=rid;
  esito:=public.materiale_rientro_magazzino(x.order_item_id,10,null,30);
  if (esito->>'avanzano')::numeric is distinct from 0
    or (select quantity from public.warehouse_stock where id=x.stock_id) is distinct from 80
    or (select disponibili from public.saldi_materiali_cantiere(x.order_id) where riga=x.order_item_id) is distinct from 0
    then raise exception 'Rientro errato'; end if;
end $$;
\echo TRASFERIMENTO SUPERATO - 100 iniziali, 30 trasferiti, 20 usati, 70 in sede e 10 in cantiere, 11 respinti, 10 restituiti, totale 80
rollback to trasferimento;

savepoint altre_aziende;
set local role authenticated;
do $$
declare utente text;
begin
  foreach utente in array array['80000000-0000-4000-a000-000000000003','80000000-0000-4000-a000-000000000004'] loop
    perform set_config('request.jwt.claim.sub',utente,true);
    perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',utente)::text,true);
    begin
      perform * from public.saldi_materiali_cantiere((select order_id from qa_ciclo));
      raise exception 'Saldi visibili senza permessi';
    exception when insufficient_privilege then
      if sqlerrm<>'Accesso ai saldi non consentito' then raise; end if;
    end;
  end loop;
end $$;
rollback to altre_aziende;
\echo PERMESSI SUPERATI - lettore e dipendente esterno respinti dalla RPC dei saldi

savepoint inventario_qa;
do $$
declare x record; foto jsonb; conta jsonb; k uuid:=gen_random_uuid(); prima bigint;
begin
  select * into strict x from qa_ciclo;
  select count(*) into prima from public.warehouse_movements where stock_item_id=x.stock_id;
  foto:=public.warehouse_inventory_preview_v3(x.stock_id);
  conta:=public.warehouse_inventory_count_v3(x.stock_id,97,foto,'[]'::jsonb,'QA Conteggio',k);
  if public.warehouse_inventory_count_v3(x.stock_id,97,foto,'[]'::jsonb,'QA Conteggio',k) is distinct from conta
    or (conta->>'difference')::numeric is distinct from -3
    or (select quantity from public.warehouse_stock where id=x.stock_id) is distinct from 100
    then raise exception 'Conteggio non idempotente o rettifica anticipata'; end if;
  k:=gen_random_uuid();
  perform public.warehouse_inventory_apply_v3((conta->>'id')::uuid,k);
  perform public.warehouse_inventory_apply_v3((conta->>'id')::uuid,k);
  if (select quantity from public.warehouse_stock where id=x.stock_id) is distinct from 97
    or (select count(*) from public.warehouse_movements where stock_item_id=x.stock_id)<>prima+1
    or not exists(select 1 from public.warehouse_movements where stock_item_id=x.stock_id and quantity=3 and movement_type='scarico' and notes is not null)
    then raise exception 'Rettifica non tracciata o duplicata'; end if;
  begin
    perform public.warehouse_inventory_count_v3(x.stock_id,94,foto,'[]'::jsonb,'QA Obsoleto',gen_random_uuid());
    raise exception 'Accettata fotografia obsoleta';
  exception when sqlstate 'PT409' then null;
  end;
end $$;
\echo INVENTARIO SUPERATO - conteggio 97 su 100, doppia conferma, unico scarico di 3, fotografia obsoleta respinta
rollback to inventario_qa;

savepoint depositi_qa;
do $$
declare x record; destinazione uuid:=gen_random_uuid(); k uuid:=gen_random_uuid(); righe jsonb; esito jsonb;
  secondo uuid:=gen_random_uuid(); cantiere uuid:=gen_random_uuid(); articolo uuid; conta jsonb;
begin
  select * into strict x from qa_ciclo;
  conta:=public.warehouse_inventory_count_v3(x.stock_id,97,public.warehouse_inventory_preview_v3(x.stock_id),'[]'::jsonb,'QA obsoleto',gen_random_uuid());
  insert into public.warehouses(id,company_id,name,is_active) values(destinazione,x.azienda,'QA trasferimento '||destinazione,true);
  righe:=jsonb_build_array(jsonb_build_object('stock_item_id',x.stock_id,'quantity',30));
  begin
    perform public.warehouse_transfer_v3(x.azienda,x.warehouse_id,destinazione,current_date,'QA',
      jsonb_set(righe,'{0,quantity}','101'),gen_random_uuid());
    raise exception 'Trasferimento oltre la disponibilità';
  exception when sqlstate 'PT409' then
    if sqlerrm not like 'Disponibile cambiato%' then raise; end if;
  end;
  if exists(select from public.warehouse_transfers where to_warehouse_id=destinazione)
    or exists(select from public.warehouse_stock where warehouse_id=destinazione)
    or (select quantity from public.warehouse_stock where id=x.stock_id) is distinct from 100
    then raise exception 'Trasferimento fallito con effetti parziali'; end if;
  esito:=public.warehouse_transfer_v3(x.azienda,x.warehouse_id,destinazione,current_date,'QA',righe,k);
  if public.warehouse_transfer_v3(x.azienda,x.warehouse_id,destinazione,current_date,'QA',righe,k) is distinct from esito
    or (select quantity from public.warehouse_stock where id=x.stock_id) is distinct from 70
    or (select sum(quantity) from public.warehouse_stock where warehouse_id=destinazione) is distinct from 30
    then raise exception 'Sbilancio dopo trasferimento'; end if;
  begin
    perform public.warehouse_inventory_apply_v3((conta->>'id')::uuid,gen_random_uuid());
    raise exception 'Rettifica obsoleta dopo trasferimento';
  exception when sqlstate 'PT409' then null;
  end;
  if (select quantity from public.warehouse_stock where id=x.stock_id) is distinct from 70 then
    raise exception 'Inventario ha sovrascritto la giacenza'; end if;
  update public.warehouses set linked_order_id=x.order_id where id=destinazione;
  insert into public.orders(id,company_id,description,order_code) values(cantiere,x.azienda,'QA B','QA-'||cantiere);
  insert into public.warehouses(id,company_id,name,is_active,linked_order_id)
    values(secondo,x.azienda,'QA B '||secondo,true,cantiere);
  select id into strict articolo from public.warehouse_stock where warehouse_id=destinazione;
  righe:=jsonb_build_array(jsonb_build_object('stock_item_id',articolo,'quantity',12));
  k:=gen_random_uuid();
  perform public.warehouse_transfer_v3(x.azienda,destinazione,secondo,current_date,'QA AB',righe,k);
  perform public.warehouse_transfer_v3(x.azienda,destinazione,secondo,current_date,'QA AB',righe,k);
  if (select quantity from public.warehouse_stock where id=x.stock_id) is distinct from 70
    or (select sum(quantity) from public.warehouse_stock where warehouse_id=destinazione) is distinct from 18
    or (select sum(quantity) from public.warehouse_stock where warehouse_id=secondo) is distinct from 12
    then raise exception 'Sbilancio tra due depositi di cantiere'; end if;
end $$;
\echo INSUFFICIENTE SUPERATO - richiesta 101 su 100 respinta senza effetti parziali
\echo DEPOSITI SUPERATO - 100 iniziali, 70 alla partenza e 30 a destinazione anche dopo retry
\echo CANTIERI SUPERATO - rettifica obsoleta bloccata, 70 centrali, 18 in A e 12 in B
rollback to depositi_qa;

savepoint perdite_qa;
do $$
declare x record; causale text; conto jsonb; saldo numeric:=100; chiave uuid;
begin
  select * into strict x from qa_ciclo;
  foreach causale in array array['QA danneggiato e smaltito','QA smarrito'] loop
    saldo:=saldo-2;
    conto:=public.warehouse_inventory_count_v3(x.stock_id,saldo,
      public.warehouse_inventory_preview_v3(x.stock_id),'[]'::jsonb,causale,gen_random_uuid());
    chiave:=gen_random_uuid();
    perform public.warehouse_inventory_apply_v3((conto->>'id')::uuid,chiave);
    perform public.warehouse_inventory_apply_v3((conto->>'id')::uuid,chiave);
    if not exists(select from public.warehouse_inventory_counts_v3 where id=(conto->>'id')::uuid
         and notes=causale and difference=-2 and adjustment_applied and performed_by=auth.uid())
      or (select quantity from public.warehouse_stock where id=x.stock_id) is distinct from saldo
      then raise exception 'Rettifica priva di causale o quantità errata'; end if;
  end loop;
end $$;
\echo PERDITE SUPERATO - due smaltiti per danno e due smarriti, causali conservate nei conteggi, saldo 96
rollback to perdite_qa;

savepoint rapportino_multiplo;
do $$
declare x record; r uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); materiali jsonb; rend uuid;
begin
  select * into strict x from qa_ciclo;
  insert into public.order_items(id,order_id,name,quantity,unita_misura,purchase_price)
    values(b,x.order_id,'Collante QA',20,'kg',4);
  materiali:=jsonb_build_array(
    jsonb_build_object('nome','Posizione QA','unita','m','quantita',15,'order_item_id',x.order_item_id),
    jsonb_build_object('nome','Collante QA','unita','kg','quantita',8,'order_item_id',b));
  insert into public.campo_rapportini(id,company_id,order_id,role_type,data_lavoro,stato,materiali_usati)
    values(r,x.azienda,x.order_id,'employee',current_date-3,'inviato',materiali);
  if exists(select from public.saldi_materiali_cantiere(x.order_id) where usati>0) then
    raise exception 'Rapportino non approvato già incluso'; end if;
  update public.campo_rapportini set stato='approvato' where id=r;
  rend:=(public.rendiconto_giornaliero_del_giorno(x.order_id,current_date-3)->>'id')::uuid;
  update public.campo_rapportini set stato='approvato' where id=r;
  if (public.rendiconto_giornaliero_del_giorno(x.order_id,current_date-3)->>'id')::uuid is distinct from rend
    or (select usati from public.saldi_materiali_cantiere(x.order_id) where riga=b) is distinct from 8
    or (select usati from public.saldi_materiali_cantiere(x.order_id) where riga=x.order_item_id) is distinct from 15
    or (select array_agg(quantita order by quantita) from public.appalto_rendiconto_righe where da_rapportino_id=r and categoria='materiale') is distinct from array[8,15]::numeric[]
    then raise exception 'Approvazione ripetuta o quantità multiple incoerenti'; end if;
  update public.campo_rapportini set materiali_usati=jsonb_set(materiali_usati,'{1,quantita}','6') where id=r;
  if (select array_agg(quantita order by quantita) from public.appalto_rendiconto_righe where da_rapportino_id=r and categoria='materiale') is distinct from array[6,15]::numeric[]
     or (select quantity from public.order_items where id=b) is distinct from 20
     or (select quantity from public.warehouse_stock where id=x.stock_id) is distinct from 100
    then raise exception 'Rettifica multipla non circoscritta'; end if;
end $$;
\echo MULTIPLO SUPERATO - 15 m e 8 kg, doppia approvazione, modifica a 6 kg, due voci, piano e stock centrale invariati
rollback to rapportino_multiplo;

savepoint rapido_qa;
do $$
declare x record; ricevuta jsonb;
begin
  select * into strict x from qa_ciclo;
  perform public.warehouse_reserve_v2(x.order_item_id,95,gen_random_uuid());
  begin
    perform public.warehouse_movimento_rapido(x.stock_id,'scarico',6,'QA',null);
    raise exception 'Scarico rapido intacca le riserve';
  exception when sqlstate '23514' then
    if sqlerrm not like 'Giacenza insufficiente%' then raise; end if;
  end;
  perform public.warehouse_reserve_v2(x.order_item_id,0,gen_random_uuid());
  update public.warehouse_stock set quantity=5.75 where id=x.stock_id;
  ricevuta:=public.warehouse_movimento_rapido(x.stock_id,'scarico',2,'QA',null);
  if (ricevuta->>'giacenza_prima')::numeric is distinct from 5.75 or (ricevuta->>'giacenza_dopo')::numeric is distinct from 3.75
    or (select quantity from public.warehouse_stock where id=x.stock_id) is distinct from 3.75 then
    raise exception 'Decimali persi nella ricevuta di scarico';
  end if;
end $$;
\echo RAPIDO SUPERATO - 95 riservati su 100, scarico di 6 respinto e ricevuta decimale da 5.75 a 3.75
rollback to rapido_qa;

savepoint provenienze_qa;
do $$
declare x record; r uuid:=gen_random_uuid(); materiali jsonb; prima bigint; righe jsonb;
begin
  select * into strict x from qa_ciclo;
  select count(*) into prima from public.warehouse_movements where company_id=x.azienda;
  materiali:=jsonb_build_array(
    jsonb_build_object('nome','Tubi PVC QA','unita','pz','quantita',15,'provenienza','acquistato'),
    jsonb_build_object('nome','Posizione QA','unita','m','quantita',7,'provenienza','cliente'),
    jsonb_build_object('nome','Extra QA','unita','kg','quantita',3));
  insert into public.campo_rapportini(id,company_id,order_id,role_type,data_lavoro,stato,materiali_usati)
    values(r,x.azienda,x.order_id,'employee',current_date-4,'approvato',materiali);
  perform public.rendiconto_giornaliero_del_giorno(x.order_id,current_date-4);
  perform public.rendiconto_giornaliero_del_giorno(x.order_id,current_date-4);
  if (select array_agg(quantita order by quantita) from public.appalto_rendiconto_righe where da_rapportino_id=r and categoria='materiale') is distinct from array[3,7,15]::numeric[]
    then raise exception 'Materiali liberi non conservati nel rendiconto'; end if;
  righe:=jsonb_build_array(jsonb_build_object('rapportino_id',r,'chiave','posizione qa|m',
    'stock_item_id',x.stock_id,'order_item_id',x.order_item_id,'quantita',7));
  begin
    perform public.materiali_scarica_magazzino(x.order_id,righe);
    raise exception 'Fornitura cliente scaricata dal magazzino';
  exception when raise_exception then
    if sqlerrm not like 'Verifica le origini%' then raise; end if;
  end;
  if (select quantity from public.warehouse_stock where id=x.stock_id) is distinct from 100
    or (select count(*) from public.warehouse_movements where company_id=x.azienda)<>prima
    or exists(select from public.rapportino_materiali_regolarizzati where rapportino_id=r)
    then raise exception 'Registrazione libera con movimentazione fittizia'; end if;
end $$;
\echo ORIGINI SUPERATO - 15 acquistati, 7 cliente, 3 da verificare, tre righe, nessuna movimentazione implicita, scarico cliente respinto
rollback to provenienze_qa;
