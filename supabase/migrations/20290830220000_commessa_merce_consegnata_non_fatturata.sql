-- «Consegnato, fattura non ancora arrivata»: il numero che oggi non si vede da nessuna parte.
--
-- Una bolla di entrata NON è un costo: il costo nasce con la fattura del fornitore, ed è così per
-- tutte le bolle. Ma finché la fattura non arriva, quella merce è una spesa già certa che
-- l'economia della commessa ignora del tutto. Questa funzione la mette in chiaro, FUORI dal
-- margine: `office_order_economics_projection` non cambia di una riga.
--
-- Conta solo le bolle dirette ancora scoperte:
--  · niente ordine d'acquisto dietro (né sulla testata né sulle righe): quelle le segue l'ODA, e
--    il loro impegno è già altrove;
--  · nessuna fattura viva collegata in `fattura_ddt`. Oggi `fatture_ricevute.stato` ammette
--    solo non_letta, letta, contabilizzata e rifiutata: 'annullata' non esiste, ma resta
--    nell'elenco perché è quello di `riconciliaDdtDiretto`, e i due devono dire la stessa cosa;
--  · non già contabilizzata (`company_cost_id`), perché allora è già un costo;
--  · non annullata o rifiutata.
--
-- `righe_senza_valore` dice quante righe non hanno né importo né prezzo: l'importo le salta, e
-- chi legge deve sapere che il totale è per difetto, non che quella merce è gratis.
--
-- SECURITY DEFINER di proposito: serve a dare il totale a chi segue la commessa senza aprirgli
-- `ddt_righe`, dove ci sono i prezzi dei fornitori riga per riga. Il permesso resta quello dei
-- costi (`puo_vedere_costi`: «Costi» oppure «Acquisti»).
--
-- Provata il 09/12/2026 su DEMO2-0025, in transazioni annullate: commessa pulita → 0; dopo una
-- bolla da 356,00 € → importo 356,00, 1 bolla, 0 righe senza valore, e il consuntivo fermo a
-- 692,00; bolla senza prezzo → importo 0 con 2 righe senza valore; utente senza il permesso dei
-- costi → «Non hai il permesso».
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function public.commessa_merce_da_fatturare(p_order_id uuid)
returns table (importo numeric, bolle integer, righe_senza_valore integer)
language plpgsql stable security definer set search_path to '' as $fn$
declare v_company uuid;
begin
  select o.company_id into v_company from public.orders o where o.id = p_order_id and o.deleted_at is null;
  if v_company is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or auth.uid() is null
     or not public.puo_vedere_commessa(p_order_id)
     or not public.puo_vedere_costi(v_company) then
    raise exception 'Non hai il permesso' using errcode = '42501';
  end if;

  return query
  with scoperte as (
    select d.id
      from public.ddt_ricezione d
     where d.order_id = p_order_id
       and d.company_id = v_company
       and d.purchase_order_id is null
       and d.company_cost_id is null
       and coalesce(d.stato, '') not in ('annullato', 'rifiutato')
       and not exists (
             select 1 from public.ddt_righe r
              where r.ddt_ricezione_id = d.id and r.purchase_order_item_id is not null)
       and not exists (
             select 1 from public.fattura_ddt l
               join public.fatture_ricevute f on f.id = l.fattura_ricevuta_id
              where l.ddt_ricezione_id = d.id
                and coalesce(f.stato, '') not in ('annullata', 'rifiutata'))
  )
  select coalesce(sum(coalesce(r.importo, r.quantita * r.prezzo_unitario)), 0)::numeric,
         count(distinct r.ddt_ricezione_id)::integer,
         count(*) filter (where r.importo is null and (r.quantita is null or r.prezzo_unitario is null))::integer
    from public.ddt_righe r
    join scoperte s on s.id = r.ddt_ricezione_id;
end;
$fn$;

comment on function public.commessa_merce_da_fatturare(uuid) is
  'Merce arrivata in cantiere con bolla diretta e non ancora fatturata, per una commessa. Fuori dal margine: è un avviso, non un costo. Permesso: puo_vedere_costi.';

revoke all on function public.commessa_merce_da_fatturare(uuid) from public, anon;
grant execute on function public.commessa_merce_da_fatturare(uuid) to authenticated;
