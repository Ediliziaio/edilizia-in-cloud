-- Riconcilia il debito esigibile, le rate e le prove prima di riaprire un pagamento.
-- Nessuna riscrittura dello storico. Il comando esistente mantiene autorizzazione, versione e audit.
set local lock_timeout='3s';
set local statement_timeout='60s';
CREATE OR REPLACE FUNCTION public.spesa_pagamento_totale(p_costo uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare azienda uuid; valore numeric;
begin
 select company_id into azienda from public.company_costs where id=p_costo;
 perform public.spesa_pagamento_autorizza(azienda);
 select round(coalesce((select sum(case when f.tipo_documento in ('TD04','TD08','passive_credit_note') then -abs(f.totale_documento) else f.totale_documento end)
 from public.fatture_ricevute f where f.company_cost_id=c.id and f.company_id=c.company_id
 and coalesce(f.stato,'') not in ('annullata','scartata','rifiutata')),
 c.amount*(1+coalesce(c.vat_rate,0)/100))-public.costo_stornato_da_note(c.id),2) into valore from public.company_costs c where c.id=p_costo;
 -- Solo documento unico, senza rettifiche, con piano rate che conferma il netto.
 select coalesce((
   select f.netto_a_pagare from public.fatture_ricevute f
   where f.company_cost_id=p_costo and f.company_id=azienda
     and coalesce(f.stato,'') not in ('annullata','scartata','rifiutata')
     and f.totale_documento=valore and f.netto_a_pagare>0 and f.netto_a_pagare<valore
     and not exists(select from public.fatture_ricevute d where d.company_cost_id=p_costo and d.company_id=azienda and d.id<>f.id)
     and f.netto_a_pagare=(select sum(r.importo) from public.rate_fornitori r
       where r.company_cost_id=p_costo and r.company_id=azienda and r.stato<>'stornata'
       having bool_and(r.fattura_ricevuta_id is not distinct from f.id and r.importo>0))
 ),valore) into valore;
 return valore;
end $function$
;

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
  precedenti jsonb;
  riparto_verificato boolean := false;
  saldo_unico boolean := false;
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
    if rate_n=1 then
      select q.importo into banca from private.quote_rate_autonome(c.company_id,c.id) q;
      if banca>0 then
        if prima+banca>totale or exists (
          select from public.scadenze d where d.company_id=c.company_id and d.cost_id=c.id
        ) or public.anticipi_compensati_costo(c.company_id,c.id,current_date)<>0 then
          raise exception 'Verifica le quote bancarie e i pagamenti della fattura prima di procedere.';
        end if;
        prima:=prima+banca;
        dopo:=dopo+banca;
      end if;
    end if;
    if rate_n>1 and dopo<rate_chiuse and p.amount>0
         and p.bank_transaction_id is null and p.scadenza_id is null
         and exists (select from public.fatture_ricevute where company_cost_id=c.id and company_id=c.company_id)
         and not exists (select from public.prima_nota_entries x where x.company_id=c.company_id and x.cost_id=c.id
           and (x.direction is distinct from 'uscita' or x.amount<=0 or x.reversal_of is not null or x.bank_transaction_id is not null))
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
          -- Un singolo pagamento integrale può chiudere l'intero piano.
          saldo_unico:=c.is_paid and p.amount=totale and dopo=0 and rate_chiuse=totale
            and not exists(select from public.bank_reconciliations b where b.company_id=c.company_id
              and b.unmatched_at is null and (b.fattura_ricevuta_id=documento or b.rata_fornitore_id in (
                select r.id from public.rate_fornitori r where r.company_id=c.company_id and r.company_cost_id=c.id)))
            and not exists(select from public.rate_fornitori r where r.company_id=c.company_id
              and r.company_cost_id=c.id and r.stato<>'stornata' and (r.stato<>'pagata'
              or r.importo<=0 or r.pagata_il is distinct from p.entry_date or r.fattura_ricevuta_id is distinct from documento));
          -- Una sola rata senza quota bancaria deve coincidere per data e importo.
          with quote as (
            select b.rata_fornitore_id id, sum(b.matched_amount) versato,
              bool_and(coalesce((b.payment_source->>'tipo') in ('quota_fornitore','rata_fornitore')
                and b.matched_amount>0 and b.prima_nota_id is null
                and b.fattura_ricevuta_id=documento and t.transaction_type='debit',false)) valida
            from public.bank_reconciliations b
            left join public.bank_transactions t on t.id=b.transaction_id and t.company_id=c.company_id
            where b.company_id=c.company_id and b.unmatched_at is null and
              (b.fattura_ricevuta_id=documento or b.rata_fornitore_id in (
                select r.id from public.rate_fornitori r where r.company_id=c.company_id and r.company_cost_id=c.id))
            group by b.rata_fornitore_id
          )
          select coalesce(sum(q.versato),0),
            (min(r.id::text) filter(where q.id is null and r.stato='pagata'
              and r.importo=p.amount and r.pagata_il=p.entry_date))::uuid,
            jsonb_object_agg(r.id,jsonb_build_array(r.stato,r.pagata_il,k.scoperto))
          into banca,rata_aprire,precedenti
          from public.rate_fornitori r left join quote q on q.id=r.id
          join private.rate_costo_copertura(c.id) k on k.rata_id=r.id
          where r.company_id=c.company_id and r.company_cost_id=c.id and r.fattura_ricevuta_id=documento
            and r.importo>0 and r.stato<>'stornata'
          having count(*)=rate_n and sum(r.importo)=totale
            and count(q.id)=(select count(*) from quote)
            and bool_and(q.id is null or (q.valida and q.versato=r.importo and r.stato='pagata'))
            and bool_and(k.scoperto=case when r.stato='pagata' then 0 else r.importo end)
            and count(*) filter(where q.id is null and r.stato='pagata'
              and r.importo=p.amount and r.pagata_il=p.entry_date)=1;
          riparto_verificato := coalesce(rata_aprire is not null and banca+prima=rate_chiuse
            and (not c.is_paid or rate_chiuse=totale),false);
        end if;
    end if;
    if riparto_verificato then
      prima := prima+banca;
      dopo := dopo+banca;
    elsif c.is_paid and prima < totale - 0.01 then
        raise exception 'Il costo risulta pagato anche con importi storici: verifica il documento prima di eliminarne i pagamenti.' using errcode = 'P0001';
    end if;
    if not saldo_unico and not riparto_verificato and rate_n > 1 and dopo < rate_chiuse - 0.01 then
      raise exception 'Il pagamento copre più rate: riapri la rata corretta dal documento prima di eliminare la registrazione.' using errcode = 'P0001';
    end if;
  end if;

  esito := jsonb_build_object('eliminata', true, 'eliminati_ids', array[p.id], 'cost_id', c.id,
    'residuo', case when totale is not null then greatest(0, totale - dopo) end);
  if riparto_verificato then
    esito := esito || jsonb_build_object('fattura_id',documento,'rata_riaperta',rata_aprire,'pagato_banca',banca);
  end if;
  if saldo_unico or (rate_n=1 and banca>0) then
    esito:=esito||jsonb_build_object('pagato_banca',coalesce(banca,0),'rate_intero_saldo',saldo_unico);
  end if;
  insert into public.prima_nota_cancellazioni(entry_id, company_id, payment_request_id, snapshot, esito, deleted_by)
    values (p.id, p.company_id, p.payment_request_id, to_jsonb(p), esito, auth.uid());
  delete from public.prima_nota_entries where id = p.id and company_id = c.company_id and cost_id = c.id;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'Il pagamento è cambiato. Ricarica la fattura.' using errcode = 'PT409'; end if;

  if riparto_verificato then
    -- Il trigger sul costo usa la copertura per rata e mantiene le date bancarie.
    -- Non richiamare il ricalcolo basato sulla sola cassa per questo caso.
    if c.is_paid then
      update public.company_costs set is_paid=false, paid_date=null where id=c.id and company_id=c.company_id;
    else
      update public.rate_fornitori set stato='da_pagare',pagata_il=null
        where id=rata_aprire and company_id=c.company_id and stato='pagata';
    end if;
    if not exists (select 1 from public.rate_fornitori r join private.rate_costo_copertura(c.id) k on k.rata_id=r.id
          where r.id=rata_aprire and r.company_id=c.company_id and r.stato='da_pagare'
          and r.pagata_il is null and k.scoperto=p.amount)
       or (select count(*) from public.rate_fornitori r join private.rate_costo_copertura(c.id) k on k.rata_id=r.id
           where r.company_id=c.company_id and r.company_cost_id=c.id and r.id<>rata_aprire
             and precedenti->(r.id::text)=jsonb_build_array(r.stato,r.pagata_il,k.scoperto))<>rate_n-1
       or not exists (select 1 from public.company_costs where id=c.id and company_id=c.company_id and not is_paid)
       or not exists (select 1 from public.fatture_ricevute where id=documento and company_id=c.company_id and pagata_il is null)
    then raise exception 'Riapertura della rata non verificata. Il ricalcolo potrebbe modificare altre rate. Controlla date e quote nel piano pagamenti. Nessuna modifica eseguita.' using errcode='P0001'; end if;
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
  if saldo_unico or (rate_n=1 and banca>0) then
    if (select count(*) from public.rate_fornitori r join private.rate_costo_copertura(c.id) k on k.rata_id=r.id
          where r.company_cost_id=c.id and r.company_id=c.company_id and r.stato='da_pagare'
          and r.pagata_il is null and k.coperto=dopo)<>rate_n
       or exists(select from public.fatture_ricevute f where f.company_id=c.company_id and f.company_cost_id=c.id and f.pagata_il is not null)
       or exists(select from public.company_costs where id=c.id and is_paid) then
      raise exception 'Saldo non verificato dopo la riapertura. Nessun pagamento modificato.';
    end if;
  end if;
  return esito;
end $function$;
revoke all on function private.pagamento_costo_rimuovi(uuid, timestamptz) from public, anon, authenticated;

-- Condivide la stessa verifica anche da Prima nota, dopo i controlli amministrativi
-- e solo per un pagamento singolo. Le coppie di storno seguono il percorso originale.
do $patch$
declare
  ddl text := pg_get_functiondef('public.prima_nota_elimina_registrazione(uuid,timestamptz)'::regprocedure);
  punto text := '  if prima is distinct from dopo then
    if c.annullato_il is not null then';
begin
  if position('private.pagamento_costo_annulla_dedicato(' in ddl)>0 then return; end if;
  if array_length(string_to_array(ddl,punto),1)<>2 then raise exception 'Controllare la versione di Prima nota'; end if;
  execute replace(ddl,punto,$corpo$  if cardinality(ids)=1 and p.direction='uscita' and p.cost_id is not null
     and public.pagamento_costo_annullabile(p) is null and public.pagamento_saldo_rapido_aperto(p.id) is null
     and (public.has_permission_for_company(auth.uid(),'can_manage_payments',p.company_id) or public.user_can_write_accountant_company(p.company_id)) then
    esito:=private.pagamento_costo_annulla_dedicato(p.id,p_versione);
    if esito is not null then return esito; end if;
  end if;
$corpo$||punto);
end $patch$;

-- Ricalcolo e nuova registrazione devono tenere conto delle stesse quote
-- autonome. Una prova del movimento non costituisce un secondo pagamento.
create or replace function private.quote_rate_autonome(p_azienda uuid,p_costo uuid)
returns table(importo numeric,ultima_data date)
language sql stable security invoker set search_path='' as $sql$
  select coalesce(sum(b.matched_amount),0),max(t.booking_date)
  from public.rate_fornitori r
  join public.bank_reconciliations b on b.company_id=r.company_id and b.rata_fornitore_id=r.id
  join public.bank_transactions t on t.id=b.transaction_id and t.company_id=b.company_id
  where r.company_id=p_azienda and r.company_cost_id=p_costo and r.stato<>'stornata'
    and b.unmatched_at is null and b.prima_nota_id is null and t.transaction_type='debit'
    and b.matched_amount>0 and b.fattura_ricevuta_id=r.fattura_ricevuta_id
    and b.payment_source->>'tipo' in ('quota_fornitore','rata_fornitore')
    and not exists(select from public.prima_nota_entries m where m.company_id=p_azienda
      and m.cost_id=p_costo and m.bank_transaction_id=b.transaction_id)
$sql$;
revoke all on function private.quote_rate_autonome(uuid,uuid) from public,anon;
grant execute on function private.quote_rate_autonome(uuid,uuid) to authenticated,service_role;

do $patch$
declare
  ddl text;
  modifica record;
begin
  for modifica in select * from (values
    ('public.registra_pagamento_costo(uuid,uuid,numeric,date,text,text,uuid,uuid)'::regprocedure,
     'pagato:=pagato+v_compensato;',
     'pagato:=pagato+(select q.importo from private.quote_rate_autonome(c.company_id,c.id) q);'),
    ('public.spesa_pagamento_sincronizza(uuid)'::regprocedure,
     'pagato:=pagato+public.anticipi_compensati_costo(c.company_id,c.id,current_date);',
     'select pagato+q.importo,greatest(ultima,q.ultima_data) into pagato,ultima
        from private.quote_rate_autonome(c.company_id,c.id) q;')
  ) v(funzione,punto,aggiunta) loop
    ddl:=pg_get_functiondef(modifica.funzione);
    if position('private.quote_rate_autonome(' in ddl)>0 then continue; end if;
    if array_length(string_to_array(ddl,modifica.punto),1)<>2 then
      raise exception 'Verificare la funzione %',modifica.funzione;
    end if;
    execute replace(ddl,modifica.punto,modifica.punto||chr(10)||modifica.aggiunta);
  end loop;
end $patch$;
