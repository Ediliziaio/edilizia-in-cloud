-- Commessa sintetica, solo nel clone locale di Demo Azienda 2.
begin;
do $$ begin
 if current_database() !~ '^ce22_[a-f0-9]{10}$' or not exists(select from companies where id='d2000000-0000-4000-a000-000000000002' and email='ce22@example.invalid')
 then raise exception 'Solo clone CE22'; end if;
end$$;
select id utente from auth.users where email='ce22-admin@example.invalid' \gset
select set_config('request.jwt.claim.sub',:'utente',true) as utente, set_config('request.jwt.claims',jsonb_build_object('sub',:'utente','role','authenticated')::text,true) as claims \gset ce_
do $$
declare
 a uuid:='d2000000-0000-4000-a000-000000000002';
 o uuid:='d2330000-0000-4000-a000-000000000033';
 cm uuid; fase uuid; voce uuid; origine uuid; d uuid; scheda uuid; c uuid; q uuid; v uuid; m uuid; s uuid; f uuid; k uuid; dip uuid; rata uuid;
 r record; l record; x record; i integer:=0; totale numeric; data_lavori date;
 nome text; iva text; conti jsonb; team uuid;
 dal date:=(date_trunc('month',current_date)-interval '8 months')::date;
 al date:=(dal+interval '3 months -1 day')::date;
