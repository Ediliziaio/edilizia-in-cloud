-- ============================================================================
-- Una decisione presa sul residuo si deve poter riconoscere (07/12/2026)
-- ----------------------------------------------------------------------------
-- Il giro guidato sulla differenza scrive la decisione in `distinta_correzioni`
-- senza una rata: `accetta_senza_modifica` è la sola azione che non ne pretende
-- una, e `rata_id` resta nullo. Ma la pagina non poteva distinguere quella
-- decisione dalle altre correzioni: `distinta_dettaglio_registro` non dava
-- `rata_id`, e il giro avrebbe continuato a chiedere «questi 242 € cosa sono?»
-- a chi aveva appena risposto.
--
-- Qui la funzione aggiunge due campi a ogni correzione: `rata_id` e
-- `sul_residuo` (nessuna rata e azione `accetta_senza_modifica`). Niente altro
-- cambia: stessa firma, stessi permessi, stesso corpo per il resto.
-- ============================================================================

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION public.distinta_dettaglio_registro(p_movimento uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    -- Chi ha corretto, non solo quando (07/12/2026): `fatta_da` c'era da
    -- sempre e non arrivava alla pagina. Il nome si compone dal profilo e,
    -- se non c'è un nome, resta l'email: meglio un indirizzo che «qualcuno».
    -- `sul_residuo` distingue la decisione presa sulla differenza della
    -- distinta (nessuna rata) dalle correzioni di una singola rata.
    'correzioni', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', k.id, 'famiglia', k.famiglia, 'azione', k.azione,
          'importo', k.importo, 'nota', k.nota,
          'rata_id', k.rata_id,
          'sul_residuo', (k.rata_id is null and k.azione = 'accetta_senza_modifica'),
          'fatta_il', k.fatta_il, 'disfatta_il', k.disfatta_il,
          'fatta_da_nome', nullif(btrim(coalesce(pf.first_name, '') || ' ' || coalesce(pf.last_name, '')), ''),
          'fatta_da_email', pf.email,
          'disfatta_da_nome', nullif(btrim(coalesce(pd.first_name, '') || ' ' || coalesce(pd.last_name, '')), ''),
          'disfatta_da_email', pd.email)
        order by k.fatta_il desc)
      from public.distinta_correzioni k
      left join public.profiles pf on pf.id = k.fatta_da
      left join public.profiles pd on pd.id = k.disfatta_da
     where k.movimento_id = p_movimento), '[]'::jsonb));
end;
$function$;

NOTIFY pgrst, 'reload schema';
