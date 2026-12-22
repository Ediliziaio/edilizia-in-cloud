begin;
do $$
declare seconda uuid; scr2 uuid; k2 uuid; req uuid:=gen_random_uuid(); debito uuid; riga uuid; scr uuid; n uuid; f uuid; r jsonb; c uuid:='d3000000-0000-4000-a000-000000000001'; s uuid; k uuid; a uuid; b uuid;
begin
if not exists(select from companies where id=c and name='Demo Azienda 2 · Locale') then raise exception 'demo'; end if;
perform set_config('request.jwt.claim.sub','d3000000-0000-4000-a000-000000000010',true);
update companies set contabilita_generale_attiva=true where id=c;
perform public.contabilita_piano_standard(c);
select id into strict a from contabilita_conti where company_id=c and codice='05.21';
select id into b from contabilita_conti where company_id=c and natura='attivo' and movimentabile and codice<>'05.21' limit 1;
scr:=public.contabilita_inserisci_scrittura(c,current_date,'Anticipo demo','Test estere',null,null,jsonb_build_array(jsonb_build_object('conto_id',a,'dare',300,'avere',0),jsonb_build_object('conto_id',b,'dare',0,'avere',300)),'manuale',null,null);
scr2:=public.contabilita_inserisci_scrittura(c,current_date,'Anticipo demo','Test estere',null,null,jsonb_build_array(jsonb_build_object('conto_id',a,'dare',400,'avere',0),jsonb_build_object('conto_id',b,'dare',0,'avere',400)),'manuale',null,null);
insert into suppliers(company_id,name) values(c,'QA Estero Regression') returning id into s;
insert into company_costs(company_id,name,supplier_id,amount,due_date,is_paid) values(c,'QA-EST-R1000',s,1000,current_date+10,false) returning id into k;
insert into fatture_ricevute(company_id,company_cost_id,cedente_ragione_sociale,cedente_piva,cedente_paese,numero_fattura,data_fattura,imponibile_totale,iva_totale,totale_documento,tipo_documento)
values(c,k,'QA Estero Regression','1234567890','PL','QA-EST-R1000',current_date,1000,0,1000,'TD01'),(c,null,'QA Estero Regression','1234567890','PL','QA-NC-R150',current_date,-150,0,-150,'TD04');

select id into strict f from fatture_ricevute where company_cost_id=k;
select id into strict n from fatture_ricevute where company_id=c and numero_fattura='QA-NC-R150';
insert into company_costs(company_id,name,supplier_id,amount,due_date,is_paid) values(c,'QA-EST-R500',s,500,current_date+10,false) returning id into k2;
insert into fatture_ricevute(company_id,company_cost_id,cedente_ragione_sociale,cedente_piva,cedente_paese,numero_fattura,data_fattura,imponibile_totale,iva_totale,totale_documento,tipo_documento)
values(c,k2,'QA Estero Regression','1234567890','PL','QA-EST-R500',current_date,500,0,500,'TD01');
select id into strict debito from contabilita_conti where company_id=c and codice='13.04';
select id into strict riga from contabilita_righe where conto_id=a and company_id=c and scrittura_id=scr2;
insert into fatture_ricevute(company_id,cedente_ragione_sociale,cedente_piva,cedente_paese,numero_fattura,data_fattura,imponibile_totale,iva_totale,totale_documento,tipo_documento)
values(c,'QA Estero Regression','1234567890','PL','QA-NC-R50',current_date,-50,0,-50,'TD04') returning id into seconda;
set local role authenticated;
perform compensa_costo_con_anticipo(k,(select id from contabilita_righe where conto_id=a and company_id=c and scrittura_id=scr),(select id from contabilita_conti where company_id=c and codice='13.04'),300,gen_random_uuid());
if (dettaglio_pagamento_costo(k)->>'residuo')::numeric is distinct from 700 then raise exception 'anticipo'; end if;
perform set_config('request.jwt.claim.sub','d3000000-0000-4000-a000-000000000011',true);
perform nota_credito_collega(n,jsonb_build_array(jsonb_build_object('fattura_id',f,'importo',150)));
r:=dettaglio_pagamento_costo(k);
if (r->>'residuo')::numeric is distinct from 550 or (r->>'da_verificare')::boolean is distinct from false then raise exception 'rettifica'; end if;
perform nota_credito_collega(seconda,jsonb_build_array(jsonb_build_object('fattura_id',f,'importo',50)));
if (dettaglio_pagamento_costo(k)->>'residuo')::numeric is distinct from 500 then raise exception 'seconda nota'; end if;
perform nota_credito_scollega(seconda);
if (dettaglio_pagamento_costo(k)->>'residuo')::numeric is distinct from 550 then raise exception 'ripristino seconda nota'; end if;
perform nota_credito_scollega(n);
if (dettaglio_pagamento_costo(k)->>'residuo')::numeric is distinct from 700 then raise exception 'ripristino'; end if;
perform compensa_costo_con_anticipo(k,riga,debito,125.50,req);
perform compensa_costo_con_anticipo(k,riga,debito,125.50,req);
perform compensa_costo_con_anticipo(k2,riga,debito,274.50,gen_random_uuid());
if (dettaglio_pagamento_costo(k)->>'residuo')::numeric is distinct from 574.50
or (dettaglio_pagamento_costo(k2)->>'residuo')::numeric is distinct from 225.50 then raise exception 'riparto'; end if;
begin
 perform compensa_costo_con_anticipo(k2,riga,debito,0.01,gen_random_uuid());
 raise exception 'anticipo esaurito riutilizzato';
exception when sqlstate '22023' then null;
end;
end $$;
rollback;
