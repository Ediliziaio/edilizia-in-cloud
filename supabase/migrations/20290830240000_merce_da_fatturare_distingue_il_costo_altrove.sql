-- La fattura che arriva ma il cui costo non è su questa commessa.
--
-- Simulando il giro completo su Demo 2 il 09/12/2026: una bolla da 89 € usciva da
-- «consegnato, fattura non ancora arrivata» nell'istante in cui una fattura le veniva
-- collegata — anche quando quella fattura non portava nessun costo su questa commessa.
-- Il materiale spariva da tutte e due le parti: non nel margine, non nell'attesa.
--
-- Sui dati veri al 09/12/2026 succede: su 230 fatture collegate a bolle di commessa, 15
-- non portano il costo sulla commessa giusta (Impresa Vulcano: 10, circa 21.300 € —
-- quasi tutte fatture che coprono PIÙ commesse, che un costo solo non sa dividere).
--
-- Quindi ora ci sono due numeri: quello che aspetta la fattura, e quello che la fattura
-- ce l'ha ma il costo è finito altrove. Il secondo è un lavoro da fare, non un'attesa.
--
-- La funzione è nata il 09/12/2026 e non è mai stata pubblicata: si può rifare da capo.

drop function if exists public.commessa_merce_da_fatturare(uuid);

create function public.commessa_merce_da_fatturare(p_order_id uuid)
returns table (importo numeric, bolle integer, righe_senza_valore integer, importo_fuori numeric, bolle_fuori integer)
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
  with nostre as (
    -- Le bolle di questa commessa che non passano da un ordine d'acquisto né da un costo:
    -- quelle sono già contate altrove.
    select d.id
      from public.ddt_ricezione d
     where d.order_id = p_order_id and d.company_id = v_company
       and d.purchase_order_id is null and d.company_cost_id is null
       and coalesce(d.stato, '') not in ('annullato', 'rifiutato')
       and not exists (select 1 from public.ddt_righe r
                        where r.ddt_ricezione_id = d.id and r.purchase_order_item_id is not null)
  ),
  classificate as (
    select n.id,
           exists (select 1 from public.fattura_ddt l
                     join public.fatture_ricevute f on f.id = l.fattura_ricevuta_id
                    where l.ddt_ricezione_id = n.id
                      and coalesce(f.stato, '') not in ('annullata', 'rifiutata')) as ha_fattura,
           exists (select 1 from public.fattura_ddt l
                     join public.fatture_ricevute f on f.id = l.fattura_ricevuta_id
                     join public.company_costs cc on cc.id = f.company_cost_id
                    where l.ddt_ricezione_id = n.id
                      and coalesce(f.stato, '') not in ('annullata', 'rifiutata')
                      and cc.order_id = p_order_id) as costo_qui
      from nostre n
  )
  select
    coalesce(sum(coalesce(r.importo, r.quantita * r.prezzo_unitario)) filter (where not c.ha_fattura), 0)::numeric,
    count(distinct r.ddt_ricezione_id) filter (where not c.ha_fattura)::integer,
    count(*) filter (where not c.ha_fattura and r.importo is null and (r.quantita is null or r.prezzo_unitario is null))::integer,
    coalesce(sum(coalesce(r.importo, r.quantita * r.prezzo_unitario)) filter (where c.ha_fattura and not c.costo_qui), 0)::numeric,
    count(distinct r.ddt_ricezione_id) filter (where c.ha_fattura and not c.costo_qui)::integer
    from classificate c join public.ddt_righe r on r.ddt_ricezione_id = c.id;
end;
$fn$;

revoke all on function public.commessa_merce_da_fatturare(uuid) from public, anon;
grant execute on function public.commessa_merce_da_fatturare(uuid) to authenticated;
