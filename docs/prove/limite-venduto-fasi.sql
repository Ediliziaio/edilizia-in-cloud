-- Prove del limite sul venduto delle fasi (lotto 2 del conto economico, 22/12/2026).
-- SOLO laboratorio locale: usa l'azienda fittizia ce22 e annulla ogni transazione.
-- «set constraints all immediate» fa scattare subito quello che in produzione scatta al commit.
\pset pager off
\set adm '\'{"sub":"2c5ab409-932c-4d19-af06-154c6d1bfa5f","role":"authenticated"}\''
\set altra '\'{"sub":"a719f1eb-8277-4e56-b1ed-d49b339a132a","role":"authenticated"}\''
\set o2 '\'04af9a87-0182-443e-8aab-2cf5ca630bde\''
\set o48 '\'d2550000-0000-4000-a000-000000000048\''

\echo ## 1. 161.563,93 su 20.396: il secondo import va respinto
begin; set local request.jwt.claims=:adm; set local role authenticated;
update orders set total_amount=161563.93 where id=:o2;
select commessa_importa_fasi(:o2,'[{"nome":"Computo A","voci":[{"descrizione":"x","quantita":1,"importo":161563.93}]}]','computo','ESATTO')->>'aggiunte' as "1a esatto accettato";
set constraints all immediate;
rollback;
begin; set local request.jwt.claims=:adm; set local role authenticated;
update orders set total_amount=20396 where id=:o2;
select commessa_importa_fasi(:o2,'[{"nome":"Computo A","voci":[{"descrizione":"x","quantita":1,"importo":161563.93}]}]','computo','AUDIT')->>'aggiunte' as "1b ACCETTATO (errato)";
rollback;

\echo ## 2. modifica diretta oltre contratto
begin; set local request.jwt.claims=:adm; set local role authenticated;
update order_work_phases set importo_venduto=999999 where id=(select id from order_work_phases where order_id=:o48 order by position limit 1) returning '2 scritto' ;
set constraints all immediate;
select '2 ACCETTATO (errato)';
rollback;

\echo ## 3. gia oltre: rinomina, ribasso, chiusura e spostamento a somma uguale passano; rialzo no
begin; set local request.jwt.claims=:adm; set local role authenticated;
create temp table f3 on commit drop as select id, row_number() over(order by position) n from order_work_phases where order_id=:o48;
update order_work_phases set name=name||' bis' where id=(select id from f3 where n=1);
update order_work_phases set importo_venduto=1 where id=(select id from f3 where n=1);
update order_work_phases set status='completata',percentuale=100 where id=(select id from f3 where n=2);
set constraints all immediate;
select '3a ribasso ok', sum(importo_venduto) from order_work_phases_visibili where order_id=:o48;
set constraints all deferred;
update order_work_phases set importo_venduto=101 where id=(select id from f3 where n=1);
set constraints all immediate;
select '3b sotto il contratto ok o respinto', sum(importo_venduto) from order_work_phases_visibili where order_id=:o48;
rollback;
begin; set local request.jwt.claims=:adm; set local role authenticated;
create temp table f3 on commit drop as select id, row_number() over(order by position) n from order_work_phases where order_id=:o48;
update order_work_phases set importo_venduto=(select importo_venduto from order_work_phases_visibili where id=(select id from f3 where n=1))+10 where id=(select id from f3 where n=1);
update order_work_phases set importo_venduto=(select importo_venduto from order_work_phases_visibili where id=(select id from f3 where n=2))-10 where id=(select id from f3 where n=2);
set constraints all immediate;
select '3c travaso ok';
rollback;

