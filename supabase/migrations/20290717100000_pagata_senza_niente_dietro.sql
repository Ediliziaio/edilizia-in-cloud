-- «Risulta pagata, ma non c'è nessun movimento»: ora si toglie (30/11/2026, un'impresa cliente).
--
-- Il caso, visto il 30/11 su 507 fatture di un'azienda (660.757 €): su
-- `fatture_ricevute.pagata_il` c'è una data, ma dietro non c'è NIENTE — nessuna scrittura
-- di prima nota sul costo, nessuna quota di banca, nessuna rata pagata, nessuna traccia in
-- `private.saldi_rapidi_fatture_ricevute`, e il costo è `is_paid = false`. Sono scritture in
-- blocco (19/11, cinque UPDATE in venti secondi, nessun utente), parenti di quelle del 4/11
-- già sistemate da 20290616100000.
--
-- Perché l'azienda non ne usciva, per l'ennesima volta:
--   * `private.fatture_ricevute_calcola_saldi` prende `pagata_il` come prova («segnato») e
--     scrive Pagato = Dovuto, Residuo 0,00, «Saldata»;
--   * il pannello «Pagamenti e residuo» non ha niente da togliere: la colonna «Togli il
--     pagamento» sta sulla riga del movimento, e di movimenti non ce n'è nessuno;
--   * la pastiglia verde «Pagata <data>» in elenco chiama
--     `annulla_saldo_fattura_ricevuta`, che cercava la traccia del saldo rapido, non la
--     trovava e rispondeva «Saldo rapido non identificabile. Correggi il pagamento dai
--     movimenti di origine.» — movimenti che non esistono. La scorciatoia c'era solo per le
--     fatture SENZA costo; queste il costo ce l'hanno;
--   * l'avviso «Riapri» (`pagamenti_segnati_da_sistemare`) guarda solo le RATE `pagata` col
--     residuo scoperto: qui le rate sono `da_pagare`, quindi l'elenco era vuoto.
--   Tre strade, tre muri. Da qui «non riesco a togliere il pagamento».
--
-- Cosa cambia:
--   1. `private.ricevuta_pagamento_tracciato(fattura)` — c'è qualcosa dietro, sì o no;
--   2. `annulla_saldo_fattura_ricevuta`: se non c'è niente dietro, toglie la data (e riapre
--      il costo segnato pagato senza scrittura, lasciando fare al trigger). La pastiglia
--      verde torna a funzionare, una fattura per volta;
--   3. `pagamenti_segnati_da_sistemare` le elenca (riga senza rata) e
--      `riapri_pagamenti_segnati` le pulisce in blocco: l'avviso in Fatture ricevute le vede.
--
-- Niente di questo tocca un pagamento vero: basta una scrittura, una quota di banca, una
-- rata pagata o un anticipo perché la fattura resti dov'è e l'errore di prima ricompaia.

-- ---------------------------------------------------------------------------------------
-- 1. C'è un pagamento tracciato dietro questa fattura?
-- Prima i controlli che costano meno (indici su cost_id), per ultimo il conto delle quote.
-- ---------------------------------------------------------------------------------------
create or replace function private.ricevuta_pagamento_tracciato(p_fattura public.fatture_ricevute)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (
      select 1 from private.saldi_rapidi_fatture_ricevute s
       where s.fattura_id = p_fattura.id and s.annullato_at is null)
    or (p_fattura.company_cost_id is not null and (
         exists (select 1 from public.prima_nota_entries p
                  where p.company_id = p_fattura.company_id and p.cost_id = p_fattura.company_cost_id)
      or exists (select 1 from public.rate_fornitori r
                  where r.company_id = p_fattura.company_id and r.company_cost_id = p_fattura.company_cost_id
                    and r.stato = 'pagata')
      or exists (select 1 from public.scadenze s
                  where s.company_id = p_fattura.company_id and s.cost_id = p_fattura.company_cost_id
                    and s.direction = 'uscita' and s.status <> 'annullata'
                    and (coalesce(s.paid_amount, 0) > 0 or s.status = 'pagata'))
      or exists (select 1 from public.prima_nota_entries p
                   join public.scadenze s on s.id = p.scadenza_id
                  where p.company_id = p_fattura.company_id and p.cost_id is null
                    and s.cost_id = p_fattura.company_cost_id)
      or exists (select 1 from private.anticipi_compensazioni_al(p_fattura.company_id, current_date) a
                  where a.costo_id = p_fattura.company_cost_id)))
    or coalesce(private.fornitore_quote_banca(p_fattura.company_id, p_fattura.id, null), 0) > 0;
