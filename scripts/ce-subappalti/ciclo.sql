-- Solo sul replay isolato ce22. Nessuna modifica persistente.
\set ON_ERROR_STOP on
begin;
set local statement_timeout='90s';
set local request.jwt.claims='{"role":"service_role"}';
select gen_random_uuid() azienda, gen_random_uuid() utente, gen_random_uuid() commessa \gset
insert into companies(id,name,email) values(:'azienda','CE22 sintetica','ce22@example.invalid');
insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data)
values(:'utente','ce22-admin@example.invalid','{}','{}');
insert into profiles(id,company_id,first_name,last_name,email)
values(:'utente',:'azienda','Admin','Prova','ce22-admin@example.invalid');
insert into user_roles(user_id,role) values(:'utente','company_admin');
select gen_random_uuid() altra, gen_random_uuid() esterno \gset
insert into companies(id,name,email) values(:'altra','CE22 esterna','ce22-other@example.invalid');
insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data)
values(:'esterno','ce22-other@example.invalid','{}','{}');
insert into profiles(id,company_id,first_name,last_name,email)
values(:'esterno',:'altra','Esterno','Prova','ce22-other@example.invalid');
insert into user_roles(user_id,role) values(:'esterno','company_admin');
insert into orders(id,company_id,description,total_amount,vat_rate)
values(:'commessa',:'azienda','CE22 ristrutturazione',85000,0);
select gen_random_uuid() conto \gset
insert into bank_accounts(id,company_id,external_account_id) values(:'conto',:'azienda','ce22-'||:'conto');
insert into bank_transactions(company_id,account_id,external_transaction_id,booking_date,amount,currency,status,transaction_type)
select :'azienda',:'conto','ce22-'||:'conto'||'-'||t.nome||i||j,current_date,-t.totale*(case i when 1 then 0.30 else 0.70 end)/2,'EUR','booked','debit'
from (values ('Demolizioni',4200),('Elettrico',8200),('Idraulico',9500),('Cartongesso',3100),('Finiture',7000),('Posa',18000)) t(nome,totale)
cross join generate_series(1,2) i cross join generate_series(1,2) j;
select set_config('ce.conto',:'conto',true) as conto,set_config('ce.azienda',:'azienda',true) as azienda,set_config('ce.commessa',:'commessa',true) as commessa,
 set_config('request.jwt.claim.sub',:'utente',true) as utente,
 set_config('request.jwt.claims',jsonb_build_object('sub',:'utente','role','authenticated')::text,true) \gset ce_
set local role authenticated;
do $$
declare
 a uuid:=current_setting('ce.azienda'); o uuid:=current_setting('ce.commessa');
 iva text; l record; d uuid; c uuid; v uuid; q uuid; m uuid; s uuid; f uuid; k uuid; richiesta uuid;
 atteso numeric:=0; totale numeric; quota numeric; i int; j int; r jsonb; pagamenti numeric; n int; ft record; sc record; nota uuid; tx uuid; pn uuid; rc uuid;