\echo ## 4. +500.000 e -100.000 = 400.000
begin; set local request.jwt.claims=:adm; set local role authenticated;
update orders set total_amount=500000 where id=:o2;
select commessa_importa_fasi(:o2,'[{"nome":"Opere","voci":[{"descrizione":"lavori","quantita":1,"importo":500000},{"descrizione":"sconto","quantita":1,"importo":-100000}]}]','computo','DETR')->>'aggiunte';
select '4 venduto (atteso 400000)', sum(importo_venduto) from order_work_phases_visibili where order_id=:o2;
select '4 voci (atteso 400000)', sum(importo) from order_work_phase_voci_visibili where order_id=:o2;
rollback;
begin; set local request.jwt.claims=:adm; set local role authenticated;
select commessa_importa_fasi(:o2,'[{"nome":"Sconto","voci":[{"descrizione":"sconto","quantita":1,"importo":-100}]}]','computo','DETR')->>'aggiunte' as "4b capitolo di soli sconti ACCETTATO (errato)";
rollback;

\echo ## 5. stesso computo, fasi rinominate: zero righe nuove
begin; set local request.jwt.claims=:adm; set local role authenticated;
select commessa_importa_fasi(:o2,'[{"nome":"Murature","documento":"computo:1","voci":[{"descrizione":"muro","unita":"mq","quantita":3,"importo":1000,"riga":"r1"},{"descrizione":"muro","unita":"mq","quantita":3,"importo":1000,"riga":"r2"}]}]','computo','C1');
select '5a righe (attese 2)', count(*) from order_work_phase_voci where order_id=:o2 and origine_codice in ('C1','AUDIT');
select commessa_importa_fasi(:o2,'[{"nome":"Altro nome","documento":"computo:1","voci":[{"descrizione":"muro","unita":"mq","quantita":3,"importo":1000,"riga":"r1"},{"descrizione":"muro ritoccato","unita":"mq","quantita":3,"importo":1200,"riga":"r2"}]}]','computo','C1');
select '5b righe (attese 2)', count(*) from order_work_phase_voci where order_id=:o2 and origine_codice in ('C1','AUDIT');
select commessa_importa_fasi(:o2,'[{"nome":"Terzo nome","documento":"computo:1","voci":[{"descrizione":"muro","unita":"mq","quantita":3,"importo":1000,"riga":"r1"},{"descrizione":"nuova","unita":"mq","quantita":3,"importo":50,"riga":"r3"}]}]','computo','C1');
select '5c righe (attese 3)', count(*) from order_work_phase_voci where order_id=:o2 and origine_codice in ('C1','AUDIT');
rollback;
begin; set local request.jwt.claims=:adm; set local role authenticated;
select commessa_importa_fasi(:o2,'[{"nome":"A","voci":[{"descrizione":"x","quantita":1,"importo":100}]}]','computo','AUDIT');
select commessa_importa_fasi(:o2,'[{"nome":"B","voci":[{"descrizione":"x","quantita":1,"importo":100}]}]','computo','AUDIT');
select '5d senza chiave, righe (attesa 1)', count(*) from order_work_phase_voci where order_id=:o2 and origine_codice in ('C1','AUDIT');
rollback;

begin; set local request.jwt.claims=:adm; set local role authenticated;
select commessa_importa_fasi(:o2,'[{"nome":"Piano terra","voci":[{"descrizione":"pulizia","quantita":1,"importo":10}]}]','computo','AUDIT') is not null;
select '5e riga uguale in un altro capitolo: entra (attesa 1 voce)', commessa_importa_fasi(:o2,'[{"nome":"Piano terra","voci":[{"descrizione":"pulizia","quantita":1,"importo":10}]},{"nome":"Primo piano","voci":[{"descrizione":"pulizia","quantita":1,"importo":10}]}]','computo','AUDIT');
rollback;
begin; set local request.jwt.claims=:adm; set local role authenticated;
-- Riga importata prima di questa migrazione: nessuna chiave, si riconosce dal contenuto.
select commessa_importa_fasi(:o2,'[{"nome":"Vecchia","voci":[{"descrizione":"x","unita":"mq","quantita":2.50,"importo":100}]}]','computo','AUDIT') is not null;
set local role postgres; delete from order_fasi_import_righe where order_id=:o2; set local role authenticated;
select '5f importazione vecchia, fase rinominata (attese 0 voci)', commessa_importa_fasi(:o2,'[{"nome":"Nuovo nome","voci":[{"descrizione":" X ","unita":"MQ","quantita":2.5,"importo":100,"documento":"computo:9","riga":"z"}]}]','computo','AUDIT');
rollback;

