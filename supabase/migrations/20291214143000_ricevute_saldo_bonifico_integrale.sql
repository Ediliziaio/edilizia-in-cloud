-- Una riconciliazione integrale può coprire la rata senza una seconda uscita
-- sul costo. Conservare il calcolo esistente per acconti, storni e costi condivisi.
-- Nessuna scrittura su movimenti, fatture o rate.
set local lock_timeout = '3s';
do $migration$
declare
  target regprocedure := 'private.fatture_ricevute_calcola_saldi(uuid,integer,uuid)'::regprocedure;
  definizione text := pg_get_functiondef(target);
  originale text := (select prosrc from pg_proc where oid = target);
begin
  if md5(originale) <> 'ac397fa46b7d089efc870fc3eca55c6e' then
    raise exception 'Calcolo saldi cambiato. Verificare la definizione prima di procedere.';
  end if;
  if strpos(definizione,$prima$  ), calcolati as ($prima$)=0 then
    raise exception 'Blocco di calcolo saldi non trovato';
  end if;
  definizione := replace(definizione,$prima$  ), calcolati as ($prima$,$dopo$  ), riscontro_banca as materialized (
    -- Un solo addebito confermato per l'intera fattura, senza importi da sommare.
    -- Non usare il semplice flag pagata_il come prova del pagamento.
    select b.fattura_ricevuta_id id, b.matched_amount importo
    from fatture f
    join public.bank_reconciliations b on b.fattura_ricevuta_id=f.id
      and b.company_id=p_company_id and b.unmatched_at is null
    join public.bank_transactions t on t.id=b.transaction_id and t.company_id=b.company_id
    join public.rate_fornitori rf on rf.fattura_ricevuta_id=f.id and rf.company_id=b.company_id
      and rf.company_cost_id=f.company_cost_id and rf.stato='pagata'
      and rf.importo=b.matched_amount
    where f.pagabile and not exists (select 1 from public.rate_fornitori other_r where other_r.company_id=b.company_id and other_r.fattura_ricevuta_id=f.id and other_r.id<>rf.id and other_r.stato<>'stornata') and f.pagata_il is not null
      and b.payment_source->>'tipo' in ('ricevuta','prova','rata_fornitore')
      and (b.rata_fornitore_id is null or b.rata_fornitore_id=rf.id)
      and b.matched_amount>0 and t.amount=-b.matched_amount and t.currency='EUR' and t.status='booked'
      and t.reconciliation_status='reconciled' and t.booking_date<=current_date
      and not exists (select 1 from public.bank_reconciliations x where x.company_id=b.company_id
        and x.unmatched_at is null and x.id<>b.id
        and (x.transaction_id=t.id or x.fattura_ricevuta_id=f.id or x.rata_fornitore_id=rf.id))
      and not exists (select 1 from public.prima_nota_entries p where p.company_id=b.company_id
        and (p.cost_id=f.company_cost_id or (p.bank_transaction_id=t.id and (p.cost_id is not null or p.scadenza_id is not null or p.direction<>'uscita'))))
      and private.fornitore_residuo_rata(rf)=0
  ), calcolati as ($dopo$);
  if strpos(definizione,$prima$      else s.versato
    end effettivo
    from saldi s$prima$)=0 then
    raise exception 'Blocco di calcolo saldi non trovato';
  end if;
  definizione := replace(definizione,$prima$      else s.versato
    end effettivo
    from saldi s$prima$,$dopo$      when s.versato=0 and s.totali=1 and s.pagate=1 and s.fatture_costo=1
        and s.costo_pagato is true and s.debito=rb.importo then rb.importo
      else s.versato
    end effettivo
    from saldi s left join riscontro_banca rb on rb.id=s.id$dopo$);
  execute definizione;
end
$migration$;
