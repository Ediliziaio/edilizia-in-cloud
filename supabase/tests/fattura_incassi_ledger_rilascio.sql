-- PostgreSQL locale con un amministratore di Demo Azienda 2 e la migrazione ledger applicata.
-- Il nucleo storico registra i movimenti. La prova rimuove soltanto gli indici
-- di attribuzione inseriti dalle nuove guardie, simulando l'acconto preesistente.
\set ON_ERROR_STOP on
begin;

do $test$
declare
 azienda constant uuid:='d2000000-0000-4000-a000-000000000002';
 attore uuid;
 fattura uuid:=gen_random_uuid();
 incerta uuid:=gen_random_uuid();
 collegata_dopo uuid:=gen_random_uuid();
 legame_non_certificato uuid:=gen_random_uuid();
 ordine_a uuid:=gen_random_uuid();
 ordine_b uuid:=gen_random_uuid();
 storico uuid;
 incasso uuid;
 richiesta uuid:=gen_random_uuid();
 piano numeric;
begin
 if inet_server_addr() is not null and not (inet_server_addr() <<= inet '127.0.0.0/8' or inet_server_addr()=inet '::1') then
  raise exception 'Eseguire questa prova sul database locale';
 end if;
 select p.id into strict attore from public.profiles p join public.user_roles u on u.user_id=p.id
 where p.company_id=azienda and u.role='company_admin' and not coalesce(p.is_blocked,false) limit 1;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',attore,'role','authenticated')::text,true);
 insert into public.orders(id,company_id,description,order_type,valorizzazione,total_amount,vat_rate) values
 (ordine_a,azienda,'QA ledger A','appaltatore_lavoro','a_misura',100,0),
 (ordine_b,azienda,'QA ledger B','appaltatore_lavoro','a_misura',100,0);
 insert into public.documenti_fiscali(id,company_id,tipo,stato,numero,numero_progressivo,totale_documento,totale_da_pagare,importo_pagato,data_emissione,data_scadenza) values
 (fattura,azienda,'fattura','emessa','QA LEDGER STORICO',2864090,100,100,0,current_date-10,current_date+20),
 (incerta,azienda,'fattura','emessa','QA LEDGER INCERTO',2864091,100,100,0,current_date-10,current_date+20),
 (collegata_dopo,azienda,'fattura','emessa','QA LEDGER COLLEGATA DOPO',2864092,100,100,0,current_date-10,current_date+20);
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 insert into public.documenti_fiscali(id,company_id,ordine_id,tipo,stato,numero,numero_progressivo,totale_documento,totale_da_pagare,importo_pagato,data_emissione,data_scadenza)
 values(legame_non_certificato,azienda,ordine_a,'fattura','emessa','QA LEDGER LINK RETRODATATO',2864093,100,100,0,current_date-10,current_date+20);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',attore,'role','authenticated')::text,true);
 storico:=private.registra_incasso_base_interna(azienda,fattura,30,'bonifico',current_date-2,null,null);
 perform private.registra_incasso_base_interna(azienda,fattura,10,'bonifico',current_date-1,null,null);
 perform private.registra_incasso_base_interna(azienda,incerta,30,'bonifico',current_date-1,null,null);
 perform private.registra_incasso_base_interna(azienda,collegata_dopo,30,'bonifico',current_date-1,null,null);
 perform private.registra_incasso_base_interna(azienda,legame_non_certificato,30,'bonifico',current_date-1,null,null);
 delete from private.fattura_incasso_movimenti where doc in (fattura,incerta,collegata_dopo,legame_non_certificato);
 delete from private.fattura_incasso_scadenze where doc in (fattura,incerta,collegata_dopo,legame_non_certificato);
 delete from private.fattura_incasso_copertura where doc in (fattura,incerta,collegata_dopo,legame_non_certificato);
 insert into public.fattura_ordine(company_id,fattura_id,ordine_id)
 values(azienda,incerta,ordine_a),(azienda,incerta,ordine_b);
 insert into public.fattura_ordine(company_id,fattura_id,ordine_id,created_at)
 values(azienda,collegata_dopo,ordine_a,clock_timestamp());
 update public.documenti_fiscali set ordine_id=ordine_a where id=collegata_dopo;

 set local role authenticated;
 insert into public.fattura_ordine(company_id,fattura_id,ordine_id,created_at)
 values(azienda,legame_non_certificato,ordine_a,now()-interval '10 days');
 incasso:=public.registra_incasso_singolo_idempotente(azienda,fattura,richiesta,20,'bonifico',current_date,null,null);
 if incasso is distinct from public.registra_incasso_singolo_idempotente(azienda,fattura,richiesta,20,'bonifico',current_date,null,null) then
  raise exception 'Il retry ha restituito un altro incasso';
 end if;
 perform public.storna_incasso_atomico(azienda,storico);
 perform public.storna_incasso_atomico(azienda,storico);
 begin
  perform public.storna_incasso_atomico(azienda,(select id from public.incassi_fattura(incerta) limit 1));
  raise exception 'Storno ammesso senza una destinazione storica certa';
 exception when check_violation then null;end;
 begin
  perform public.registra_incasso_singolo_idempotente(azienda,collegata_dopo,gen_random_uuid(),20,'bonifico',current_date,null,null);
  raise exception 'L’incasso anteriore è stato attribuito retroattivamente alla nuova commessa';
 exception when check_violation then
  if sqlerrm<>'Commessa storica da verificare: collegamento non dimostrato al momento dell’incasso' then raise;end if;
 end;
 begin
  perform public.registra_incasso_singolo_idempotente(azienda,legame_non_certificato,gen_random_uuid(),20,'bonifico',current_date,null,null);
  raise exception 'Il timestamp retrodatato di una junction è stato accettato come prova';
 exception when check_violation then
  if sqlerrm<>'Commessa storica da verificare: collegamento non dimostrato al momento dell’incasso' then raise;end if;
 end;
 reset role;

 select sum(s.paid_amount) into piano from public.scadenze s
 where s.company_id=azienda and s.notes like '%[DOC:'||fattura::text||']%' and s.status<>'annullata';
 if piano is distinct from 30 or (select importo_pagato from public.documenti_fiscali where id=fattura) is distinct from 30
  or (select count(*) from private.fattura_ledger_eventi where fattura_id=fattura)<>4
  or (select sum(importo_centesimi) from private.fattura_ledger_eventi where fattura_id=fattura)<>3000
  or exists(select from private.fattura_ledger_eventi where fattura_id in (incerta,collegata_dopo,legame_non_certificato))
  or (select importo_pagato from public.documenti_fiscali where id=collegata_dopo) is distinct from 30
  or (select importo_pagato from public.documenti_fiscali where id=legame_non_certificato) is distinct from 30 then
  raise exception 'Ledger, scadenze o saldo incoerenti dopo lo storno storico';
 end if;
 raise notice 'Verificati storico compatibile, retry, storno e rifiuto dello storico ambiguo';