\echo ## 6. insert con RETURNING: azienda propria si, altra azienda no
begin; set local request.jwt.claims=:adm; set local role authenticated;
insert into order_work_phases(company_id,order_id,name,importo_venduto) values('d2000000-0000-4000-a000-000000000002',:o2,'Mia',100) returning '6a ok';
set constraints all immediate;
rollback;
begin; set local request.jwt.claims=:altra; set local role authenticated;
insert into order_work_phases(company_id,order_id,name,importo_venduto) values('d2000000-0000-4000-a000-000000000002',:o2,'Altrui',100) returning '6b ACCETTATO (errato)';
rollback;

\echo ## 7. variante approvata alza il limite, anche su una commessa gia oltre
begin; set local request.jwt.claims='{}'; set local role postgres;
insert into ordini_variazione(id,company_id,order_id,numero_odv,titolo,descrizione,impatto_economico,status)
 values('70000000-0000-4000-a000-000000000002','d2000000-0000-4000-a000-000000000002',:o2,9901,'Prova limite','prova',500,'in_attesa'),
       ('70000000-0000-4000-a000-000000000048','d2000000-0000-4000-a000-000000000002',:o48,9902,'Prova limite','prova',500,'in_attesa');
update ordini_variazione set status='approvato' where titolo='Prova limite';
set constraints all immediate;
select '7a fasi da variante (attese 2 da 500)', count(*), min(importo_venduto) from order_work_phases where name='Lavoro extra · Prova limite' and order_id in (:o2,:o48);
set constraints all deferred;
set local request.jwt.claims=:adm; set local role authenticated;
insert into order_work_phases(company_id,order_id,name,importo_venduto) values('d2000000-0000-4000-a000-000000000002',:o2,'Fino al limite',32000);
set constraints all immediate;
select '7b contratto 32000 piu variante 500 pieni: ok', sum(importo_venduto) from order_work_phases_visibili where order_id=:o2;
insert into order_work_phases(company_id,order_id,name,importo_venduto) values('d2000000-0000-4000-a000-000000000002',:o2,'Due centesimi',0.02);
select '7c ACCETTATO (errato)';
rollback;

\echo ## 8. a mano oltre il limite: solo con motivo, e resta scritto chi, quando, quanto
begin; set local request.jwt.claims=:adm; set local role authenticated;
insert into order_work_phases(company_id,order_id,name,importo_venduto) values('d2000000-0000-4000-a000-000000000002',:o2,'Fase a mano',100) returning id as fase \gset
savepoint a;
select fase_venduto_oltre_contratto(:'fase',40000,'  ') as "8a ACCETTATO senza motivo (errato)";
rollback to a;
select '8b eccedenza (attesa 8000)', fase_venduto_oltre_contratto(:'fase',40000,'Lavori ordinati a voce');
set constraints all immediate;
select '8c registro', tipo, fase_nome, importo_prima, importo_dopo, venduto_totale, limite, eccedenza, motivo, autore is not null, autore_nome from order_venduto_eccezioni where order_id=:o2;
savepoint b;
insert into order_venduto_eccezioni(company_id,order_id,tipo,venduto_totale,limite,eccedenza,motivo) values('d2000000-0000-4000-a000-000000000002',:o2,'conferma',9e9,0,1,'falso');
rollback to b;
set local request.jwt.claims=:altra;
select '8d altra azienda legge (attese 0)', count(*) from order_venduto_eccezioni;
select fase_venduto_oltre_contratto(:'fase',90000,'intruso') as "8e ACCETTATO (errato)";
rollback;

\echo ## 9. contratto a zero: importazione respinta
begin; set local request.jwt.claims=:adm; set local role authenticated;
update orders set total_amount=0 where id=:o2;
select commessa_importa_fasi(:o2,'[{"nome":"Zero","voci":[{"descrizione":"x","quantita":1,"importo":10}]}]','computo','ZERO') as "9 ACCETTATO (errato)";
rollback;

