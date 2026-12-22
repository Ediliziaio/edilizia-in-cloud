begin;
do $$
declare e public.estere_eventi_demo; f uuid; s text; c uuid:='d3000000-0000-4000-a000-000000000001'; a uuid; t uuid;
begin
 perform set_config('request.jwt.claim.sub','d3000000-0000-4000-a000-000000000011',true);
 select * into strict e from estere_eventi_demo where esito='RC';
 select fattura_ricevuta_id into strict f from documenti_fiscali where id=e.documento and company_id=c;
 s:=estere_provider_demo(f,e.documento,e.protocollo,e.payload);
 if s is distinct from 'RC' or (select count(*) from estere_eventi_demo)<>1 then raise exception 'Replay'; end if;
 s:=estere_provider_demo(f,e.documento,gen_random_uuid(),replace(e.payload,'TD17','TD18'));
 if s is distinct from 'NS' then raise exception 'Tipo discordante';end if;
 s:=estere_provider_demo(f,e.documento,gen_random_uuid(),'<Rientro>');
 if s is distinct from 'NS' then raise exception 'XML malformato';end if;
 if (select count(*) from estere_ritorni_demo)<>1 then raise exception 'Doppione';end if;
 if (select count(distinct scrittura) from estere_fx_demo)<>2 or exists(select r.scrittura_id from contabilita_righe r join estere_fx_demo z on z.scrittura=r.scrittura_id group by 1 having sum(r.dare)<>sum(r.avere)) then raise exception 'Quadratura';end if;
 select id into strict a from bank_accounts where company_id=c and external_account_id='qa-demo';
 insert into bank_transactions(company_id,account_id,external_transaction_id,amount,booking_date,transaction_type,status,currency,reference,creditor_name)
 select c,a,'extra-demo',-1,current_date,'debit','booked','EUR',numero_fattura,cedente_ragione_sociale from fatture_ricevute where id=f returning id into t;
 begin
 perform estere_chiusura_demo(f,'abbina');
 raise exception 'Importo non bloccato';
 exception when raise_exception then if sqlerrm<>'Importi da verificare' then raise;end if;end;
 if exists(select from bank_reconciliations where transaction_id=t) then raise exception 'Duplicato';end if;
end $$;
rollback;
