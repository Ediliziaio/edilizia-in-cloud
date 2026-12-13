-- ════════════════════════════════════════════════════════════════════════════
-- Rate dei fornitori: «pagata» si calcola dalle prove, non si scrive una volta
-- ════════════════════════════════════════════════════════════════════════════
-- 11/12/2026. Su un'impresa cliente 70 rate pagate dalla banca risultavano aperte
-- (circa 182.000 €). Tre cause, tutte dello stesso difetto: lo stato della rata
-- veniva deciso in un solo istante, e dipendeva dall'ordine degli eventi.
--
--  1. Fattura registrata DOPO il pagamento: `crea_rate_fornitore` copiava solo
--     `company_costs.is_paid` (sempre false alla registrazione) e ignorava i
--     movimenti di banca già agganciati alla fattura (tipo prova / ricevuta).
--  2. «Riapri» (`riapri_pagamenti_segnati` → `costo_allinea_rate_fornitori`)
--     rimetteva da pagare TUTTE le rate pagate del costo, anche quelle coperte
--     dalla banca, e toglieva `pagata_il` alla fattura col movimento abbinato.
--  3. `fornitore_registra_quota_banca` chiude la rata solo se in quell'istante
--     importo = residuo: rate divise dopo l'abbinamento, 1 centesimo di
--     differenza, rate da 0,00 € restavano aperte per sempre.
--
-- La regola (docs/pagamenti-fornitori-logica-di-avvio.md):
--  - una rata è coperta quando le prove ne coprono l'importo, con 1 centesimo di
--    tolleranza. Prove: movimenti di banca sulla rata; movimenti di banca sulla
--    fattura e pagamenti registrati in prima nota sul costo, distribuiti sulle
--    rate in ordine di scadenza (il maggiore dei due, mai la somma: la banca che
--    conferma un pagamento registrato è lo STESSO pagamento);
--  - si ricalcola quando cambia una prova o una rata (trigger differiti: a fine
--    transazione tutte le rate della fattura esistono già);
--  - riaprire non cancella le prove.
--
-- Solo verso «pagata»: una rata dichiarata pagata a mano resta com'è. Lo stato
-- delle rate già presenti NON cambia con questa migrazione (i trigger scattano
-- sui cambiamenti futuri): la sistemazione dei dati è a parte, azienda per azienda.
-- Idempotente.
-- ════════════════════════════════════════════════════════════════════════════

-- ── Copertura delle rate di un costo ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION private.rate_costo_copertura(p_cost uuid)
 RETURNS TABLE(rata_id uuid, importo numeric, coperto numeric, scoperto numeric, data_prova date)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with c as (
    select cc.id, cc.company_id from public.company_costs cc where cc.id = p_cost
  ), rate as (
    select r.id, r.importo, r.scadenza, r.numero, r.fattura_ricevuta_id,
      coalesce((select sum(b.matched_amount) from public.bank_reconciliations b
                 where b.company_id = r.company_id and b.rata_fornitore_id = r.id
                   and b.unmatched_at is null
                   and b.payment_source->>'tipo' in ('quota_fornitore', 'rata_fornitore')), 0) diretta,
      (select max(t.booking_date) from public.bank_reconciliations b
         join public.bank_transactions t on t.id = b.transaction_id
        where b.company_id = r.company_id and b.rata_fornitore_id = r.id and b.unmatched_at is null
          and b.payment_source->>'tipo' in ('quota_fornitore', 'rata_fornitore')) data_diretta
    from public.rate_fornitori r join c on r.company_id = c.company_id and r.company_cost_id = c.id
    where r.stato <> 'stornata' and r.importo is not null
  ), banca_fattura as (
    -- Movimenti sulla fattura, non su una rata: prova di un pagamento già
    -- segnato, pagamento registrato dalla banca, quota prima delle rate.
    select coalesce(sum(b.matched_amount), 0) importo, max(t.booking_date) data
      from public.bank_reconciliations b
      join public.bank_transactions t on t.id = b.transaction_id
      join c on b.company_id = c.company_id
     where b.unmatched_at is null and b.rata_fornitore_id is null
       and b.payment_source->>'tipo' in ('prova', 'ricevuta', 'quota_fornitore')
       and b.fattura_ricevuta_id in (select distinct fattura_ricevuta_id from rate where fattura_ricevuta_id is not null)
  ), prima_nota as (
    -- Pagamenti registrati sul costo e anticipi compensati. Un'uscita dello stesso
    -- importo di un movimento di banca già sulla rata è lo stesso pagamento
    -- registrato due volte: non si conta di nuovo.
    select coalesce(sum(case when p.direction = 'uscita' then p.amount else -p.amount end), 0)
             + coalesce(public.anticipi_compensati_costo(c.company_id, c.id, current_date), 0) importo,
           max(p.entry_date) data
      from c left join public.prima_nota_entries p on p.company_id = c.company_id and p.cost_id = c.id
       and not (p.direction = 'uscita' and exists (
             select 1 from public.bank_reconciliations b join rate r on r.id = b.rata_fornitore_id
              where b.unmatched_at is null and b.payment_source->>'tipo' in ('quota_fornitore', 'rata_fornitore')
                and (b.matched_amount = p.amount or b.transaction_id = p.bank_transaction_id)))
     group by c.company_id, c.id
  ), monte as (
    select greatest(bf.importo, coalesce(pn.importo, 0), 0) importo,
           case when bf.importo >= coalesce(pn.importo, 0) then bf.data else pn.data end data
      from banca_fattura bf left join prima_nota pn on true
  ), ordinate as (
    select r.*, greatest(r.importo - r.diretta, 0) bisogno,
      coalesce(sum(greatest(r.importo - r.diretta, 0)) over (
        order by coalesce(nullif(r.scadenza, date '9999-12-31'), date 'infinity'), r.numero, r.id
        rows between unbounded preceding and 1 preceding), 0) prima
    from rate r
  )
  select o.id, o.importo,
         round(least(o.importo, o.diretta + least(o.bisogno, greatest(m.importo - o.prima, 0))), 2),
         round(greatest(o.importo - o.diretta - least(o.bisogno, greatest(m.importo - o.prima, 0)), 0), 2),
         coalesce(greatest(o.data_diretta, case when m.importo - o.prima > 0 then m.data end),
                  o.data_diretta, m.data)
    from ordinate o cross join monte m