\echo ## 10. prime lavorazioni dal computo: dentro il contratto come prima; con contratto scontato nascono senza venduto
begin; set local request.jwt.claims='{}';
create temp table v10 on commit drop as select u.id computo, u.order_id ordine, gen_random_uuid() x from computo_uploads u where u.company_id='d2000000-0000-4000-a000-000000000002' limit 1;
grant select on v10 to authenticated;
set local session_replication_role=replica;
delete from order_work_phase_voci where order_id=(select ordine from v10);
delete from order_work_phases where order_id=(select ordine from v10);
set local session_replication_role=origin;
savepoint base;
update orders set total_amount=(select sum(importo_computo) from computo_voci_estratte where computo_upload_id=(select computo from v10)) where id=(select ordine from v10);
set local request.jwt.claims=:adm; set local role authenticated;
select '10a', commessa_lavorazioni_dal_computo(ordine,computo,'{}') from v10;
set constraints all immediate;
select '10a venduto e contratto (uguali)', sum(f.importo_venduto), (select total_amount from orders_visibili where id=(select ordine from v10)) from order_work_phases_visibili f where order_id=(select ordine from v10);
rollback to base;
update orders set total_amount=1000 where id=(select ordine from v10);
set local request.jwt.claims=:adm; set local role authenticated;
select '10b', commessa_lavorazioni_dal_computo(ordine,computo,'{}') from v10;
set constraints all immediate;
select '10b venduto (atteso vuoto)', sum(importo_venduto), count(*) from order_work_phases_visibili where order_id=(select ordine from v10);
select '10b registro', tipo, venduto_totale, limite, eccedenza from order_venduto_eccezioni where order_id=(select ordine from v10);
rollback;

\echo ## 11. commessa e fasi create insieme, oltre il contratto: la commessa nasce, venduto da ripartire
begin; set local request.jwt.claims='{}'; set local role postgres;
insert into orders select (jsonb_populate_record(o, jsonb_build_object('id','11000000-0000-4000-a000-000000000011','order_code','PROVA-11','total_amount',100,'created_at',now()))).* from orders o where id=:o2;
insert into order_work_phases(company_id,order_id,name,importo_venduto) values('d2000000-0000-4000-a000-000000000002','11000000-0000-4000-a000-000000000011','Una',300);
set constraints all immediate;
select '11 venduto (atteso vuoto)', importo_venduto from order_work_phases where order_id='11000000-0000-4000-a000-000000000011';
rollback;

\echo ## 12. chi non vede gli importi: quantita si, importi no, e lo sa; il messaggio del limite non dice cifre
begin;
create temp table v12 on commit drop as select '2c5ab409-932c-4d19-af06-154c6d1bfa5f'::uuid u;
create or replace function pg_temp.nulla() returns void language sql as 'select';
alter function public.has_permission_for_company(uuid,text,uuid) rename to hpfc_vera;
create function public.has_permission_for_company(_user_id uuid,_permission text,_company_id uuid) returns boolean language sql stable security definer set search_path='' as
 $$ select _permission<>'can_view_order_amounts' and public.hpfc_vera(_user_id,_permission,_company_id) $$;
grant execute on function public.has_permission_for_company(uuid,text,uuid) to authenticated;
set local request.jwt.claims=:adm; set local role authenticated;
select '12a', commessa_importa_fasi(:o2,'[{"nome":"Senza importi","voci":[{"descrizione":"x","quantita":1,"importo":10}]}]','computo','NOIMP');
set local role postgres;
select '12b venduto e importo (attesi vuoti)', f.importo_venduto, v.importo from order_work_phases f join order_work_phase_voci v on v.phase_id=f.id where f.name='Senza importi' and f.order_id=:o2;
insert into order_work_phases(company_id,order_id,name,importo_venduto) values('d2000000-0000-4000-a000-000000000002',:o2,'Oltre',900000);
set constraints all immediate;
rollback;