$function$;

revoke all on function private.ricevuta_pagamento_tracciato(public.fatture_ricevute) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------
-- 2. La pastiglia verde torna a funzionare quando dietro non c'è niente.
-- Identica alla versione di 20290430150100, tranne il ramo «saldo non identificabile».
-- ---------------------------------------------------------------------------------------
create or replace function public.annulla_saldo_fattura_ricevuta(p_id uuid, p_richiesta uuid default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  f public.fatture_ricevute := private.blocca_saldo_rapido_ricevuta(p_id);
  prova private.saldi_rapidi_fatture_ricevute;
  movimento public.prima_nota_entries;
  confermate integer;
  segnale text := current_setting('rate_fornitori.da_rata', true);
begin
  select * into prova from private.saldi_rapidi_fatture_ricevute s
  where s.company_id = f.company_id and s.fattura_id = f.id
    and ((p_richiesta is not null and s.id = p_richiesta) or (p_richiesta is null and s.annullato_at is null));
  if not found then
    -- Nessuna traccia di saldo rapido. Se dietro non c'è NIENTE (nessuna scrittura, nessuna
    -- quota di banca, nessuna rata pagata, nessun anticipo), quella data è una bandierina
    -- accesa da sola: si toglie, e con lei il costo segnato pagato senza scrittura. Un
    -- pagamento vero, anche parziale, tiene la fattura dov'è.
    if p_richiesta is null and f.pagata_il is not null
       and not private.ricevuta_pagamento_tracciato(f) then
      if f.company_cost_id is not null then
        perform public.spesa_pagamento_autorizza(f.company_id);
        -- `costo_allinea_rate_fornitori` riapre rate e fattura: la strada già collaudata.
        update public.company_costs
           set is_paid = false, paid_date = null
         where id = f.company_cost_id and company_id = f.company_id and coalesce(is_paid, false);
      end if;
      update public.fatture_ricevute
         set pagata_il = null, pagamento_segnato_at = null, pagamento_segnato_da = null
       where id = f.id and company_id = f.company_id;
      return true;
    end if;
    raise exception 'Saldo rapido non identificabile. Correggi il pagamento dai movimenti di origine.' using errcode = 'PT409';
  end if;
  if prova.annullato_at is not null then return false; end if;
  if f.pagamento_segnato_at is distinct from prova.segnato_at or f.pagata_il is distinct from prova.data_saldo
    or f.company_cost_id is distinct from prova.costo_id then
    raise exception 'Il saldo della fattura è già cambiato. Ricarica prima di annullare.' using errcode = 'PT409';
  end if;

  if prova.movimento_id is not null then
    perform public.spesa_pagamento_autorizza(f.company_id);
    select * into movimento from public.prima_nota_entries p
    where p.id = prova.movimento_id and p.company_id = f.company_id and p.cost_id = prova.costo_id
      and p.payment_request_id = prova.id and p.direction = 'uscita' and p.auto_source = 'company_cost_payment'
    for update;
    if not found or movimento.amount is distinct from prova.importo_movimento or movimento.bank_transaction_id is not null or movimento.sal_sub_id is not null
      or movimento.scadenza_id is not null
      or exists (select 1 from public.prima_nota_entries where reversal_of = movimento.id)
      or exists (select 1 from public.bank_reconciliations where prima_nota_id = movimento.id and unmatched_at is null)
      or exists (select 1 from public.sal_sub_pagamenti where prima_nota_id = movimento.id)
      or exists (select 1 from public.unita_movimenti where prima_nota_id = movimento.id or storno_prima_nota_id = movimento.id) then
      raise exception 'Il saldo è già stato corretto o collegato. Gestisci il movimento di origine.' using errcode = 'PT409';
    end if;

    update public.rate_fornitori r set stato = p.stato, pagata_il = p.pagata_il
    from jsonb_to_recordset(prova.rate) as p(id uuid, stato text, pagata_il date, updated_at timestamptz)
    where r.id = p.id and r.company_id = f.company_id and r.company_cost_id = prova.costo_id
      and r.stato = 'pagata' and r.pagata_il = prova.data_saldo and r.updated_at = p.updated_at;
    get diagnostics confermate = row_count;
    if confermate <> jsonb_array_length(prova.rate) then
      raise exception 'Una rata del saldo è stata modificata. Ricarica la fattura e verifica le rate.' using errcode = 'PT409';
    end if;

    insert into public.prima_nota_entries(company_id, direction, category, description, amount, entry_date,
      cost_id, order_id, supplier_id, bank_account_id, account_label, payment_method, is_auto, auto_source, created_by, reversal_of)
    values (f.company_id, 'entrata', 'storno', 'Storno saldo fattura ricevuta', movimento.amount, current_date,
      movimento.cost_id, movimento.order_id, movimento.supplier_id, movimento.bank_account_id, movimento.account_label,
      movimento.payment_method, true, 'storno_pagamento', auth.uid(), movimento.id);
    perform set_config('rate_fornitori.da_rata', 'on', true);
    perform public.spesa_pagamento_sincronizza(prova.costo_id);
    perform set_config('rate_fornitori.da_rata', coalesce(segnale, ''), true);
    perform private.conserva_date_scadenze_saldo_rapido(f.company_id, prova.costo_id, prova.scadenze_precedenti);
  end if;
  update public.fatture_ricevute set pagata_il = null, pagamento_segnato_at = null, pagamento_segnato_da = null
  where id = f.id and company_id = f.company_id;
  update private.saldi_rapidi_fatture_ricevute set annullato_at = clock_timestamp(), annullato_da = auth.uid()
  where id = prova.id;
  return true;
