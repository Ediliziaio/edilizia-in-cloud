-- ============================================================================
-- `distinta_documenti.effetti` è un numero, non un array (07/12/2026)
--
-- Seguito immediato di `20290816151000`: lì il conteggio dei documenti passava
-- da `jsonb_array_length(coalesce(d.effetti, '[]'::jsonb))`, ma quella colonna
-- è un `integer`. La funzione si era creata benissimo e falliva a ogni chiamata
-- con «COALESCE types integer and jsonb cannot be matched»: è il cugino del
-- difetto noto, il corpo di una funzione plpgsql non viene controllato alla
-- creazione. Trovato chiamandola sui dati veri, non leggendola.
-- ============================================================================

create or replace function public.distinta_dettaglio_registro(p_movimento uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_company uuid;
  v_chiave text;
  v_testa jsonb;
begin
  select t.company_id into v_company from public.bank_transactions t where t.id = p_movimento;
  if v_company is null then
    return jsonb_build_object('trovata', false, 'motivo', 'movimento non trovato');
  end if;

  if not (public.ai_is_service_role()
          or public.has_role(auth.uid(), 'super_admin'::public.app_role)
          or public.puo_vedere_costi(v_company)) then
    raise exception 'Non hai il permesso di vedere le distinte di questa azienda' using errcode = '42501';
  end if;

  -- La testa viene dal registro, non da un conto nuovo: così la pagina e il
  -- brief del mattino dicono lo stesso scarto.
  select r into v_testa
    from jsonb_array_elements(public.distinte_registro(v_company) -> 'righe') r
   where (r->>'movimento_id')::uuid = p_movimento;

  if v_testa is null then
    return jsonb_build_object('trovata', false, 'motivo', 'il movimento non è un addebito Ri.Ba. o RID');
  end if;

  select a.chiave into v_chiave
    from private.distinte_addebiti(v_company) a
   where a.movimento_id = p_movimento;

  return jsonb_build_object(
    'trovata', true,
    'testa', v_testa,
    'effetti', coalesce((
      select jsonb_agg(jsonb_build_object(
          'rata_id', r.rata_id,
          'scadenza', r.data,
          'importo', round(rf.importo, 2),
          'stato', rf.stato,
          'pagata_il', rf.pagata_il,
          'numero_rata', rf.numero,
          'fornitore', coalesce(nullif(fr.cedente_ragione_sociale, ''), s.name),
          'fattura', nullif(fr.numero_fattura, ''),
          'data_fattura', fr.data_fattura,
          'commessa', o.order_code,
          'costo', nullif(cc.name, ''))
        order by coalesce(nullif(fr.cedente_ragione_sociale, ''), s.name), rf.importo desc)
      from private.distinte_rate(v_company) r
      join public.rate_fornitori rf on rf.id = r.rata_id
      left join public.company_costs cc on cc.id = rf.company_cost_id
      left join public.suppliers s on s.id = cc.supplier_id
      left join public.orders o on o.id = cc.order_id
      left join public.fatture_ricevute fr on fr.id = coalesce(rf.fattura_ricevuta_id,
                 (select f2.id from public.fatture_ricevute f2
                   where f2.company_cost_id = cc.id order by f2.data_fattura limit 1))
     where r.riga = 'distinta' and r.chiave = v_chiave), '[]'::jsonb),
    'documenti', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', d.id, 'nome_file', d.nome_file, 'genere', d.genere,
          'via_lettura', d.via_lettura, 'importo_totale', d.importo_totale,
          'effetti', coalesce(d.effetti, 0),
          'caricato_il', d.caricato_il, 'nota', d.nota)
        order by d.caricato_il desc)
      from public.distinta_documenti d
     where d.movimento_id = p_movimento and d.rimosso_il is null), '[]'::jsonb),
    'correzioni', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', k.id, 'famiglia', k.famiglia, 'azione', k.azione,
          'importo', k.importo, 'nota', k.nota,
          'fatta_il', k.fatta_il, 'disfatta_il', k.disfatta_il)
        order by k.fatta_il desc)
      from public.distinta_correzioni k
     where k.movimento_id = p_movimento), '[]'::jsonb));
end;
$function$;
