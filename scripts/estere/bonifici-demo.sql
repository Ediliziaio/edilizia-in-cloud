do $$
declare c uuid; f uuid; a uuid;
begin
 select id into strict c from companies where id='d3000000-0000-4000-a000-000000000001' and name='Demo Azienda 2 · Locale';
 select id into strict f from fatture_ricevute where company_id=c and numero_fattura='TEST-150';
 insert into bank_accounts(company_id,external_account_id,account_name) values(c,'qa-demo','Demo') returning id into a;
 insert into bank_transactions(company_id,account_id,external_transaction_id,amount,booking_date,transaction_type,status,currency)
 select c,a,'demo-'||f::text||'-'||v,-v,current_date,'debit','booked','EUR' from unnest(array[400,600]) v;
end $$;