end $$;

-- ---------------------------------------------------------------------------------------
-- 3. L'avviso in Fatture ricevute le vede: riga senza rata, con il totale della fattura.
-- Stessa forma di 20290628100000 (stesse colonne), con in coda le fatture segnate pagate
-- senza niente dietro. `rata_id` nullo: l'interfaccia le passa come `p_costi`.
-- ---------------------------------------------------------------------------------------
create or replace function public.pagamenti_segnati_da_sistemare(p_company uuid)
returns table(
  costo_id uuid, fattura_id uuid, numero_fattura text, fornitore text, scadenza date,
  importo numeric, residuo numeric, segnato_il timestamptz, da_persona boolean,
  rata_id uuid, rata_numero integer, costo_pagato boolean
)
language sql
stable
security definer
set search_path to ''
as $function$
  select c.id, f.id, f.numero_fattura,
         coalesce(s.name, f.cedente_ragione_sociale),
         r.scadenza, r.importo,
         round(private.fornitore_residuo_rata(r), 2),
         coalesce(f.pagamento_segnato_at, r.stato_cambiato_il),
         coalesce(f.pagamento_segnato_da, r.stato_cambiato_da) is not null,
         r.id, r.numero, coalesce(c.is_paid, false)
    from public.rate_fornitori r
    join public.company_costs c on c.id = r.company_cost_id and c.company_id = r.company_id
     and c.annullato_il is null
    left join public.fatture_ricevute f on f.id = r.fattura_ricevuta_id and f.company_id = r.company_id
    left join public.suppliers s on s.id = coalesce(c.supplier_id, f.fornitore_id) and s.company_id = r.company_id
   where r.company_id = p_company
     and r.stato = 'pagata'
     and private.fornitore_residuo_rata(r) > 0.005
     and public.puo_gestire_scadenze(p_company)

  union all

  -- La data sulla fattura e nient'altro: nessuna rata pagata, nessuna scrittura, nessuna
  -- quota di banca. Solo le fatture con un costo: quelle senza si tolgono già dalla
  -- pastiglia verde dell'elenco.
  select c.id, f.id, f.numero_fattura,
         coalesce(s.name, f.cedente_ragione_sociale),
         coalesce((select min(r.scadenza) from public.rate_fornitori r
                    where r.company_cost_id = c.id and r.company_id = f.company_id), f.pagata_il),
         coalesce(f.netto_a_pagare, f.totale_documento),
         round(coalesce(f.netto_a_pagare, f.totale_documento), 2),
         f.pagamento_segnato_at, f.pagamento_segnato_da is not null,
         null::uuid, null::integer, coalesce(c.is_paid, false)
    from public.fatture_ricevute f
    join public.company_costs c on c.id = f.company_cost_id and c.company_id = f.company_id
     and c.annullato_il is null
    left join public.suppliers s on s.id = coalesce(c.supplier_id, f.fornitore_id) and s.company_id = f.company_id
   where f.company_id = p_company
     and f.pagata_il is not null
     and coalesce(f.netto_a_pagare, f.totale_documento, 0) > 0.005
     and f.stato not in ('annullata', 'scartata', 'rifiutata')
     and not public.e_nota_credito_ricevuta(f.tipo_documento)
     and not public.e_autofattura_ricevuta(f.tipo_documento)
     and public.puo_gestire_scadenze(p_company)
     and not private.ricevuta_pagamento_tracciato(f)

   order by 5 nulls last, 3, 11;
