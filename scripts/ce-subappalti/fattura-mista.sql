-- Solo demo CE22. Annulla anche le prove riuscite.
begin;
set local statement_timeout='30s';
do $$begin
 if current_database() !~ '^ce22_[a-f0-9]{10}$'
  or not exists(select from companies where id='d2000000-0000-4000-a000-000000000002' and email='ce22@example.invalid')
 then raise exception 'Solo clone CE22'; end if;
end$$;
select id utente from auth.users where email='ce22-admin@example.invalid' \gset
select set_config('request.jwt.claim.sub',:'utente',true) as utente,
 set_config('request.jwt.claims',jsonb_build_object('sub',:'utente','role','authenticated')::text,true) as claims \gset ce_
insert into contabilita_conti(company_id,codice,descrizione,natura)
 select 'd2000000-0000-4000-a000-000000000002',cod,'Servizi CE22','costo' from (values ('CE31.N'),('CE31.T'),('CE31.M')) v(cod);
set local role authenticated;
do $$
declare
 a uuid:='d2000000-0000-4000-a000-000000000002'; o uuid; b uuid; f uuid:=gen_random_uuid(); k uuid;
 m uuid; n uuid; t uuid; r jsonb; x jsonb; y jsonb; iniziale numeric; dopo numeric;
begin
 select id into strict o from orders where company_id=a and description='Ristrutturazione completa · CE22';
 select id into strict m from contabilita_conti where company_id=a and codice='CE31.M';
 select id into strict n from contabilita_conti where company_id=a and codice='CE31.N';
 select id into strict t from contabilita_conti where company_id=a and codice='CE31.T';
 select consuntivo into strict iniziale from v_ordine_marginalita where id=o;
 if iniziale is distinct from 50000 then raise exception 'Baseline diversa %',iniziale; end if;
 insert into orders(company_id,description,total_amount,vat_rate) values(a,'CE31 secondo cantiere',2000,0) returning id into b;
 insert into fatture_ricevute(id,company_id,cedente_piva,cedente_ragione_sociale,numero_fattura,data_fattura,imponibile_totale,totale_documento,iva_totale,tipo_documento,righe,conti_righe)
 values(f,a,'00000000000','CE31 Prova mista','CE31-MISTA',current_date,1000,1220,220,'TD01',
 '[{"numero_linea":10,"descrizione":"Mattoni","imponibile":700},{"numero_linea":20,"descrizione":"Noleggio","prezzo_totale":200},{"numero_linea":30,"descrizione":"Trasporto","imponibile":100}]',
 jsonb_build_object('10','conto:'||m,'20','conto:'||n,'30','conto:'||t));
 select contabilita_righe_costo(jsonb_build_object('acquisti',m),righe,conti_righe,1000,0,'acquisti','CE31')
 into strict x from fatture_ricevute where id=f;
 if jsonb_array_length(x)<>3 or not (x @> jsonb_build_array(jsonb_build_object('conto_id',m,'dare',700),jsonb_build_object('conto_id',n,'dare',200),jsonb_build_object('conto_id',t,'dare',100)))
 then raise exception 'Contabilità errata %',x;end if;
 r:=fattura_collega_commesse(f,jsonb_build_array(jsonb_build_object('order_id',o,'importo',1000)),0,null);
 k:=(r->>'company_cost_id')::uuid;
 select parti into strict x from parti_costi_commessa(o,array[k]);
 if jsonb_array_length(x)<>3 or not (x @> jsonb_build_array(jsonb_build_object('conto_generale_id',n,'importo',200),jsonb_build_object('conto_generale_id',t,'importo',100),jsonb_build_object('conto_generale_id',m,'importo',700)))
 then raise exception 'Conti su un cantiere %',x;end if;
 select consuntivo into strict dopo from v_ordine_marginalita where id=o;
 if dopo is distinct from 51000 then raise exception 'Costo con IVA o doppio %',dopo; end if;
 raise notice 'CE31 singola % = %',x,dopo;
 for i in 1..2 loop
   r:=fattura_collega_commesse(f,jsonb_build_array(
     jsonb_build_object('order_id',o,'importo',900,'righe',array[10,20]),
     jsonb_build_object('order_id',b,'importo',100,'righe',array[30])),0,null);
   if (r->>'company_cost_id')::uuid is distinct from k then raise exception 'Costo duplicato';end if;
   select parti into strict x from parti_costi_commessa(o,array[k]);
   select parti into strict y from parti_costi_commessa(b,array[k]);
   if jsonb_array_length(x)<>2 or jsonb_array_length(y)<>1 or
      not(x @> jsonb_build_array(jsonb_build_object('conto_generale_id',n,'importo',200),jsonb_build_object('conto_generale_id',m,'importo',700)))
      or not(y @> jsonb_build_array(jsonb_build_object('conto_generale_id',t,'importo',100))) then raise exception 'Conti incrociati % %',x,y;end if;
   if (select consuntivo from v_ordine_marginalita where id=o) is distinct from 50900
    or (select consuntivo from v_ordine_marginalita where id=b) is distinct from 100
    or (select margine from economia_commesse(array[o])) is distinct from 34100
    then raise exception 'Totale commesse errato'; end if;
 end loop;
 raise notice 'CE31 due cantieri 900 + 100, ripetizione OK, margine 34.100';
 insert into fatture_ricevute(company_id,cedente_piva,cedente_ragione_sociale,numero_fattura,data_fattura,imponibile_totale,totale_documento,iva_totale,tipo_documento,righe,conti_righe)
 select a,cedente_piva,cedente_ragione_sociale,'CE31-SCONTO',current_date,950,1159,209,'TD01',righe,conti_righe
 from fatture_ricevute where id=f returning id into f;
 r:=fattura_collega_commesse(f,jsonb_build_array(jsonb_build_object('order_id',o,'importo',950)),0,null);
 k:=(r->>'company_cost_id')::uuid;
 update companies set contabilita_generale_attiva=true where id=a;
 x:=fattura_conto_generale_leggi(a,f);
 perform fattura_conto_generale_salva(a,f,m,(x->>'conto_generale_id')::uuid,x->>'version');
 select parti into strict x from parti_costi_commessa(o,array[k]);
 select contabilita_righe_costo(jsonb_build_object('acquisti',m),righe,conti_righe,950,0,'acquisti','CE31')
 into strict y from fatture_ricevute where id=f;
 if jsonb_array_length(x)<>3 or jsonb_array_length(y)<>3 or
 (select sum((p->>'importo')::numeric) from jsonb_array_elements(x) p) is distinct from 950 or
 exists(select from jsonb_array_elements(x) p where not y @> jsonb_build_array(jsonb_build_object('conto_id',p->>'conto_generale_id','dare',p->'importo')))
 then raise exception 'Sconto non riconciliato % %',x,y; end if;
 raise notice 'CE31 sconto di testata 50, conti uguali alla scrittura %',x;
end$$;
rollback;
