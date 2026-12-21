begin;
do $$
declare c uuid:='d3000000-0000-4000-a000-000000000001'; a uuid; k uuid; s uuid; n int; t uuid; r jsonb; piano jsonb;
begin
 perform set_config('request.jwt.claim.sub','d3000000-0000-4000-a000-000000000010',true);
 select id into strict a from bank_accounts where company_id=c and external_account_id='qa-demo';
 piano:=estere_conti(c);
 if (piano->>'valido')::boolean is not true then raise exception 'Piano mancante';end if;
 begin
 perform estere_conti(c,jsonb_set(piano->'conti','{utili}',piano->'conti'->'banca'),1);
 raise exception 'Conto incompatibile accettato';
 exception when raise_exception then if sqlerrm not like 'Conti mancanti%' then raise;end if;end;
 insert into suppliers(company_id,name) values(c,'Demo cumulativo') returning id into s;
 foreach n in array array[300,700] loop
 insert into company_costs(company_id,name,supplier_id,amount,due_date,is_paid) values(c,'Prova '||n,s,n,current_date,false) returning id into k;
 insert into fatture_ricevute(company_id,company_cost_id,cedente_ragione_sociale,cedente_piva,cedente_paese,numero_fattura,data_fattura,imponibile_totale,iva_totale,totale_documento,tipo_documento)
 values(c,k,'Demo cumulativo','1234567890','PL','F-'||n,current_date,n,0,n,'TD01');
 end loop;
 foreach n in array array[100,900] loop
 insert into bank_transactions(company_id,account_id,external_transaction_id,amount,booking_date,transaction_type,status,currency,reference,creditor_name)
 values(c,a,'cumulativo-'||n,-n,current_date,'debit','booked','EUR',case when n=100 then 'F-300' else 'F-700; F-300' end,'Demo cumulativo') returning id into t;
 set local role authenticated;
 r:=estere_riparto_banca(t);
 reset role;
 if exists(select from bank_reconciliations where transaction_id=t) then raise exception 'Anteprima ha scritto';end if;
 perform set_config('request.jwt.claim.sub','d3000000-0000-4000-a000-000000000011',true);
 begin
 set local role authenticated;
 perform estere_riparto_banca(t,jsonb_set(r,'{0,quota}','1'));
 raise exception 'Anteprima vecchia accettata';
 exception when raise_exception then if sqlerrm<>'Anteprima superata' then raise;end if;end;
 set local role authenticated;
 if estere_riparto_banca(t,r)<>r then raise exception 'Riparto cambiato';end if;
 reset role;
 if (select sum(matched_amount) from bank_reconciliations where transaction_id=t and unmatched_at is null) is distinct from n::numeric then raise exception 'Somma diversa';end if;
 raise notice 'Quote %',r;
 end loop;
end$$;
rollback;
