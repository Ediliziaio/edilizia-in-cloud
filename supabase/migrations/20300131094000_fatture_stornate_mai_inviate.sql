-- Fatture stornate per intero e mai inviate allo SDI (28/12/2026): l'app chiedeva ancora «Restano 12 giorni per mandarla allo SDI».
--
-- fatture_stornate_non_inviate: la regola, una sola, per scheda, elenchi, commessa e Silvio.
--   non_inviata   = né la fattura né le note di credito che la stornano per intero sono partite. Vale per la fattura e per le note.
--   manca_fattura = una nota è già partita e la fattura no: l'avviso resta, e dice che manca la fattura.
-- Fuori: storno parziale, note in bozza, annullate o scartate (come documento_stornato_totale), e gli invii a mano, di cui
-- il gestionale non sa se sono stati fatti. È di sola lettura, coi permessi di chi chiama. Numeri, stati e registri non cambiano.
create or replace function public.fatture_stornate_non_inviate(p_company_id uuid, p_documenti uuid[] default null)
returns table (documento_id uuid, esito text)
language sql stable security invoker set search_path = ''
as $$
  with note as (
    select nc.id, nc.documento_correlato_id as fattura_id,
           abs(coalesce(nc.totale_da_pagare, nc.totale_documento, 0)) as importo,
           coalesce(nc.trasmissione, '') = 'manuale' or btrim(coalesce(nc.sdi_id_trasmissione, '')) like 'MAN-%' as a_mano,
           nc.stato = 'in_invio' or btrim(coalesce(nc.sdi_stato, '')) <> ''
             or btrim(coalesce(nc.sdi_id_trasmissione, '')) <> '' or nc.sdi_identificativo is not null as partita
      from public.documenti_fiscali nc
     where nc.company_id = p_company_id and nc.tipo = 'nota_credito' and nc.documento_correlato_id is not null
       and nc.deleted_at is null and nc.stato not in ('bozza', 'annullata', 'rifiutata')
       and upper(btrim(coalesce(nc.sdi_stato, ''))) <> 'NS'
       and (p_documenti is null or nc.documento_correlato_id = any (p_documenti)
            or nc.documento_correlato_id in (select x.documento_correlato_id from public.documenti_fiscali x
                                              where x.id = any (p_documenti) and x.tipo = 'nota_credito'))
  ), fatture as (
    select f.id, bool_or(n.partita) as nota_partita
      from public.documenti_fiscali f
      join note n on n.fattura_id = f.id
     where f.company_id = p_company_id and f.deleted_at is null and f.tipo <> 'nota_credito'
       and f.stato not in ('bozza', 'annullata', 'rifiutata', 'in_invio')
       and coalesce(f.trasmissione, '') <> 'manuale'
       and btrim(coalesce(f.sdi_stato, '')) = '' and btrim(coalesce(f.sdi_id_trasmissione, '')) = '' and f.sdi_identificativo is null
     group by f.id, f.totale_da_pagare, f.totale_documento
    having coalesce(f.totale_da_pagare, f.totale_documento, 0) > 0
       and sum(n.importo) >= coalesce(f.totale_da_pagare, f.totale_documento, 0) - 0.01
       and not bool_or(n.a_mano)
  )
  select f.id, case when f.nota_partita then 'manca_fattura' else 'non_inviata' end from fatture f
  union all
  select n.id, 'non_inviata' from note n join fatture f on f.id = n.fattura_id where not f.nota_partita;
$$;
revoke all on function public.fatture_stornate_non_inviate(uuid, uuid[]) from public, anon;
grant execute on function public.fatture_stornate_non_inviate(uuid, uuid[]) to authenticated, service_role;
comment on function public.fatture_stornate_non_inviate(uuid, uuid[]) is
  'Fatture mai inviate allo SDI e stornate per intero, con le loro note: non_inviata (nessuna delle due) o manca_fattura (la nota è partita). Solo avvisi e testi.';

-- Silvio: «da inviare» non le conta più e le dice a parte. Le sue copie (con e senza permessi per riga) restano uguali, col
-- resto del testo com'è in produzione: si cambia solo il pezzo che serve, e se non c'è più com'era ci si ferma.
do $m$
declare
  v_nome text; v_def text; v_nuovo text;
  v_prima constant text := $q$'da_inviare', (SELECT count(*) FROM base WHERE sdi_stato IS NULL AND COALESCE(stato, '') NOT IN ('bozza', '')),$q$;
  v_dopo constant text := $q$'da_inviare', (SELECT count(*) FROM base WHERE sdi_stato IS NULL AND COALESCE(stato, '') NOT IN ('bozza', '')
        AND id NOT IN (SELECT s.documento_id FROM public.fatture_stornate_non_inviate(p_company_id) s WHERE s.esito = 'non_inviata')),
    'stornate_mai_inviate', COALESCE((
      SELECT jsonb_agg(x) FROM (
        SELECT b.numero, b.tipo, b.cliente, b.data_emissione, b.totale_documento,
               CASE s.esito WHEN 'manca_fattura' THEN 'La nota di credito è già allo SDI, la fattura no: manca la fattura.'
                            ELSE 'Stornata per intero: né la fattura né la nota di credito sono state inviate allo SDI. Non è un sollecito.' END AS nota
          FROM public.fatture_stornate_non_inviate(p_company_id) s JOIN base b ON b.id = s.documento_id
         ORDER BY b.data_emissione DESC LIMIT 15
      ) x
    ), '[]'::jsonb),$q$;
  v_leg_prima constant text := 'non_inviata=da trasmettere';
  v_leg_dopo constant text := 'non_inviata=non ancora inviata (se è in stornate_mai_inviate non va sollecitata: riporta la sua nota)';
  v_trovate integer := 0;
begin
  -- Per contenuto, non per nome: il numero in coda alle copie cambia in un database ricostruito.
  for v_nome, v_def in
    select n.nspname || '.' || p.proname, pg_get_functiondef(p.oid)
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'private') and p.prokind = 'f'
       and position('note_credito_recenti' in p.prosrc) > 0 and position('per_stato_sdi' in p.prosrc) > 0
  loop
    v_trovate := v_trovate + 1;
    if position('fatture_stornate_non_inviate' in v_def) > 0 then continue; end if;
    v_nuovo := replace(v_def, v_prima, v_dopo);
    if v_nuovo = v_def or position(v_leg_prima in v_def) = 0 then raise exception '% è cambiata: rileggerla prima di correggerla', v_nome; end if;
    execute replace(v_nuovo, v_leg_prima, v_leg_dopo);
  end loop;
  if v_trovate = 0 then raise exception 'riepilogo SDI di Silvio non trovato'; end if;
end $m$;