$function$;

revoke all on function public.pagamenti_segnati_da_sistemare(uuid) from public, anon;
grant execute on function public.pagamenti_segnati_da_sistemare(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------
-- 4. «Riapri» pulisce anche quelle: la data va via, la fattura torna fra quelle da pagare.
-- ---------------------------------------------------------------------------------------
create or replace function public.riapri_pagamenti_segnati(
  p_company uuid,
  p_costi uuid[] default null,
  p_rate uuid[] default null
)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  n_costi integer := 0;
  n_rate integer := 0;
  n_fatture integer := 0;
  tutte boolean := p_costi is null and p_rate is null;
begin
  if auth.uid() is null then
    raise exception 'Serve un utente autenticato' using errcode = '42501';
  end if;
  if public.user_can_access_company(p_company) is not true
     or public.puo_gestire_scadenze(p_company) is not true then
    raise exception 'Non hai il permesso di gestire i pagamenti ai fornitori.' using errcode = '42501';
  end if;

  -- Costo segnato pagato: si tocca solo `is_paid`, e a riaprire rate e fattura ci pensa
  -- `costo_allinea_rate_fornitori`. Si riaprono soltanto i costi con un residuo scoperto:
  -- un costo pagato davvero non viene sfiorato, nemmeno se passato nell'elenco.
  with da_riaprire as (
    select distinct c.id
      from public.rate_fornitori r
      join public.company_costs c on c.id = r.company_cost_id and c.company_id = r.company_id
     where r.company_id = p_company
       and r.stato = 'pagata'
       and coalesce(c.is_paid, false)
       and c.annullato_il is null
       and private.fornitore_residuo_rata(r) > 0.005
       and (tutte or c.id = any (p_costi) or r.id = any (p_rate))
  ), riaperti as (
    update public.company_costs c
       set is_paid = false, paid_date = null
      from da_riaprire d
     where c.id = d.id and c.company_id = p_company
    returning c.id
  )
  select count(*) into n_costi from riaperti;

  -- Costo già aperto ma rata rimasta «pagata» (una rata di più, segnata da sola): la si
  -- riporta da pagare. `rate_fornitori_prima_di_salvare` toglie `pagata_il` e scrive chi
  -- l'ha fatto; `rate_fornitori_allinea_costo` riallinea scadenza e stato del costo.
  with da_riaprire as (
    select r.id
      from public.rate_fornitori r
      join public.company_costs c on c.id = r.company_cost_id and c.company_id = r.company_id
     where r.company_id = p_company
       and r.stato = 'pagata'
       and not coalesce(c.is_paid, false)
       and c.annullato_il is null
       and private.fornitore_residuo_rata(r) > 0.005
       and (tutte or c.id = any (p_costi) or r.id = any (p_rate))
  ), riaperte as (
    update public.rate_fornitori r
       set stato = 'da_pagare', pagata_il = null
      from da_riaprire d
     where r.id = d.id and r.company_id = p_company
    returning r.id
  )
  select count(*) into n_rate from riaperte;

  -- La data sulla fattura senza niente dietro: si toglie e basta. Qui il costo è già
  -- aperto (se non lo fosse, `ricevuta_pagamento_tracciato` vedrebbe la rata pagata).
  with da_pulire as (
    select f.id
      from public.fatture_ricevute f
      join public.company_costs c on c.id = f.company_cost_id and c.company_id = f.company_id
     where f.company_id = p_company
       and f.pagata_il is not null
       and c.annullato_il is null
       and f.stato not in ('annullata', 'scartata', 'rifiutata')
       and not public.e_nota_credito_ricevuta(f.tipo_documento)
       and not public.e_autofattura_ricevuta(f.tipo_documento)
       and (tutte or c.id = any (p_costi))
       and not private.ricevuta_pagamento_tracciato(f)
  ), pulite as (
    update public.fatture_ricevute f
       set pagata_il = null, pagamento_segnato_at = null, pagamento_segnato_da = null
      from da_pulire d
     where f.id = d.id and f.company_id = p_company
    returning f.id
  )
  select count(*) into n_fatture from pulite;

  return n_costi + n_rate + n_fatture;
end
$function$;

revoke all on function public.riapri_pagamenti_segnati(uuid, uuid[], uuid[]) from public, anon;
grant execute on function public.riapri_pagamenti_segnati(uuid, uuid[], uuid[]) to authenticated, service_role;
