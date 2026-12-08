-- 20290821130000_silvio_lista_transazioni_colonne_vere.sql
--
-- Silvio non sapeva più elencare i movimenti bancari (trovato il 07/12/2026 simulando tutti gli
-- strumenti sulla Demo 2): silvio_tool_lista_transazioni (20260506091000) leggeva
-- transaction_date e matched_invoice_id, che bank_transactions non ha. Ogni chiamata finiva in
-- 42703, e lo strumento è nel gruppo fisso: «che movimenti ho in banca?» falliva sempre.
--
-- Stessi argomenti e stesse chiavi in uscita (transaction_date, amount_eur, description,
-- matched_invoice_id), più controparte e stato dell'abbinamento, sulle colonne vere:
-- · data: booking_date, poi value_date, poi il giorno di registrazione;
-- · importo: amount_eur se c'è, altrimenti amount;
-- · abbinata: fattura (collegata o riconciliata), costo, scadenza o rata, o chiusa senza documento.
-- Lo strumento resta degli amministratori (allowedRoles in silvioTools.ts).

create or replace function public.silvio_tool_lista_transazioni(
  p_company_id uuid,
  p_user_id uuid,
  p_days_back int default 30,
  p_only_unmatched boolean default false,
  p_limit int default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_dal date := (now() - (greatest(1, least(365, coalesce(p_days_back, 30))) || ' days')::interval)::date;
  v_limite int := greatest(1, least(200, coalesce(p_limit, 50)));
  v_righe jsonb;
  v_totale int;
begin
  with mov as (
    select t.id,
           coalesce(t.booking_date, t.value_date, t.created_at::date) as data,
           coalesce(t.amount_eur, t.amount) as importo,
           t.description,
           coalesce(t.counterparty_name, t.creditor_name, t.debtor_name, t.merchant_name) as controparte,
           coalesce(t.linked_invoice_id, t.reconciled_invoice_id) as fattura,
           (t.linked_invoice_id is not null or t.reconciled_invoice_id is not null or t.linked_cost_id is not null
             or t.linked_scadenza_id is not null or t.linked_installment_id is not null
             or t.chiuso_senza_documento is not null) as abbinata
      from public.bank_transactions t
     where t.company_id = p_company_id
       and coalesce(t.booking_date, t.value_date, t.created_at::date) >= v_dal
  ), scelti as (
    select * from mov where not coalesce(p_only_unmatched, false) or not abbinata
  )
  select count(*)::int,
         coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id,
           'transaction_date', s.data,
           'amount_eur', s.importo,
           'description', s.description,
           'controparte', s.controparte,
           'matched_invoice_id', s.fattura,
           'abbinata', s.abbinata
         ) order by s.data desc, s.id) filter (where s.rn <= v_limite), '[]'::jsonb)
    into v_totale, v_righe
    from (select scelti.*, row_number() over (order by data desc, id) as rn from scelti) s;

  return jsonb_build_object(
    'count', least(v_totale, v_limite),
    'totale_nel_periodo', v_totale,
    'dal', v_dal,
    'transactions', v_righe
  );
end
$$;

revoke all on function public.silvio_tool_lista_transazioni(uuid, uuid, int, boolean, int) from public, anon, authenticated;
grant execute on function public.silvio_tool_lista_transazioni(uuid, uuid, int, boolean, int) to service_role;
