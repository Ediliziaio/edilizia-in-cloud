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
insert into public.campo_rapportini(id,company_id,order_id,user_id,role_type,stato,ore_lavorate,descrizione_lavori)
select stock_id,'d2000000-0000-4000-a000-000000000002',order_id,auth.uid(),'employee','inviato',6,'Prova' from qa_ids;
insert into public.rapportino_voci_libere(id,company_id,order_id,rapportino_id,descrizione,quantita,unita)
select poi_id,'d2000000-0000-4000-a000-000000000002',order_id,stock_id,'Prova',2,'pz' from qa_ids;
insert into public.computo_uploads(id,company_id,order_id,uploaded_by,file_name,file_type,file_size,storage_path,extraction_status,stato)
select po_id,'d2000000-0000-4000-a000-000000000002',order_id,auth.uid(),'qa.pdf','pdf',100,'test/qa.pdf','review','bozza' from qa_ids;
insert into public.computo_voci_estratte(id,company_id,computo_upload_id,descrizione_breve,quantita,prezzo_unitario_computo,importo_computo,unita_misura)
select invoice_id,'d2000000-0000-4000-a000-000000000002',po_id,'Tetto',3,4,12,'m' from qa_ids;
insert into public.computo_voci_misure(company_id,voce_id,quantita)
select 'd2000000-0000-4000-a000-000000000002',invoice_id,3 from qa_ids;
update public.computo_uploads set stato='contrattuale' where id=(select po_id from qa_ids);
-- Il bootstrap Docker non installa i privilegi SELECT predefiniti di PostgREST.
-- Solo sulle tabelle di lettura della prova, con RLS attiva e rollback finale.
grant select on campo_rapportini,rapportino_modifiche,rapportino_voci_libere,computo_uploads,computo_voci_estratte,computo_voci_misure,orders to authenticated;
grant update on computo_uploads to authenticated;
grant update,insert on computo_voci_estratte to authenticated;
grant select on qa_ids to authenticated;
set local role authenticated;
do $$
declare q qa_ids; r campo_rapportini; v rapportino_voci_libere; variante uuid; piano jsonb; voce uuid;
begin
 select * into strict q from qa_ids;
 select * into strict r from campo_rapportini where id=q.stock_id;
 perform rapportino_correggi(r.id,r.updated_at,'{"ore_lavorate":8}','Controllo ore');
 if not exists(select 1 from campo_rapportini where id=r.id and ore_lavorate=8) or not exists(select 1 from rapportino_modifiche where rapportino_id=r.id and motivo='Controllo ore') then raise exception 'Rettifica ore o storico mancanti'; end if;
 begin
   perform rapportino_correggi(r.id,r.updated_at - interval '1 minute','{"ore_lavorate":10}','Versione vecchia');
   raise exception 'Versione obsoleta accettata';
 exception when sqlstate 'PT409' then null;
 end;
 select * into strict v from rapportino_voci_libere where id=q.poi_id;
 perform rapportino_voce_correggi(v.id,v.updated_at,'{"quantita":3}','Rettifica quantità');
 if not exists(select 1 from rapportino_voci_libere where id=v.id and quantita=3) then raise exception 'Rettifica riga mancante'; end if;
 variante:=computo_crea_variante(q.po_id,'Variante QA','Modifica del tetto');
 if not exists(select 1 from computo_uploads c join computo_voci_estratte e on e.computo_upload_id=c.id join computo_voci_misure m on m.voce_id=e.id where c.id=variante and c.stato='bozza' and c.variante_di=q.po_id and c.order_id=q.order_id and e.voce_origine_id=q.invoice_id and m.quantita=3) then raise exception 'Variante senza misure'; end if;
 select id into strict voce from computo_voci_estratte where computo_upload_id=variante;
 begin
   perform mcp_voce_computo(r.company_id,q.order_id,q.po_id,q.invoice_id,'Nuovo','m',4,3,'Prova',null,null);
   raise exception 'Contratto modificabile';
 exception when insufficient_privilege then null;
 end;
 piano:=mcp_voce_computo(r.company_id,q.order_id,variante,voce,'Nuovo','m',4,3.555,'Ricalcolo',null,null);
 if (piano#>>'{dopo,importo}')::numeric<>14.22 then raise exception 'Importo errato'; end if;
 begin
   perform mcp_voce_computo(r.company_id,q.order_id,variante,voce,'Nuovo','m',5,3.555,'Ricalcolo',piano->>'versione',q.invoice_key);
   raise exception 'Anteprima diversa accettata';
 exception when sqlstate 'PT409' then null;
 end;
 perform mcp_voce_computo(r.company_id,q.order_id,variante,voce,'Nuovo','m',4,3.555,'Ricalcolo',piano->>'versione',q.invoice_key);
 if not exists(select 1 from computo_voci_estratte e join computo_voci_misure m on m.voce_id=e.id where e.id=voce and e.importo_computo=14.22 and e.quantita=4 and m.quantita=3 and cardinality(e.warnings)>0) then raise exception 'Modifica incoerente'; end if;
 piano:=mcp_voce_computo(r.company_id,q.order_id,variante,null,'Nuova voce','pz',2,5,'Aggiunta',null,null);
 perform mcp_voce_computo(r.company_id,q.order_id,variante,null,'Nuova voce','pz',2,5,'Aggiunta',piano->>'versione',q.ddt_key);
 if not exists(select 1 from computo_voci_estratte where id=q.ddt_key and importo_computo=10) then raise exception 'Inserimento mancante'; end if;
end $$;
rollback;
