-- ════════════════════════════════════════════════════════════════════════════
-- Fatture «pagate» senza pagamento registrato: quali hanno già un movimento in banca
-- ════════════════════════════════════════════════════════════════════════════
-- 11/12/2026. Il popup «Pagamenti da sistemare» elenca le fatture segnate pagate di cui
-- non c'è traccia. Per molte la banca il movimento ce l'ha già (stesso importo, vicino alla
-- scadenza, mai abbinato): bastano un clic e `riconcilia_movimento_su_documenti` con la riga
-- `prova_ricevuta`, senza riaprire niente. Questa funzione dice, per ogni fattura
-- dell'elenco, quali sono i movimenti candidati e se sono univoci. Sola lettura.
-- Stessi criteri di `private.saldo_ricevuta_movimento_candidato` (uscita libera, non
-- abbinata, non chiusa), con una finestra attorno alla scadenza (-20/+45 giorni) perché
-- qui la data del pagamento vero non si conosce.
-- Idempotente.
-- ════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.pagamenti_segnati_movimenti_candidati(p_company uuid)
 RETURNS TABLE(
   fattura_id uuid, movimento_id uuid, data date, importo numeric,
   controparte text, descrizione text, conto_id uuid,
   n_movimenti integer, n_fatture integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with base as (
    select s.fattura_id, s.scadenza, s.importo, s.residuo
      from public.pagamenti_segnati_da_sistemare(p_company) s
     where s.fattura_id is not null and s.scadenza is not null
  ), importi as (
    select b.fattura_id, round(b.importo, 2) a, b.scadenza from base b
    union
    select b.fattura_id, round(b.residuo, 2), b.scadenza from base b
    union
    select b.fattura_id, round(coalesce(f.netto_a_pagare, f.totale_documento), 2), b.scadenza
      from base b join public.fatture_ricevute f on f.id = b.fattura_id and f.company_id = p_company
  ), coppie as (
    select distinct i.fattura_id, t.id movimento_id, t.booking_date data, round(abs(t.amount), 2) importo,
           coalesce(t.counterparty_name, t.creditor_name, t.merchant_name) controparte,
           t.description descrizione, t.account_id conto_id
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
         (count(*) over (partition by c.movimento_id))::integer
    from coppie c
   where public.user_can_access_company(p_company) and public.puo_gestire_scadenze(p_company)
$function$;

REVOKE ALL ON FUNCTION public.pagamenti_segnati_movimenti_candidati(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pagamenti_segnati_movimenti_candidati(uuid) TO authenticated, service_role;