$function$;

REVOKE ALL ON FUNCTION private.rate_costo_copertura(uuid) FROM PUBLIC, anon, authenticated;

-- ── Chiude le rate coperte ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION private.rate_costo_chiudi_coperte(p_cost uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n integer := 0;
begin
  if p_cost is null then return 0; end if;
  update public.rate_fornitori r
     set stato = 'pagata',
         pagata_il = coalesce(k.data_prova, (now() at time zone 'Europe/Rome')::date)
    from private.rate_costo_copertura(p_cost) k
   where r.id = k.rata_id and r.company_cost_id = p_cost
     and r.stato in ('da_pagare', 'avvisata')
     and k.scoperto <= 0.01;
  get diagnostics n = row_count;
  if n > 0 then
   begin
    -- La fattura è saldata quando lo sono tutte le sue rate: data dalla prova.
    -- A parte: se una guardia della fattura rifiuta, le rate restano chiuse.
    update public.fatture_ricevute f
       set pagata_il = x.ultima
      from (select r.fattura_ricevuta_id id, max(r.pagata_il) ultima
              from public.rate_fornitori r
             where r.company_cost_id = p_cost and r.fattura_ricevuta_id is not null
             group by 1
            having bool_and(r.stato in ('pagata', 'stornata'))) x
     where f.id = x.id and f.pagata_il is null;
   exception when others then
    raise warning 'rate_costo_chiudi_coperte, fattura: %', sqlerrm;
   end;
  end if;
  return n;
end
$function$;

REVOKE ALL ON FUNCTION private.rate_costo_chiudi_coperte(uuid) FROM PUBLIC, anon, authenticated;

-- ── Trigger: si ricalcola quando cambia una prova o una rata ────────────────
CREATE OR REPLACE FUNCTION private.rate_ricalcola_da_prova()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_cost uuid;
begin
  if tg_table_name = 'rate_fornitori' then
    perform private.rate_costo_chiudi_coperte(new.company_cost_id);
    return null;
  end if;
  -- bank_reconciliations: la rata, oppure tutte le rate della fattura.
  for v_cost in
    select r.company_cost_id from public.rate_fornitori r where r.id = new.rata_fornitore_id
    union
    select f.company_cost_id from public.fatture_ricevute f
     where f.id = new.fattura_ricevuta_id and f.company_cost_id is not null
  loop
    perform private.rate_costo_chiudi_coperte(v_cost);
  end loop;
  return null;
exception when others then
  -- Il ricalcolo non deve mai far fallire l'abbinamento o la registrazione che
  -- l'ha scatenato: una rata rimasta aperta la mostra il guardiano.
  raise warning 'rate_ricalcola_da_prova: %', sqlerrm;
  return null;
end
$function$;

REVOKE ALL ON FUNCTION private.rate_ricalcola_da_prova() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS zz_rate_ricalcola_da_prova ON public.rate_fornitori;
CREATE CONSTRAINT TRIGGER zz_rate_ricalcola_da_prova
  AFTER INSERT OR UPDATE OF importo, scadenza ON public.rate_fornitori
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION private.rate_ricalcola_da_prova();

DROP TRIGGER IF EXISTS zz_rate_ricalcola_da_prova ON public.bank_reconciliations;
CREATE CONSTRAINT TRIGGER zz_rate_ricalcola_da_prova
  AFTER INSERT ON public.bank_reconciliations
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN (new.unmatched_at IS NULL AND (new.rata_fornitore_id IS NOT NULL OR new.fattura_ricevuta_id IS NOT NULL))
  EXECUTE FUNCTION private.rate_ricalcola_da_prova();

-- ── Riaprire non cancella le prove ───────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.costo_allinea_rate_fornitori()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_aperte integer; v_ultima date;
begin
  if current_setting('rate_fornitori.da_rata', true) = 'on' then
    return null;
  end if;
  if new.is_paid is not distinct from old.is_paid then
    return null;
  end if;

  if coalesce(new.is_paid, false) then
    update public.rate_fornitori
       set stato = 'pagata', pagata_il = coalesce(new.paid_date, pagata_il)
     where company_cost_id = new.id and stato not in ('pagata', 'stornata');
    if coalesce(new.amount, 0) > 0 then
      update public.fatture_ricevute
         set pagata_il = coalesce(new.paid_date, (now() at time zone 'Europe/Rome')::date),
             pagamento_segnato_da = coalesce(pagamento_segnato_da, auth.uid()),
             pagamento_segnato_at = coalesce(pagamento_segnato_at, now())
       where company_cost_id = new.id and company_id = new.company_id and pagata_il is null;
    end if;
  else
    -- 11/12/2026: si riapre solo ciò che nessuna prova copre.
    update public.rate_fornitori r
       set stato = 'da_pagare', pagata_il = null
     where r.company_cost_id = new.id and r.stato = 'pagata'
       and not exists (select 1 from private.rate_costo_copertura(new.id) k
                        where k.rata_id = r.id and k.scoperto <= 0.01);
    select count(*) filter (where stato not in ('pagata', 'stornata')), max(pagata_il)
      into v_aperte, v_ultima
      from public.rate_fornitori where company_cost_id = new.id;
    if coalesce(v_aperte, 0) = 0 and exists (select 1 from public.rate_fornitori where company_cost_id = new.id) then
      -- Tutte coperte: il costo resta pagato, come dicono le prove.
      perform set_config('rate_fornitori.da_rata', 'on', true);
      update public.company_costs set is_paid = true, paid_date = v_ultima where id = new.id;
      perform set_config('rate_fornitori.da_rata', 'off', true);
      return null;
    end if;
    update public.fatture_ricevute f
       set pagata_il = null
     where f.company_cost_id = new.id and f.company_id = new.company_id and f.pagata_il is not null
       and coalesce(private.fornitore_quote_banca(f.company_id, f.id, null), 0) = 0
       and not exists (select 1 from public.bank_reconciliations b
                        where b.fattura_ricevuta_id = f.id and b.unmatched_at is null
                          and b.payment_source->>'tipo' in ('prova', 'ricevuta'));
  end if;
  return null;
end
$function$;

-- ── Guardiano: deve restare vuoto ────────────────────────────────────────────
CREATE OR REPLACE VIEW private.v_rate_coperte_ma_aperte AS
  select r.company_id, r.id rata_id, r.company_cost_id, r.fattura_ricevuta_id, r.numero,
         r.scadenza, r.importo, k.coperto, k.data_prova
    from (select distinct company_cost_id from public.rate_fornitori
           where stato in ('da_pagare', 'avvisata') and company_cost_id is not null) c
    cross join lateral private.rate_costo_copertura(c.company_cost_id) k
    join public.rate_fornitori r on r.id = k.rata_id
   where r.stato in ('da_pagare', 'avvisata') and k.scoperto <= 0.01;

REVOKE ALL ON private.v_rate_coperte_ma_aperte FROM PUBLIC, anon, authenticated;
