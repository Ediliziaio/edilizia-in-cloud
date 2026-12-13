-- ════════════════════════════════════════════════════════════════════════════
-- Pagamenti da sistemare: il nome del fornitore aiuta a scegliere il movimento, e la data
-- e il metodo dichiarati sulla fattura restano a disposizione di «Segna pagate»
-- ════════════════════════════════════════════════════════════════════════════
-- 11/12/2026. Sola lettura. Idempotente.
--  1. `pagamenti_segnati_movimenti_candidati` (20290901850000) ora dice anche se la
--     controparte o la causale del movimento contiene la prima parola significativa del nome
--     del fornitore (`nome_combacia`): fra più movimenti dello stesso importo, quello che
--     nomina il fornitore si distingue dagli altri. Cambia il tipo restituito: si ricrea.
--  2. `pagamenti_segnati_dettagli`: per le fatture dell'elenco, la data già dichiarata
--     (`pagata_il`, che «Riapri» cancella) e il metodo scritto sulle rate, se è uno solo.
-- ════════════════════════════════════════════════════════════════════════════

DROP FUNCTION IF EXISTS public.pagamenti_segnati_movimenti_candidati(uuid);

CREATE FUNCTION public.pagamenti_segnati_movimenti_candidati(p_company uuid)
 RETURNS TABLE(
   fattura_id uuid, movimento_id uuid, data date, importo numeric,
   controparte text, descrizione text, conto_id uuid,
   n_movimenti integer, n_fatture integer, nome_combacia boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with base as (
    select s.fattura_id, s.scadenza, s.importo, s.residuo,
           (select m[1] from regexp_matches(lower(coalesce(s.fornitore, '')), '[a-z0-9]{4,}', 'g') m
             where m[1] not in ('banca', 'group', 'italia', 'italiana', 'servizi', 'service', 'sede', 'secondaria', 'business')
             limit 1) parola
      from public.pagamenti_segnati_da_sistemare(p_company) s
     where s.fattura_id is not null and s.scadenza is not null
  ), importi as (
    select b.fattura_id, round(b.importo, 2) a, b.scadenza, b.parola from base b
    union
    select b.fattura_id, round(b.residuo, 2), b.scadenza, b.parola from base b
    union
    select b.fattura_id, round(coalesce(f.netto_a_pagare, f.totale_documento), 2), b.scadenza, b.parola
      from base b join public.fatture_ricevute f on f.id = b.fattura_id and f.company_id = p_company
  ), coppie as (
    select distinct i.fattura_id, t.id movimento_id, t.booking_date data, round(abs(t.amount), 2) importo,
           coalesce(t.counterparty_name, t.creditor_name, t.merchant_name) controparte,
           t.description descrizione, t.account_id conto_id,
           coalesce(i.parola is not null and position(i.parola in lower(
             coalesce(t.counterparty_name, '') || ' ' || coalesce(t.creditor_name, '') || ' ' ||
             coalesce(t.merchant_name, '') || ' ' || coalesce(t.description, ''))) > 0, false) nome_combacia
      from importi i
      join public.bank_transactions t
        on t.company_id = p_company and t.transaction_type = 'debit'
       and round(abs(t.amount), 2) = i.a and i.a > 0
       and t.booking_date between i.scadenza - 20 and i.scadenza + 45
       and coalesce(t.reconciliation_status, '') <> 'ignored'
       and t.linked_invoice_id is null and t.linked_cost_id is null
       and t.linked_scadenza_id is null and t.linked_installment_id is null
       and t.chiuso_senza_documento is null
       and not exists (select 1 from public.bank_reconciliations b
                        where b.transaction_id = t.id and b.unmatched_at is null)
       and not exists (select 1 from public.prima_nota_entries p where p.bank_transaction_id = t.id)
  )
  select c.fattura_id, c.movimento_id, c.data, c.importo, c.controparte, c.descrizione, c.conto_id,
         (count(*) over (partition by c.fattura_id))::integer,
         (count(*) over (partition by c.movimento_id))::integer,
         c.nome_combacia
    from coppie c
   where public.user_can_access_company(p_company) and public.puo_gestire_scadenze(p_company)
$function$;

REVOKE ALL ON FUNCTION public.pagamenti_segnati_movimenti_candidati(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pagamenti_segnati_movimenti_candidati(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.pagamenti_segnati_dettagli(p_company uuid)
 RETURNS TABLE(fattura_id uuid, pagata_il date, metodo text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select f.id, f.pagata_il,
         (select case when count(distinct r.metodo) = 1 then min(r.metodo) end
            from public.rate_fornitori r
           where r.company_id = f.company_id and r.fattura_ricevuta_id = f.id and r.metodo is not null)
    from public.fatture_ricevute f
   where f.company_id = p_company
     and public.user_can_access_company(p_company) and public.puo_gestire_scadenze(p_company)
     and f.id in (select s.fattura_id from public.pagamenti_segnati_da_sistemare(p_company) s
                   where s.fattura_id is not null)
$function$;

REVOKE ALL ON FUNCTION public.pagamenti_segnati_dettagli(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pagamenti_segnati_dettagli(uuid) TO authenticated, service_role;