begin
 if exists(select from orders where id=o) then raise exception 'CE33 già inserita'; end if;
 insert into orders(id,company_id,description,client_name,indirizzo_lavori,total_amount,vat_rate,work_start_date,work_end_date,percentuale_avanzamento)
 values(o,a,'Casa delle Magnolie · Ristrutturazione integrale CE33','Famiglia Demo','Via delle Magnolie 33, Bologna',80000,0,dal,al,100);
 insert into computo_uploads(company_id,order_id,titolo,oggetto_lavori,committente,data_computo,file_name,file_type,file_size,storage_path,extraction_status,stato,totale_dichiarato,totale_calcolato,contrattuale_dal)
 values(a,o,'CE33 · Appartamento 120 m²','Ristrutturazione interna e impianti','Famiglia Demo',dal,'CE33.xlsx','xlsx',0,'','completed','bozza',80000,80000,null) returning id into cm;
 for x in select * from (values ('M','Materiali edili'),('N','Noleggio attrezzature'),('T','Spese di trasporto')) z(cod,descr) loop
   insert into contabilita_conti(company_id,codice,descrizione,natura) values(a,'CE33.'||x.cod,x.descr,'costo');
 end loop;
 select jsonb_object_agg(case codice when 'CE33.M' then '1' when 'CE33.N' then '2' else '3' end,'conto:'||id)
 into conti from contabilita_conti where company_id=a and codice in ('CE33.M','CE33.N','CE33.T');
 -- Le ore interne e la quota materiali sono budget distinti, gli affidamenti coprono la fornitura e posa.
 for r in select * from (values
 (1,'Allestimento e demolizioni',0,13,12000,'Luca','Muratore',120,28,4200,3960,0,0,0),
 (2,'Impianto idraulico',14,25,8500,'Acqua Demo',null,0,0,0,0,50,96,4600),
 (3,'Impianto elettrico',26,37,14000,'Luce Demo',null,0,0,0,0,100,90,9400),
 (4,'Murature e intonaci',38,55,16000,'Marco','Caposquadra',160,25,6500,6400,0,0,0),
 (5,'Pavimenti e rivestimenti',56,70,14500,'Posa Demo',null,0,0,0,0,80,110,8500),
 (6,'Finiture e consegna',71,89,15000,'Elia','Imbianchino',140,24,5300,5200,0,0,0)
 ) z(pos,titolo,inizio,fine,venduto,esecutore,ruolo,ore,tariffa,acquisto,materiali,qty,prezzo,budget) loop
 data_lavori:=case when r.pos=6 then al else dal+r.fine end;
 insert into order_work_phases(company_id,order_id,name,position,start_date,end_date,importo_venduto,status,percentuale,completata_il)
 values(a,o,r.titolo,r.pos,dal+r.inizio,data_lavori,r.venduto,'completata',100,data_lavori) returning id into fase;
 for l in select * from (values
 (1,1,'Protezioni e allestimento',120,'m²',15),(1,2,'Rimozione pavimenti',120,'m²',40),(1,3,'Demolizione tramezzi e sgombero',90,'m²',60),
 (2,1,'Linee acqua e scarichi',50,'m',170),
 (3,1,'Quadro e punti elettrici',100,'cad',140),
 (4,1,'Nuovi divisori',80,'m²',95),(4,2,'Ripristino intonaci',200,'m²',30),(4,3,'Massetti',120,'m²',20),
 (5,1,'Fornitura e posa gres',80,'m²',181.25),
 (6,1,'Rasatura e tinteggiatura',400,'m²',20),(6,2,'Porte interne',8,'cad',750),(6,3,'Pulizia e collaudo',1,'corpo',1000)
 ) z(fas,pos,descr,qty,um,prezzo) where fas=r.pos order by pos loop
 i:=i+1;
 totale:=round(l.qty*l.prezzo,2);
 insert into computo_voci_estratte(computo_upload_id,company_id,capitolo_numero,capitolo_nome,codice_voce,descrizione_breve,unita_misura,quantita,prezzo_unitario_computo,importo_computo,prezzo_unitario_impresa,importo_impresa,ordine,is_included)
 values(cm,a,r.pos,r.titolo,'CE33.'||i,l.descr,l.um,l.qty,l.prezzo,totale,l.prezzo,totale,i,true) returning id into origine;
 insert into order_work_phase_voci(company_id,order_id,phase_id,position,descrizione,origine,origine_id,origine_codice,quantita,unita,importo,costo_manodopera,costo_materiali)
 values(a,o,fase,l.pos,l.descr,'computo',origine,'CE33.'||i,l.qty,l.um,totale,case when r.qty>0 then r.prezzo else r.tariffa*r.ore*l.prezzo/r.venduto end,
 case when l.pos=1 then r.materiali::numeric/l.qty else 0 end) returning id into voce;
 end loop;
 if r.qty>0 then
    nome:=r.esecutore||' CE33';
    iva:=case r.pos when 2 then '00000000331' when 3 then '00000000349' else '00000000356' end;
    totale:=r.qty*r.prezzo;
    insert into subappaltatori(company_id,ragione_sociale) values(a,nome) returning id into d;
    insert into subappaltatori_sicurezza(company_id,order_id,ragione_sociale,piva,campo_subappaltatore_id) values(a,o,nome,iva,d) returning id into scheda;
    insert into suppliers(company_id,name,vat_number,tipo) values(a,nome,iva,'subappalto');
    insert into external_teams(company_id,name,subappaltatore_id,vat_rate) values(a,nome,d,0) returning id into team;
    insert into order_external_teams(order_id,external_team_id,phase_id,cost_preventivo,total_cost,vat_rate)values(o,team,fase,r.budget,0,0);
    insert into contratti_subappalto(company_id,order_id,subappaltatore_id,numero_contratto,descrizione_lavori,importo_contrattuale,ritenuta_garanzia_pct)
    values(a,o,scheda,'CE33-'||r.pos,r.titolo,totale,0) returning id into c;
    insert into subappalto_confronti(company_id,order_id,contratto_id,versione,budget,offerta,motivo)
    values(a,o,c,1,r.budget,totale+150,'Offerta iniziale');
    insert into subappalto_affidamenti(company_id,order_id,voce_id,subappaltatore_id,contratto_id,quantita,prezzo_unitario,comprende,stato)
     values(a,o,voce,d,c,r.qty,r.prezzo,'fornitura_e_posa','a_contratto');
    q:=gen_random_uuid();v:=gen_random_uuid();m:=gen_random_uuid();s:=gen_random_uuid();
    perform subappalto_quadro_registra(a,c,q,jsonb_build_array(jsonb_build_object('id',v,'descrizione',r.titolo,'base','misura','unita',case r.pos when 2 then 'm' when 3 then 'cad' else 'm²' end,'quantita',r.qty,'prezzo',r.prezzo)),'sal_periodici',30,'Lavori CE33',totale);
    perform subappalto_misura_registra(a,q,v,m,data_lavori,r.qty,'Libretto CE33');
    perform subappalto_misura_verifica(a,m,1,r.qty,'Approvazione CE33');
    perform subappalto_sal_da_misure(a,c,s,array[m],data_lavori,0,'Lavori CE33');
    insert into fatture_ricevute(company_id,cedente_piva,cedente_ragione_sociale,numero_fattura,data_fattura,imponibile_totale,totale_documento,iva_totale,tipo_documento)
     values(a,iva,nome,'CE33-'||r.pos,data_lavori,totale,totale,0,'TD01') returning id into f;
    k:=(fattura_collega_commesse(f,jsonb_build_array(jsonb_build_object('order_id',o,'importo',totale)),0,null)->>'company_cost_id')::uuid;
    perform subappalto_collega_fattura(f,c,s,'manuale','Lavori CE33','[]',false);
    update order_external_teams set total_cost=totale,cost_preventivo=r.budget where order_id=o and phase_id=fase;
    update company_costs set order_external_team_id=(select id from order_external_teams where order_id=o and phase_id=fase),order_work_phase_id=fase where id=k;
    perform registra_pagamento_sal_sub(s,gen_random_uuid(),case when r.pos=5 then totale/2 else totale end,data_lavori+5,'bonifico','Lavori CE33',k);
 else
    insert into employees(company_id,first_name,last_name,qualifica,area,profilo_costo,costo_orario,data_assunzione)
    values(a,r.esecutore,'Demo CE33',r.ruolo,'cantiere','operaio',r.tariffa,dal) returning id into dip;
    insert into order_employees(order_id,employee_id,hours_worked,hourly_rate,total_cost,phase_id,cost_preventivo,planned_hours,planned_hourly_rate)
    values(o,dip,r.ore,r.tariffa,r.ore*r.tariffa,fase,(r.ore-4)*r.tariffa,r.ore-4,r.tariffa);
    insert into fatture_ricevute(company_id,cedente_piva,cedente_ragione_sociale,numero_fattura,data_fattura,imponibile_totale,totale_documento,iva_totale,tipo_documento,righe,conti_righe)
    values(a,'00000000000','Edilforniture Demo','CE33-'||r.pos,data_lavori,r.acquisto,r.acquisto*1.22,r.acquisto*0.22,'TD01',
     jsonb_build_array(jsonb_build_object('numero_linea',1,'descrizione','Materiali '||r.titolo,'imponibile',r.acquisto-600),
     jsonb_build_object('numero_linea',2,'descrizione','Noleggio','imponibile',400),
     jsonb_build_object('numero_linea',3,'descrizione','Trasporto','imponibile',200)),conti) returning id into f;
    k:=(fattura_collega_commesse(f,jsonb_build_array(jsonb_build_object('order_id',o,'importo',r.acquisto)),0,null)->>'company_cost_id')::uuid;
    update company_costs set order_work_phase_id=fase where id=k;
 end if;
 end loop;
 update computo_uploads set stato='contrattuale',contrattuale_dal=dal where id=cm;
 for i in 1..2 loop
   data_lavori:=case when i=1 then dal+45 else al end;
   insert into order_installments(order_id,position,label,type,amount,expected_date,is_paid,paid_date)
   values(o,i,case i when 1 then 'Primo SAL' else 'Saldo' end,case i when 1 then 'deposit' else 'balance' end,40000,data_lavori+15,i=1,case when i=1 then data_lavori+15 end) returning id into rata;
   insert into sal_records(company_id,order_id,numero_sal,stato,importo_totale,data_emissione,installment_id) values(a,o,i,'approvato',40000,data_lavori,rata);
 end loop;
 insert into company_costs(company_id,name,category,amount,cost_type,recurrence,documento_data,due_date,recurrence_end_date,vat_rate)
 select a,descr||' · CE33',descr,costo,'fixed','monthly',dal,dal,al,0 from (values
 ('Affitto ufficio',1200),('Affitto magazzino',850),('Utenze e telefonia',300),('Commercialista',350),('Software e assicurazioni',300)) voci(descr,costo);
 -- Rettifica cumulativa. Il SAL già approvato rimane intatto, senza creare una terza rata.
 insert into sal_records(company_id,order_id,numero_sal,stato,importo_totale,data_emissione) values(a,o,3,'approvato',80000,al+1);

 insert into order_stime_a_finire(company_id,order_id,voce,importo) select a,o,unnest(array['materiali','noleggi','cantiere']),0;
 -- Informazioni operative della demo, anagrafica cliente senza credenziali.
 insert into suppliers(company_id,name,vat_number,tipo) values(a,'Edilforniture Demo','00000000000','materiali') returning id into d;
 update company_costs set supplier_id=d where order_id=o and order_external_team_id is null;
 insert into profiles(id,company_id,email,first_name,last_name,is_blocked,portal_disabled) values(gen_random_uuid(),a,'cliente-ce33@example.invalid','Famiglia','Demo',true,true) returning id into d;
 insert into sedi(company_id,nome,tipo,indirizzo,citta) values(a,'Sede CE33','ufficio','Via Demo 33','Bologna') returning id into k;
 insert into order_statuses(company_id,name,position) values(a,'Lavori completati',90) returning id into s;
 update orders set customer_id=d, assigned_to=auth.uid(),capomastro_user_id=auth.uid(),current_status_id=s,
  tipo_lavoro='Ristrutturazione',work_description='Appartamento di 120 m², rifacimento impianti, pavimenti e finiture',
  sede_id=k,client_email='cliente-ce33@example.invalid',client_address=indirizzo_lavori,work_lat=44.49,work_lng=11.34,
  expected_date=al,fulfillment_status='completed',next_action='Verificare il saldo cliente e chiudere il contratto di posa',next_action_date=al+16
 where id=o;
 insert into order_items(order_id,name,natura_riga,phase_id,computo_voce_id,quantity,unita_misura,unit_price,position)
 select o,vv.descrizione,'lavorazione',vv.phase_id,cv.id,vv.quantita,vv.unita,cv.prezzo_unitario_impresa,cv.ordine
 from order_work_phase_voci vv join computo_voci_estratte cv on cv.id=vv.origine_id where vv.order_id=o;
 insert into adempimenti_sicurezza(company_id,order_id,titolo,scadenza_data,note)
 values(a,o,'Archiviare la documentazione di sicurezza',al+30,'Esercitazione CE33');
 insert into internal_chat_channels(company_id,order_id,name,created_by) values(a,o,'Casa delle Magnolie CE33',auth.uid());
 insert into tasks(company_id,order_id,title,due_date,created_by,assigned_to) values(a,o,'Verificare saldo e chiusura del contratto di posa',al+16,auth.uid(),auth.uid());
 if (select count(*) from scadenzario_fonti(a) where order_id=o)<>7 then raise exception 'Scadenze non coerenti';end if;
 if (select consuntivo from v_ordine_marginalita where id=o) is distinct from 49320 then raise exception 'Costi errati';end if;
 set local role authenticated;
 -- Scadenze esplicite delle tre fatture miste, collegate allo stesso costo.
 insert into scadenze(company_id,order_id,cost_id,supplier_id,tipo,description,amount,due_date,created_by)
 select a,o,sc.cost_id,sc.supplier_id,sc.tipo,sc.description,sc.amount,sc.due_date,auth.uid()
 from scadenzario_fonti(a) sc where sc.order_id=o and sc.cost_id is not null and sc.paid_amount=0 and sc.auto_source='fonte_costo';
 if (select count(*) from scadenzario_fonti(a) where order_id=o)<>7
   or (select sum(amount-paid_amount) from scadenzario_fonti(a) where order_id=o and direction='uscita') is distinct from 23920
   or (select count(*) from scadenze where order_id=o)<>3
   or (select count(*) from prima_nota_entries where order_id=o and direction='uscita')<>3
 then raise exception 'Scadenze o pagamenti incoerenti';end if;
 reset role;
 select * into strict x from v_ordine_marginalita where id=o;
 if x.consuntivo is distinct from 49320 or x.margine is distinct from 30680 or x.costo_diretto is distinct from 16000
   or (select count(*) from order_external_teams where order_id=o)<>3
   or (select sum(importo_lordo) from sal_subappaltatori where contratto_id in (select id from contratti_subappalto where order_id=o))<>22600
   or private.sal_sub_da_fatturare(o)<>0 or (select sum(hours_worked) from order_employees where order_id=o)<>420
   or (select sum(importo_computo) from computo_voci_estratte where computo_upload_id=cm)<>80000
   or exists(select from order_work_phases p where p.order_id=o and p.importo_venduto is distinct from (select sum(importo) from order_work_phase_voci where phase_id=p.id))
   or (select consuntivo from v_ordine_marginalita where company_id=a and description='Ristrutturazione completa · CE22') is distinct from 50000
 then raise exception 'CE33 non quadra %',x;end if;
 raise notice 'CE33 %',x;
end$$;
commit;
