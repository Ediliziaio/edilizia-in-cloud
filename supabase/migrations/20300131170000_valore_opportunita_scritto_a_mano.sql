-- Il valore dell'opportunità scritto a mano non viene più sostituito dal totale di un
-- preventivo non accettato (VEN-1835). Scelta del titolare del 28/12/2026. Con un
-- preventivo accettato vale sempre il suo totale, come prima.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

ALTER TABLE public.marketing_opportunities
  ADD COLUMN IF NOT EXISTS valore_da_preventivo numeric;

COMMENT ON COLUMN public.marketing_opportunities.valore_da_preventivo IS
  'Ultimo totale calcolato dai preventivi: se value è diverso, è stato scritto a mano.';

-- I valori che oggi coincidono con un preventivo sono arrivati dai preventivi: devono
-- continuare a seguirli. Trigger spenti: non è una modifica fatta da qualcuno.
SET LOCAL session_replication_role = replica;

WITH c AS (
  SELECT opportunity_id AS opp, company_id, total::numeric AS total FROM public.quotes WHERE deleted_at IS NULL
  UNION ALL
  SELECT opportunita_id, company_id, coalesce(totale, totale_imponibile)::numeric FROM public.rst_progetti WHERE deleted_at IS NULL
  UNION ALL
  SELECT opportunita_crm_id, company_id, coalesce(nullif(prezzo_vendita_iva_inclusa, 0), prezzo_vendita_manuale, finanziamento_totale_dovuto_eur)::numeric
    FROM public.fv_progetti WHERE deleted_at IS NULL
  UNION ALL
  SELECT opportunita_id, company_id, coalesce(totale_max, totale_min)::numeric FROM public.sr_progetti WHERE deleted_at IS NULL
)
UPDATE public.marketing_opportunities o
   SET valore_da_preventivo = o.value
  FROM c
 WHERE o.id = c.opp AND o.company_id = c.company_id AND c.total > 0 AND o.value = c.total
   AND o.valore_da_preventivo IS NULL;

SET LOCAL session_replication_role = origin;

CREATE OR REPLACE FUNCTION public.recompute_opportunity_value(p_opp uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  won_states text[] := array['accettato','accettata','firmato','firmata','approvato','approvata','da_consegnare','consegnato','venduto','vinto'];
  v_total   numeric;
  v_company uuid;
  v_accettato boolean;
begin
  if p_opp is null then
    return;
  end if;

  -- Solo preventivi vivi: fuori il cestino e i preventivi annullati.
  with cand as (
    select q.total::numeric                                  as total,
           (lower(coalesce(q.status,'')) = any(won_states))  as accepted,
           coalesce(q.updated_at, q.created_at)              as ts,
           q.company_id                                      as company_id
    from public.quotes q
    where q.opportunity_id = p_opp and coalesce(q.total,0) > 0
      and q.deleted_at is null
    union all
    select coalesce(r.totale, r.totale_imponibile)::numeric,
           (lower(coalesce(r.stato,'')) = any(won_states)),
           coalesce(r.updated_at, r.created_at),
           r.company_id
    from public.rst_progetti r
    where r.opportunita_id = p_opp and coalesce(r.totale, r.totale_imponibile, 0) > 0
      and r.deleted_at is null
    union all
    -- Fotovoltaico: il prezzo di vendita. costo_totale_netto è il costo d'acquisto.
    select coalesce(nullif(f.prezzo_vendita_iva_inclusa, 0), f.prezzo_vendita_manuale, f.finanziamento_totale_dovuto_eur)::numeric,
           (lower(coalesce(f.stato,'')) = any(won_states)),
           coalesce(f.updated_at, f.created_at),
           f.company_id
    from public.fv_progetti f
    where f.opportunita_crm_id = p_opp
      and coalesce(nullif(f.prezzo_vendita_iva_inclusa, 0), f.prezzo_vendita_manuale, f.finanziamento_totale_dovuto_eur, 0) > 0
      and f.deleted_at is null
      and coalesce(f.stato, '') <> 'annullato'
    union all
    select coalesce(s.totale_max, s.totale_min)::numeric,
           (lower(s.stato::text) = any(won_states)),
           coalesce(s.updated_at, s.created_at),
           s.company_id
    from public.sr_progetti s
    where s.opportunita_id = p_opp and coalesce(s.totale_max, s.totale_min, 0) > 0
      and s.deleted_at is null
  )
  select total, company_id, accepted
    into v_total, v_company, v_accettato
  from cand
  order by accepted desc, ts desc nulls last
  limit 1;

  if v_total is not null then
    -- Il valore scritto a mano resta finché nessun preventivo è accettato. È «a mano»
    -- se non coincide con l'ultimo totale calcolato dai preventivi. A destra dell'uguale
    -- valgono i valori di prima dell'aggiornamento.
    update public.marketing_opportunities
       set value = case
             when v_accettato or coalesce(value, 0) = 0 or value = valore_da_preventivo then v_total
             else value
           end,
           valore_da_preventivo = v_total
     where id = p_opp
       and company_id = v_company
       and (valore_da_preventivo is distinct from v_total
            or (v_accettato and value is distinct from v_total)
            or coalesce(value, 0) = 0);
  end if;
end;
$function$;