end $test$;

do $verifica$
declare
 c constant uuid:='d2000000-0000-4000-a000-000000000002';
 u constant uuid:='80000000-0000-4000-a000-000000000001';
 o constant uuid:='a2000000-0000-4000-a000-000000000001';
 f uuid:=gen_random_uuid(); r uuid:=gen_random_uuid(); m uuid;
begin
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 insert into public.documenti_fiscali(id,company_id,ordine_id,tipo,stato,numero,numero_progressivo,totale_documento,totale_da_pagare,importo_pagato,data_emissione,data_scadenza)
 values(f,c,o,'fattura','emessa','QA RATA INGRESSO',2863091,100,100,0,current_date-2,current_date+30);
 insert into public.order_installments(id,order_id,position,label,type,amount,documento_fiscale_id,is_paid)
 values(r,o,1,'Deposito QA','deposit',100,f,false);
 set local role authenticated;
 update public.order_installments set is_paid=true,paid_date=current_date where id=r;
 if not found then raise exception 'Rata non aggiornata';end if;
 reset role;
 select id into strict m from public.movimenti_cassa_native where company_id=c and documento_id=f and importo=100 and note like '%[RATA:'||r::text||']%';
 if not exists(select from private.fattura_ledger_eventi e join private.fattura_ledger_quote q on q.evento_id=e.id
   where e.fattura_id=f and e.sorgente='movimento:'||m::text and e.importo_centesimi=10000 and q.rata_id=r) then
  raise exception 'Incasso da rata non registrato nel ledger';
 end if;
 set local role authenticated;
 update public.order_installments set is_paid=false,paid_date=null where id=r;
 if not found then raise exception 'Rata non riaperta';end if;
 reset role;
 if exists(select from public.movimenti_cassa_native where id=m)
    or (select sum(importo_centesimi) from private.fattura_ledger_eventi where fattura_id=f)<>0
    or (select importo_pagato from public.documenti_fiscali where id=f) is distinct from 0 then
   raise exception 'Storno da rata non quadrato';
 end if;
 raise notice 'PASS ingresso storico order_installments: registrazione e riapertura veri, saldo e ledger quadrati';
end $verifica$;
rollback;
