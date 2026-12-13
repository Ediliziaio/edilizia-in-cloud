-- ============================================================================
-- Il giro inverso: dalla rata alla distinta (07/12/2026)
-- ----------------------------------------------------------------------------
-- Il registro va dalla distinta alle rate. Il telefono fa il giro opposto: il
-- fornitore non chiama dicendo «la distinta del 30 settembre», chiama dicendo
-- «la fattura 838». Oggi da una rata pagata non si risale all'addebito che
-- l'ha portata via, e il legame c'è già: `private.distinte_rate` dà la chiave
-- della distinta per ogni rata, `private.distinte_addebiti` dà il movimento di
-- quella chiave. Mancava solo qualcosa che li unisse e li esponesse.
--
-- Due funzioni, nessuna logica nuova: la finestra di ritiro (sette giorni
-- dalla scadenza) e l'accoppiamento dei RID per importo unico restano quelli
-- della quadratura, così la risposta non contraddice il registro.
--
--   · `distinte_delle_rate(azienda, rate[])`  → per ogni rata, la sua distinta
--   · `distinte_dei_movimenti(azienda, movimenti[])` → quali di questi
--     movimenti bancari SONO una distinta (serve al dettaglio di una scadenza:
--     il movimento abbinato c'è già, ma non dice di essere una distinta).
--
-- Entrambe passano dal permesso del registro — `puo_vedere_costi` — e tornano
-- un oggetto vuoto a chi non ce l'ha, non un errore: chi non vede i costi non
-- deve nemmeno sapere che la domanda esiste.
-- ============================================================================

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

create or replace function public.distinte_delle_rate(p_company uuid, p_rate uuid[])
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with permesso as (
    select public.ai_is_service_role()
        or public.has_role(auth.uid(), 'super_admin'::public.app_role)
        or public.puo_vedere_costi(p_company) as puo
  ), trovate as (
    select r.rata_id, a.movimento_id, a.data_addebito, a.strumento, a.importo_banca, a.causale
      from private.distinte_rate(p_company) r
      join private.distinte_addebiti(p_company) a on a.chiave = r.chiave
     cross join permesso
     where permesso.puo
       and r.riga = 'distinta'
       and r.rata_id = any(coalesce(p_rate, '{}'::uuid[]))
  )
  select coalesce(jsonb_object_agg(t.rata_id::text, jsonb_build_object(
           'movimento_id', t.movimento_id,
           'data', t.data_addebito,
           'strumento', t.strumento,
           'importo_banca', t.importo_banca,
           'causale', t.causale
         )), '{}'::jsonb)
    from trovate t;
$function$;

create or replace function public.distinte_dei_movimenti(p_company uuid, p_movimenti uuid[])
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with permesso as (
    select public.ai_is_service_role()
        or public.has_role(auth.uid(), 'super_admin'::public.app_role)
        or public.puo_vedere_costi(p_company) as puo
  ), trovate as (
    select q.movimento_id, q.data_distinta, q.strumento, q.importo_banca, q.riba_nostre, q.scarto
      from public.riba_quadratura_distinte(p_company) q
     cross join permesso
     where permesso.puo
       and q.riga = 'distinta'
       and q.movimento_id = any(coalesce(p_movimenti, '{}'::uuid[]))
  )
  select coalesce(jsonb_object_agg(t.movimento_id::text, jsonb_build_object(
           'data', t.data_distinta,
           'strumento', t.strumento,
           'importo_banca', t.importo_banca,
           'riba_nostre', t.riba_nostre,
           'scarto', t.scarto
         )), '{}'::jsonb)
    from trovate t;
$function$;

revoke all on function public.distinte_delle_rate(uuid, uuid[]) from public, anon;
revoke all on function public.distinte_dei_movimenti(uuid, uuid[]) from public, anon;
grant execute on function public.distinte_delle_rate(uuid, uuid[]) to authenticated, service_role;
grant execute on function public.distinte_dei_movimenti(uuid, uuid[]) to authenticated, service_role;

comment on function public.distinte_delle_rate(uuid, uuid[]) is
  'Per ogni rata fornitore Ri.Ba./RID, la distinta in cui è uscita (movimento, data, strumento). Il giro inverso del registro: il fornitore chiama citando la fattura, non la distinta. Oggetto vuoto a chi non può vedere i costi.';
comment on function public.distinte_dei_movimenti(uuid, uuid[]) is
  'Dice quali dei movimenti bancari passati sono una distinta Ri.Ba./RID, con data, importo e scarto. Serve al dettaglio di una scadenza, che conosce il movimento abbinato ma non sa che è una distinta.';

NOTIFY pgrst, 'reload schema';
