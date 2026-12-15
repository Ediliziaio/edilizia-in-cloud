-- Riapre soltanto la rata di prima nota quando le altre hanno quote bancarie autonome.
-- Nessuna riscrittura dello storico. Il comando esistente mantiene autorizzazione, versione e audit.
set local lock_timeout='3s';
set local statement_timeout='60s';
create or replace function private.pagamento_costo_rimuovi(p_movimento uuid, p_versione timestamptz)
returns jsonb language plpgsql security invoker set search_path = '' as $function$
declare
  p public.prima_nota_entries;
  c public.company_costs;
  prima numeric; dopo numeric; totale numeric;
  rate_n integer; rate_chiuse numeric; n integer;
  esito jsonb;
  documento uuid;
  rata_aprire uuid;
  banca numeric := 0;
  rate_coperte integer;
  miste boolean := false;
begin
  select * into p from public.prima_nota_entries where id = p_movimento;
  if not found or p.cost_id is null or p.direction is distinct from 'uscita' then
    raise exception 'Pagamento del costo non disponibile.' using errcode = 'P0002';
  end if;
  perform public.spesa_pagamento_autorizza(p.company_id);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p.company_id::text, 2810));
  select * into c from public.company_costs where id = p.cost_id and company_id = p.company_id for update;
  if not found then raise exception 'Costo collegato non disponibile.' using errcode = '42501'; end if;
  perform 1 from public.prima_nota_entries where cost_id = c.id and company_id = c.company_id order by id for update;
  select * into p from public.prima_nota_entries where id = p_movimento and company_id = c.company_id and cost_id = c.id for update;
  if not found or p_versione is null or p.updated_at is distinct from p_versione then
    raise exception 'Il pagamento è cambiato. Ricarica la fattura prima di toglierlo.' using errcode = 'PT409';
  end if;
  if p.direction is distinct from 'uscita' or public.pagamento_costo_annullabile(p) is not null then
    raise exception 'Il pagamento non può essere tolto da qui. Verifica il movimento di origine.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.sal_sub_pagamenti s where s.prima_nota_id = p.id)
    or exists (select 1 from public.bank_reconciliations b where b.prima_nota_id = p.id and b.unmatched_at is null)
    or exists (select 1 from public.unita_movimenti u where u.prima_nota_id = p.id or u.storno_prima_nota_id = p.id) then
    raise exception 'Il pagamento ha un collegamento a banca, SAL o unità: gestisci prima il collegamento di origine.' using errcode = 'P0001';
  end if;

  select coalesce(sum(case when x.direction = 'uscita' then x.amount else -x.amount end), 0),
         coalesce(sum(case when x.direction = 'uscita' then x.amount else -x.amount end) filter (where x.id <> p.id), 0)
    into prima, dopo
    from public.prima_nota_entries x
   where x.company_id = c.company_id and (x.cost_id = c.id or exists (
     select 1 from public.scadenze s where s.id = x.scadenza_id and s.cost_id = c.id and s.company_id = c.company_id
   ));
  if prima is distinct from dopo then
    if c.annullato_il is not null then
      raise exception 'Il costo è annullato: verifica il pagamento prima di modificarlo.' using errcode = 'P0001';
    end if;
    totale := public.spesa_pagamento_totale(c.id);
    if totale is null or totale <= 0 or dopo < 0 or dopo > totale + 0.01 then
      raise exception 'L’eliminazione lascerebbe importi incoerenti sul costo: verifica le registrazioni collegate.' using errcode = 'P0001';
    end if;
    perform 1 from public.rate_fornitori where company_cost_id = c.id and company_id = c.company_id order by id for update;
    select count(*), coalesce(sum(importo) filter (where stato = 'pagata'), 0)
      into rate_n, rate_chiuse from public.rate_fornitori
     where company_cost_id = c.id and company_id = c.company_id and stato <> 'stornata';
    if c.is_paid and prima < totale - 0.01 then
      -- La prima nota non comprende le quote autonome riconciliate direttamente
      -- sulle rate. Non desumere il versato da is_paid o dalle date da sole.
      if rate_n > 1 and rate_chiuse = totale and p.amount > 0 and prima = p.amount and dopo = 0
         and p.bank_transaction_id is null and p.scadenza_id is null
         and not exists (select 1 from public.prima_nota_entries x where x.company_id=c.company_id and x.cost_id=c.id and x.id<>p.id)
         and not exists (select 1 from public.scadenze d where d.company_id=c.company_id and d.cost_id=c.id)
         and not exists (select 1 from private.saldi_rapidi_fatture_ricevute s where s.company_id=c.company_id and s.costo_id=c.id and s.annullato_at is null)
         and public.anticipi_compensati_costo(c.company_id,c.id,current_date)=0 then
        perform 1 from public.fatture_ricevute f where f.company_id=c.company_id and f.company_cost_id=c.id order by f.id for update;
        select min(f.id::text)::uuid into documento from public.fatture_ricevute f
        where f.company_id=c.company_id and f.company_cost_id=c.id having count(*)=1;
        if documento is not null then
          perform 1 from public.bank_reconciliations b
          where b.company_id=c.company_id and b.unmatched_at is null and
            (b.fattura_ricevuta_id=documento or b.rata_fornitore_id in (
              select r.id from public.rate_fornitori r where r.company_id=c.company_id and r.company_cost_id=c.id))
          order by b.id for update;
          -- Una sola rata senza quota, identica per data e importo alla registrazione.
          -- Tutte le altre devono essere coperte integralmente da prove indipendenti.
          with quote as (
            select b.rata_fornitore_id id, sum(b.matched_amount) versato,
              bool_and(coalesce(b.payment_source->>'tipo'='quota_fornitore'
                and b.matched_amount>0 and b.prima_nota_id is null
                and b.fattura_ricevuta_id=documento and t.transaction_type='debit',false)) valida
            from public.bank_reconciliations b
            left join public.bank_transactions t on t.id=b.transaction_id and t.company_id=c.company_id
            where b.company_id=c.company_id and b.unmatched_at is null and
              (b.fattura_ricevuta_id=documento or b.rata_fornitore_id in (
                select r.id from public.rate_fornitori r where r.company_id=c.company_id and r.company_cost_id=c.id))
            group by b.rata_fornitore_id
          )
          select count(*) filter(where q.valida and q.versato=r.importo), sum(q.versato),
            (min(r.id::text) filter(where q.id is null and r.importo=p.amount and r.pagata_il=p.entry_date))::uuid
          into rate_coperte,banca,rata_aprire
          from public.rate_fornitori r left join quote q on q.id=r.id
          join private.rate_costo_copertura(c.id) k on k.rata_id=r.id and k.scoperto=0
          where r.company_id=c.company_id and r.company_cost_id=c.id and r.fattura_ricevuta_id=documento
            and r.importo>0 and r.stato='pagata'
          having count(*)=rate_n and (select count(*) from quote)=rate_n-1;
          miste := coalesce(rata_aprire is not null and rate_coperte=rate_n-1 and banca+p.amount=totale,false);
        end if;
      end if;
      if not miste then
        raise exception 'Il costo risulta pagato anche con importi storici: verifica il documento prima di eliminarne i pagamenti.' using errcode = 'P0001';
      end if;
      prima := prima+banca;
      dopo := dopo+banca;
    end if;
    if not miste and rate_n > 1 and dopo < rate_chiuse - 0.01 then
      raise exception 'Il pagamento copre più rate: riapri la rata corretta dal documento prima di eliminare la registrazione.' using errcode = 'P0001';
    end if;
  end if;

  esito := jsonb_build_object('eliminata', true, 'eliminati_ids', array[p.id], 'cost_id', c.id,
    'residuo', case when totale is not null then greatest(0, totale - dopo) end);
  if miste then
    esito := esito || jsonb_build_object('fattura_id',documento,'rata_riaperta',rata_aprire,'pagato_banca',banca);
  end if;
  insert into public.prima_nota_cancellazioni(entry_id, company_id, payment_request_id, snapshot, esito, deleted_by)
    values (p.id, p.company_id, p.payment_request_id, to_jsonb(p), esito, auth.uid());
  delete from public.prima_nota_entries where id = p.id and company_id = c.company_id and cost_id = c.id;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'Il pagamento è cambiato. Ricarica la fattura.' using errcode = 'PT409'; end if;

  if miste then
    -- Il trigger sul costo usa la copertura per rata e mantiene le date bancarie.
    -- Non richiamare il ricalcolo basato sulla sola cassa per questo caso.
    update public.company_costs set is_paid=false, paid_date=null where id=c.id and company_id=c.company_id;
    if not exists (select 1 from public.rate_fornitori r join private.rate_costo_copertura(c.id) k on k.rata_id=r.id
          where r.id=rata_aprire and r.company_id=c.company_id and r.stato='da_pagare'
          and r.pagata_il is null and k.scoperto=p.amount)
       or (select count(*) from public.rate_fornitori r join private.rate_costo_copertura(c.id) k on k.rata_id=r.id
           where r.company_id=c.company_id and r.company_cost_id=c.id and r.stato='pagata' and k.scoperto=0)<>rate_n-1
       or not exists (select 1 from public.company_costs where id=c.id and company_id=c.company_id and not is_paid)
       or not exists (select 1 from public.fatture_ricevute where id=documento and company_id=c.company_id and pagata_il is null)
    then raise exception 'Riapertura della rata non verificata. Nessun pagamento modificato.' using errcode='P0001'; end if;
  elsif prima is distinct from dopo then
    if dopo = 0 and c.is_paid then
      update public.company_costs set is_paid = false, paid_date = null where id = c.id and company_id = c.company_id;
    end if;
    perform public.spesa_pagamento_sincronizza(c.id);
    if (select count(*) from public.rate_fornitori where company_cost_id = c.id and company_id = c.company_id and stato <> 'stornata') = 1 then
      update public.rate_fornitori set stato = 'da_pagare', pagata_il = null
       where company_cost_id = c.id and company_id = c.company_id and stato = 'pagata' and importo > dopo + 0.01;
    end if;
  end if;
  return esito;
end $function$;
revoke all on function private.pagamento_costo_rimuovi(uuid, timestamptz) from public, anon, authenticated;
