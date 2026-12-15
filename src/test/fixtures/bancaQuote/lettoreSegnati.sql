create function private.ricevuta_pagamento_tracciato(public.fatture_ricevute) returns boolean language sql as $$select false$$;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1436582(p_company uuid)
 RETURNS TABLE(costo_id uuid, fattura_id uuid, numero_fattura text, fornitore text, scadenza date, importo numeric, residuo numeric, segnato_il timestamp with time zone, da_persona boolean, rata_id uuid, rata_numero integer, costo_pagato boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  -- quota di banca. Solo le fatture con un costo: quelle senza si tolgono gia dalla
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
