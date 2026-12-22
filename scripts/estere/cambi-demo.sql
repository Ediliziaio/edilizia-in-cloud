do $$
declare c uuid; f public.fatture_ricevute; a uuid; t uuid; n int;
begin
 select id into strict c from companies where id='d3000000-0000-4000-a000-000000000001' and name='Demo Azienda 2 · Locale';
 perform set_config('request.jwt.claim.sub','d3000000-0000-4000-a000-000000000010',true);
 select * into strict f from fatture_ricevute where company_id=c and numero_fattura='TEST-150';
 select id into strict a from bank_accounts where company_id=c and external_account_id='qa-demo';
 update bank_transactions set reference=f.numero_fattura,creditor_name=f.cedente_ragione_sociale where account_id=a and external_transaction_id like 'demo-'||f.id::text||'-%';
 update companies set contabilita_generale_attiva=true where id=c;
 perform public.contabilita_piano_standard(c);
 insert into contabilita_conti(company_id,codice,descrizione,natura,movimentabile,attivo)
 values(c,'FX.01','Banca demo','attivo',true,true),(c,'FX.02','Commissioni demo','costo',true,true),
 (c,'FX.03','Perdite su cambi demo','costo',true,true),(c,'FX.04','Utili su cambi demo','ricavo',true,true);
 foreach n in array array[515,495] loop
 insert into bank_transactions(company_id,account_id,external_transaction_id,amount,booking_date,transaction_type,status,currency,reference)
 values(c,a,'fx-prova-'||n,-n,current_date,'debit','booked','EUR','FX-'||f.numero_fattura) returning id into t;
 insert into estere_fx_demo(tx,valuta,debito,quota,storico,spese) values(t,'CHF',900,450,1000,5);
 end loop;
end$$;