begin
 for l in select * from (values
 ('Demolizioni',100,42,'misura','m²',4000,4100),
 ('Elettrico',200,41,'ore','h',8300,8250),
 ('Idraulico',1,9500,'corpo','quota',9000,9300),
 ('Cartongesso',100,31,'misura','m²',3200,3100),
 ('Finiture',200,35,'misura','m²',6800,6900),
 ('Posa',1000,18,'misura','m²',16500,17200)
 ) t(nome,qty,prezzo,base,unita,budget,offerta) loop
 d:=gen_random_uuid(); c:=gen_random_uuid(); v:=gen_random_uuid(); q:=gen_random_uuid();
 totale:=l.qty*l.prezzo;
 iva:=lpad(totale::integer::text,11,'0');
 iva:=left(iva,10)||((10-(substring(iva,7,1)::int + substring(iva,8,1)::int*2%10 + substring(iva,8,1)::int*2/10 + substring(iva,9,1)::int)%10)%10)::text;
 insert into subappaltatori_sicurezza(id,company_id,order_id,ragione_sociale,piva) values(d,a,o,'Prova '||l.nome,iva);
 insert into suppliers(company_id,name,vat_number,tipo) values(a,'Prova '||l.nome,iva,'subappalto');
 insert into contratti_subappalto(id,company_id,order_id,subappaltatore_id,numero_contratto,descrizione_lavori,importo_contrattuale,ritenuta_garanzia_pct)
 values(c,a,o,d,'CE22-'||l.nome,l.nome,totale-100,0);
 perform subappalto_variante_registra(a,c,totale,0,'Adeguamento CE22');
 if not exists(select from subappalto_varianti_contratto where contratto_id=c and importo_prima=totale-100 and importo_dopo=totale) then raise exception 'Variante non registrata';end if;
 insert into subappalto_confronti(company_id,order_id,contratto_id,versione,budget,offerta,motivo)
 values(a,o,c,1,l.budget,l.offerta,'Offerta '||l.nome);
 perform subappalto_quadro_registra(a,c,q,jsonb_build_array(jsonb_build_object('id',v,'descrizione',l.nome,'base',l.base,'unita',l.unita,'quantita',l.qty,'prezzo',l.prezzo)),'sal_periodici',30,'Lavori sintetici',totale);
 for i in 1..2 loop
  m:=gen_random_uuid(); s:=gen_random_uuid(); f:=gen_random_uuid();
  quota:=case when i=1 then 0.30 else 0.70 end;
  perform subappalto_misura_registra(a,q,v,m,current_date,l.qty*(case when i=1 then 0.32 else quota end),'Libretto CE22 '||i);
  perform subappalto_misura_verifica(a,m,1,l.qty*quota,'Approvazione CE22');
  perform subappalto_sal_da_misure(a,c,s,array[m],current_date,0,'Prova CE22');
  perform subappalto_sal_da_misure(a,c,s,array[m],current_date,0,'Prova CE22');
  if (select importo_lordo from sal_subappaltatori where id=s) is distinct from totale*quota then raise exception 'SAL errato'; end if;
  atteso:=atteso+totale*quota;
  if (select consuntivo from economia_commesse(array[o])) is distinct from atteso
    or commessa_sal_sub_incluso(o) is distinct from totale*quota then
    raise exception 'Maturato errato prima della fattura % SAL %',l.nome,i;
  end if;
  begin
    update sal_subappaltatori set stato='contestato' where id=s;
    if not exists(select from subappalto_misure where id=m and sal_id is null) then raise exception 'Misura ancora vincolata';end if;
    perform subappalto_sal_da_misure(a,c,gen_random_uuid(),array[m],current_date,0,'Rettifica CE22');
    if (select count(*) from sal_subappaltatori where contratto_id=c and stato='verificato')<>1 then raise exception 'Rettifica SAL duplicata';end if;
    raise sqlstate 'Z0022';
  exception when sqlstate 'Z0022' then null;
  end;
  insert into fatture_ricevute(id,company_id,cedente_piva,cedente_ragione_sociale,numero_fattura,data_fattura,imponibile_totale,totale_documento,iva_totale,tipo_documento)
  values(f,a,iva,'Prova '||l.nome,'CE22-'||l.nome||i,current_date,totale*quota,totale*quota,0,'TD01');
  r:=fattura_collega_commesse(f,jsonb_build_array(jsonb_build_object('order_id',o,'importo',totale*quota)),0,null);
  k:=(r->>'company_cost_id')::uuid;
  perform subappalto_collega_fattura(f,c,s,'manuale','CE22','[]',false);
  if (select consuntivo from economia_commesse(array[o])) is distinct from atteso
    or commessa_sal_sub_incluso(o) is distinct from 0 then
    raise exception 'Maturato errato dopo la fattura % SAL %',l.nome,i;
  end if;
  if (select lower(category) from company_costs where id=k) is distinct from 'subappalto' then raise exception 'Categoria %',(select category from company_costs where id=k);end if;
  begin
    nota:=gen_random_uuid();
    insert into fatture_ricevute(id,company_id,cedente_piva,cedente_ragione_sociale,numero_fattura,data_fattura,imponibile_totale,totale_documento,iva_totale,tipo_documento)
    values(nota,a,iva,'Prova '||l.nome,'NC-'||l.nome||i,current_date,25,25,0,'TD04');
    perform nota_credito_collega(nota,jsonb_build_array(jsonb_build_object('fattura_id',f,'importo',25)));
    if (select residuo from fatture_ricevute_saldi(a,extract(year from current_date)::integer) where id=f) is distinct from totale*quota-25 then raise exception 'Nota non riconciliata';end if;
    perform nota_credito_scollega(nota);
    if (select residuo from fatture_ricevute_saldi(a,extract(year from current_date)::integer) where id=f) is distinct from totale*quota then raise exception 'Storno non riconciliato';end if;
    raise sqlstate 'Z0022';
  exception when sqlstate 'Z0022' then null;
  end;
  for j in 1..2 loop
    richiesta:=gen_random_uuid();
    perform registra_pagamento_sal_sub(s,richiesta,totale*quota/2,current_date,'bonifico','CE22',k);
    perform registra_pagamento_sal_sub(s,richiesta,totale*quota/2,current_date,'bonifico','CE22',k);
    select id into strict pn from prima_nota_entries where company_id=a and payment_request_id=richiesta;
    select id into strict tx from bank_transactions where company_id=a and external_transaction_id='ce22-'||current_setting('ce.conto')||'-'||l.nome||i||j;
    perform bank_associa_pagamenti(a,tx,array[pn]);
    select id into strict rc from bank_reconciliations where transaction_id=tx and prima_nota_id=pn and unmatched_at is null;
    perform bank_scollega_pagamento(rc);
    perform bank_scollega_pagamento(rc);
    if not exists(select from prima_nota_entries where id=pn and bank_transaction_id is null) then raise exception 'Pagamento mancante dopo lo scollegamento';end if;
    if (select residuo from fatture_ricevute_saldi(a,extract(year from current_date)::integer) where id=f) is distinct from totale*quota*(2-j)/2 then raise exception 'Residuo errato dopo lo scollegamento';end if;
    perform bank_associa_pagamenti(a,tx,array[pn]);
    if (select count(*) from bank_reconciliations where transaction_id=tx and prima_nota_id=pn and unmatched_at is null)<>1 then raise exception 'Abbinamento doppio';end if;
    select * into strict ft from fatture_ricevute_saldi(a,extract(year from current_date)::integer) where id=f;
    if ft.residuo is distinct from totale*quota*(2-j)/2 or ft.pagato is distinct from totale*quota*j/2 then
      raise exception 'Saldo fattura % atteso % rilevato %',l.nome,totale*quota*(2-j)/2,ft.residuo;
    end if;
    select sum(amount) dovuto,sum(paid_amount) pagato,count(*) righe into sc from scadenzario_fonti(a) where cost_id=k;
    if j=1 and (sc.righe=0 or sc.dovuto-sc.pagato is distinct from totale*quota/2) or
       j=2 and sc.righe>0 and sc.dovuto is distinct from sc.pagato then
      raise exception 'Scadenziario % rata % / %',l.nome,j,sc;
    end if;
    if (select consuntivo from economia_commesse(array[o])) is distinct from atteso
       or (select sum(amount) from prima_nota_entries where company_id=a and direction='uscita')
          is distinct from atteso-totale*quota*(2-j)/2 then
      raise exception 'Costo o uscita errata % SAL % pagamento %',l.nome,i,j;
    end if;
    if (select pagato_registrato from sal_subappaltatori where id=s) is distinct from totale*quota*j/2 then raise exception 'Pagamento errato';end if;
  end loop;
 end loop;
 select count(*),sum(pagato_registrato) into n,pagamenti from sal_subappaltatori where contratto_id=c and stato='pagato';
 if n<>2 or pagamenti is distinct from totale then raise exception 'Saldo errato';end if;
 raise notice 'CE22 % | 2 SAL | %',l.nome,pagamenti;
 end loop;
 if (select count(*) from prima_nota_entries where company_id=a and direction='uscita')<>24 or
 (select sum(amount) from prima_nota_entries where company_id=a and direction='uscita') is distinct from 50000::numeric then raise exception 'Prima nota incoerente';end if;
end$$;
reset role;
select set_config('ce.contratto',id::text,true) c from contratti_subappalto where company_id=:'azienda' limit 1 \gset ext_
select set_config('request.jwt.claim.sub',:'esterno',true) as utente,
 set_config('request.jwt.claims',jsonb_build_object('sub',:'esterno','role','authenticated')::text,true) as claims \gset ext_
set local role authenticated;
do $$
declare a uuid:=current_setting('ce.azienda');
begin
 if exists(select from contratti_subappalto where company_id=a)
 or exists(select from subappalto_confronti where company_id=a)
 or exists(select from sal_subappaltatori where company_id=a)
 or exists(select from company_costs where company_id=a)
 or exists(select from fatture_ricevute where company_id=a)
 or exists(select from prima_nota_entries where company_id=a)
 then raise exception 'Lettura tra aziende';end if;
 begin
  insert into subappalto_confronti(company_id,order_id,contratto_id,versione,budget,offerta,motivo)
  values(a,current_setting('ce.commessa')::uuid,current_setting('ce.contratto')::uuid,2,1,1,'CE22 esterno');
  raise exception 'Scrittura tra aziende';
 exception when insufficient_privilege then null;
 end;
end$$;
rollback;
