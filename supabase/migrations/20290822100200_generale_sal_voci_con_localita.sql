-- 07/12/2026 — Nel SAL a misure della commessa generale, ogni voce diceva solo il codice della
-- località («O-0004 · MO.LIV3 …»): nel verbale per il Comune non si capiva dove fosse il lavoro.
-- Visto sulla contabilità a prezzi di elenco di un accordo quadro con un comune (36 località, 115 voci).
-- Ora l'etichetta è codice · località, come già per le voci ad avanzamento.
-- Solo l'etichetta cambia: importi, quantità e prezzi restano identici.
-- Idempotente.

set local lock_timeout = '3s';

CREATE OR REPLACE FUNCTION public.generale_sal_voci_calcola(p_generale_id uuid, p_al date, p_avanzamenti jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  c public.generale_contratti%rowtype;
  v_voci jsonb := '[]'::jsonb;
  v_lavori numeric := 0;
  v_lavori_contratto numeric;
  v_pct numeric;
  v_ordine integer := 0;
  r record;
begin
  select * into c from public.generale_contratti where generale_id = p_generale_id;
  for r in
    with figlie as (
      select o.id, o.order_code, o.description, coalesce(o.total_amount, 0) as importo,
             coalesce(o.percentuale_avanzamento, 0) as avanzamento,
             exists (select 1 from public.generale_computo k where k.figlia_id = o.id and k.generale_id = p_generale_id)
               or exists (select 1 from public.generale_misure m where m.figlia_id = o.id and m.generale_id = p_generale_id) as a_misura
        from public.orders o
       where o.commessa_generale_id = p_generale_id and o.deleted_at is null
    )
    select f.*,
           -- Il codice da solo («O-0004») non dice dov'è il lavoro: codice e località insieme.
           coalesce(nullif(btrim(f.order_code), '') || coalesce(' · ' || nullif(btrim(f.description), ''), ''),
                    f.description) as etichetta
      from figlie f
     order by f.order_code nulls last, f.description
  loop
    if r.a_misura then
      declare m record;
      begin
        for m in
          select e.id as voce_id, e.codice, e.descrizione, e.unita_misura,
                 round(e.prezzo * case when e.soggetto_ribasso then 1 - coalesce(c.ribasso_pct, 0) / 100 else 1 end, 4) as prezzo_netto,
                 e.prezzo * case when e.soggetto_ribasso then 1 - coalesce(c.ribasso_pct, 0) / 100 else 1 end as prezzo_esatto,
                 sum(x.quantita) as quantita
            from public.generale_misure x
            join public.generale_elenco_prezzi e on e.id = x.voce_id
           where x.generale_id = p_generale_id and x.figlia_id = r.id and x.data <= p_al
           group by e.id
          having sum(x.quantita) > 0
           order by e.posizione, e.codice nulls last, e.descrizione
        loop
          v_ordine := v_ordine + 1;
          v_voci := v_voci || jsonb_build_object(
            'ordine', v_ordine, 'tipo', 'misure', 'figlia_id', r.id, 'voce_id', m.voce_id,
            'descrizione', r.etichetta || ' · ' || coalesce(m.codice || ' ', '') || m.descrizione
                           || ' — ' || public.generale_numero_it(m.quantita, 3) || ' ' || m.unita_misura
                           || ' × ' || public.generale_numero_it(m.prezzo_netto, 4) || ' €',
            'importo_contrattuale', round(m.quantita * m.prezzo_esatto, 2),
            'percentuale', 100,
            'importo', round(m.quantita * m.prezzo_esatto, 2),
            'quantita', m.quantita, 'prezzo', m.prezzo_netto, 'unita', m.unita_misura);
          v_lavori := v_lavori + round(m.quantita * m.prezzo_esatto, 2);
        end loop;
      end;
    elsif r.importo > 0 then
      v_pct := least(100, greatest(0, round(coalesce((p_avanzamenti ->> r.id::text)::numeric, r.avanzamento), 2)));
      v_ordine := v_ordine + 1;
      v_voci := v_voci || jsonb_build_object(
        'ordine', v_ordine, 'tipo', 'avanzamento', 'figlia_id', r.id, 'voce_id', null,
        'descrizione', case when r.order_code is not null and r.description is not null
                            then r.order_code || ' · ' || r.description else r.etichetta end,
        'importo_contrattuale', r.importo, 'percentuale', v_pct,
        'importo', round(r.importo * v_pct / 100, 2),
        'quantita', null, 'prezzo', null, 'unita', null);
      v_lavori := v_lavori + round(r.importo * v_pct / 100, 2);
    end if;
  end loop;
  if coalesce(c.oneri_sicurezza, 0) > 0 then
    v_lavori_contratto := public.generale_contratto_valore(p_generale_id) - c.oneri_sicurezza;
    if v_lavori_contratto > 0 then
      v_pct := least(100, greatest(0, round(v_lavori / v_lavori_contratto * 100, 2)));
      v_ordine := v_ordine + 1;
      v_voci := v_voci || jsonb_build_object(
        'ordine', v_ordine, 'tipo', 'sicurezza', 'figlia_id', null, 'voce_id', null,
        'descrizione', 'Oneri della sicurezza (non soggetti a ribasso)',
        'importo_contrattuale', c.oneri_sicurezza, 'percentuale', v_pct,
        'importo', round(c.oneri_sicurezza * v_pct / 100, 2),
        'quantita', null, 'prezzo', null, 'unita', null);
    end if;
  end if;
  return jsonb_build_object(
    'voci', v_voci,
    'cumulativo', coalesce((select sum((x ->> 'importo')::numeric) from jsonb_array_elements(v_voci) x), 0));
end;
$function$;

revoke all on function public.generale_sal_voci_calcola(uuid, date, jsonb) from public, anon, authenticated;
