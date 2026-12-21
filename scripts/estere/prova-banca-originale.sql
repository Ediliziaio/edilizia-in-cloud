-- Solo sul clone temporaneo dopo guida-ubl.mjs
begin;
do $$
declare
 c uuid:='d3000000-0000-4000-a000-000000000001';
 quota integer; f uuid; rata uuid; k uuid; a uuid; t uuid;
begin
 if not exists(select from companies where id=c and name='Demo Azienda 2 · Locale') then raise exception 'demo'; end if;
 perform set_config('request.jwt.claim.sub','d3000000-0000-4000-a000-000000000010',true);
 select id,company_cost_id into strict f,k from fatture_ricevute where company_id=c and numero_fattura='TEST-150';
 if (select count(*) from documenti_fiscali where company_id=c and fattura_ricevuta_id=f and totale_da_pagare=0)<>1 then raise exception 'integrazione';end if;
 insert into bank_accounts(company_id,external_account_id,account_name) values(c,'qa-demo','Demo') returning id into a;
 for quota in select unnest(array[400,600]) loop
 insert into bank_transactions(company_id,account_id,external_transaction_id,amount,booking_date,transaction_type,status,currency)
 values(c,a,'qa-estero'||quota,-quota,current_date,'debit','booked','EUR') returning id into t;
 select id into strict rata from rate_fornitori where company_id=c and fattura_ricevuta_id=f;
 perform riconcilia_movimento_su_documenti(t,jsonb_build_array(jsonb_build_object('tipo','rata_fornitore','id',rata,'importo',quota)),null);
 perform set_config('request.jwt.claim.sub','d3000000-0000-4000-a000-000000000011',true);
 end loop;
 if (dettaglio_pagamento_costo(k)->>'residuo')::numeric is distinct from 0 then raise exception 'residuo';end if;
 if (select sum(matched_amount) from bank_reconciliations where rata_fornitore_id=rata and fattura_ricevuta_id=f and unmatched_at is null) is distinct from 1000 then raise exception 'abbinamento';end if;
end $$;
rollback;
