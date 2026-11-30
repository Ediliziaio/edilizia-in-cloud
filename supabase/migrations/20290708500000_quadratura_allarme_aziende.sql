-- ════════════════════════════════════════════════════════════════════════════
-- La quadratura va a cercare il titolare, non lo aspetta (30/11/2026)
-- ════════════════════════════════════════════════════════════════════════════
-- Il 31/08 la banca ha ritirato 49.287,74 € di Ri.Ba. e nello scadenzario di
-- Impresa Vulcano ne risultavano 24.616. Il titolare l'ha scoperto da solo a
-- fine novembre, guardando l'estratto conto: tre mesi senza che nessuno
-- avvisasse nessuno. Il confronto ora esiste, ma è una pagina: bisogna andarla
-- a guardare.
--
-- Qui la quadratura prende il trattamento del credito AI finito e del backup
-- che manca: un'azienda per riga, con cosa non torna e di quanto, nel rapporto
-- del mattino; e un avviso dedicato quando una distinta nuova non quadra.
--
--   · `ops_quadratura_aziende()` — una riga per azienda che ha almeno una
--     distinta Ri.Ba. fuori soglia, con l'elenco delle distinte e gli altri
--     numeri dello scadenzario come contorno. Legge le soglie da
--     `quadratura_soglie`: quello che il titolare tara resta tarato anche
--     qui, e l'azienda che ha spento gli avvisi non compare.
--   · `ops_quadratura_allarme` + `ops_quadratura_allarme_controlla(...)` — lo
--     STATO: un allarme aperto per volta, quanti avvisi sono partiti e quando.
--     La cadenza e l'idempotenza stanno nel database, non nel codice: due
--     controlli in parallelo non mandano due email.
--
-- Perché serve meno degli allarmi dell'AI: il credito finito ferma tutto e si
-- rincorre ogni mezz'ora; qui lo scarto è un fatto contabile che non peggiora
-- da solo. Quindi un promemoria al giorno (`quadratura_promemoria_ore`), e un
-- avviso SUBITO quando l'impronta cambia — cioè quando una distinta nuova non
-- quadra. Finché le stesse distinte restano le stesse, si tace fino al
-- promemoria.
-- ════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.ops_quadratura_aziende()
RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_righe jsonb := '[]'::jsonb;
  r record;
  v_soglie jsonb;
  v_fuori record;
  v_q jsonb;
BEGIN
  -- `riba_quadratura_distinte` e `scadenzario_quadratura` chiedono il permesso
  -- sui costi dell'azienda, che nessun utente ha quando il controllo gira da
  -- solo. Qui si dichiara il service role per la durata della transazione
  -- (`true` = solo locale): questa funzione è di sola lettura e il GRANT di
  -- EXECUTE è solo del service role, quindi non apre niente a nessun altro.
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);

  FOR r IN
    SELECT c.id, c.name FROM public.companies c
     WHERE c.deleted_at IS NULL ORDER BY c.name
  LOOP
    v_soglie := public.quadratura_soglie(r.id);
    -- Spento per questa azienda: non si guarda nemmeno.
    CONTINUE WHEN NOT coalesce((v_soglie->>'attiva')::boolean, true);

    SELECT count(*)::int AS quante,
           max(abs(coalesce(d.scarto, 0))) AS scarto_massimo,
           sum(coalesce(d.importo_banca, 0)) AS banca,
           sum(coalesce(d.importo_nostro, 0)) AS nostre,
           min(d.data_distinta) AS dalla,
           jsonb_agg(jsonb_build_object(
             'data', d.data_distinta, 'banca', d.importo_banca,
             'nostre', d.importo_nostro, 'riba', d.riba_nostre,
             'scarto', d.scarto, 'scarto_pct', d.scarto_pct
           ) ORDER BY d.data_distinta) AS elenco
      INTO v_fuori
      FROM public.riba_quadratura_distinte(r.id) d
     WHERE d.riga = 'distinta'
       AND abs(coalesce(d.scarto, 0))     > coalesce((v_soglie->>'scarto_euro')::numeric, 500)
       AND abs(coalesce(d.scarto_pct, 0)) > coalesce((v_soglie->>'scarto_pct')::numeric, 1);

    CONTINUE WHEN coalesce(v_fuori.quante, 0) = 0;

    v_q := public.scadenzario_quadratura(r.id);
    v_righe := v_righe || jsonb_build_object(
      'company_id', r.id,
      'azienda', r.name,
      'distinte', v_fuori.quante,
      'scarto_massimo', v_fuori.scarto_massimo,
      'banca', v_fuori.banca,
      'nostre', v_fuori.nostre,
      'dalla', v_fuori.dalla,
      'elenco', v_fuori.elenco,
      'soglia_pct', (v_soglie->>'scarto_pct')::numeric,
      'soglia_euro', (v_soglie->>'scarto_euro')::numeric,
      -- L'impronta cambia quando cambiano le distinte che non quadrano (una
      -- nuova, una sistemata, uno scarto diverso): è il segnale per avvisare
      -- subito invece di aspettare il promemoria.
      'impronta', md5(r.id::text || coalesce(v_fuori.elenco::text, '')),
      'altro', v_q
    );
  END LOOP;

  RETURN v_righe;
END;
$function$;

REVOKE ALL ON FUNCTION public.ops_quadratura_aziende() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_quadratura_aziende() TO service_role;

COMMENT ON FUNCTION public.ops_quadratura_aziende() IS
  'Una riga per azienda con almeno una distinta Ri.Ba. fuori soglia rispetto alla banca, con le distinte, lo scarto più grosso e gli altri numeri dello scadenzario. Soglie da quadratura_soglie; le aziende che hanno spento gli avvisi non compaiono.';

CREATE TABLE IF NOT EXISTS public.ops_quadratura_allarme (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aperto_il timestamptz NOT NULL DEFAULT now(),
  -- L'elenco dell'ultimo controllo, come lo dà ops_quadratura_aziende().
  aziende jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- Le distinte che non quadravano all'ultimo avviso: se cambia, si riavvisa.
  impronta text NOT NULL DEFAULT '',
  ultima_vista timestamptz NOT NULL DEFAULT now(),
  ultima_notifica timestamptz,
  notifiche_inviate integer NOT NULL DEFAULT 0,
  chiuso_il timestamptz,
  chiuso_nota text
);

-- Un allarme aperto per volta: il secondo inserimento fallisce invece di
-- raddoppiare le email.
CREATE UNIQUE INDEX IF NOT EXISTS ops_quadratura_allarme_uno_aperto
  ON public.ops_quadratura_allarme ((chiuso_il IS NULL)) WHERE chiuso_il IS NULL;

ALTER TABLE public.ops_quadratura_allarme ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ops_quadratura_allarme FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.ops_quadratura_allarme IS
  'Lo stato dell''allarme «lo scadenzario non torna con la banca»: un allarme aperto per volta, con '
  'l''impronta delle distinte fuori soglia e quanti avvisi sono partiti. La cadenza sta qui, non nel codice.';

CREATE OR REPLACE FUNCTION public.ops_quadratura_allarme_controlla(
  p_ore_promemoria integer DEFAULT NULL,
  p_anteprima boolean DEFAULT false
) RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_aziende jsonb := public.ops_quadratura_aziende();
  v_quante integer := jsonb_array_length(v_aziende);
  v_impronta text;
  v_scarto numeric;
  v_distinte integer;
  v_ore integer;
  v_aperto public.ops_quadratura_allarme;
  v_motivo text;
BEGIN
  -- La cadenza del promemoria è un'impostazione, non una costante del codice.
  v_ore := greatest(coalesce(
    p_ore_promemoria,
    (SELECT nullif(value, '')::integer FROM public.platform_settings WHERE key = 'quadratura_promemoria_ore'),
    24), 1);

  SELECT md5(string_agg(j->>'impronta', '|' ORDER BY j->>'impronta')),
         max((j->>'scarto_massimo')::numeric),
         sum((j->>'distinte')::integer)::integer
    INTO v_impronta, v_scarto, v_distinte
    FROM jsonb_array_elements(v_aziende) j;

  -- Il lock serializza due controlli in parallelo: solo uno prende in carico l'avviso.
  SELECT * INTO v_aperto FROM public.ops_quadratura_allarme WHERE chiuso_il IS NULL FOR UPDATE;

  IF v_quante = 0 THEN
    IF v_aperto.id IS NULL THEN
      RETURN jsonb_build_object('azione', 'niente', 'aziende', 0);
    END IF;
    IF p_anteprima THEN
      RETURN jsonb_build_object('azione', 'risolto', 'anteprima', true,
                                'aperto_il', v_aperto.aperto_il, 'aziende_prima', v_aperto.aziende);
    END IF;
    UPDATE public.ops_quadratura_allarme
       SET chiuso_il = now(), chiuso_nota = 'nessuna distinta Ri.Ba. fuori soglia'
     WHERE id = v_aperto.id;
    RETURN jsonb_build_object(
      'azione', 'risolto', 'allarme', v_aperto.id, 'aperto_il', v_aperto.aperto_il,
      'ore_aperto', round(extract(epoch FROM now() - v_aperto.aperto_il) / 3600),
      'aziende_prima', v_aperto.aziende, 'avvisi_mandati', v_aperto.notifiche_inviate);
  END IF;

  -- Non c'era nessun allarme: si apre e si avvisa subito.
  IF v_aperto.id IS NULL THEN
    IF p_anteprima THEN
      RETURN jsonb_build_object('azione', 'avvisa', 'anteprima', true, 'motivo', 'primo',
                                'aziende', v_quante, 'distinte', v_distinte,
                                'scarto_massimo', v_scarto, 'elenco', v_aziende);
    END IF;
    INSERT INTO public.ops_quadratura_allarme (aziende, impronta, ultima_vista, ultima_notifica, notifiche_inviate)
    VALUES (v_aziende, v_impronta, now(), now(), 1)
    RETURNING * INTO v_aperto;
    RETURN jsonb_build_object('azione', 'avvisa', 'motivo', 'primo', 'allarme', v_aperto.id,
                              'aziende', v_quante, 'distinte', v_distinte, 'scarto_massimo', v_scarto,
                              'elenco', v_aziende, 'aperto_il', v_aperto.aperto_il, 'avviso_numero', 1);
  END IF;

  -- Allarme già aperto: l'elenco si rinfresca sempre, l'avviso solo se è
  -- cambiato qualcosa o se il promemoria è dovuto.
  IF NOT p_anteprima THEN
    UPDATE public.ops_quadratura_allarme
       SET aziende = v_aziende, ultima_vista = now() WHERE id = v_aperto.id;
  END IF;

  v_motivo := CASE
    WHEN coalesce(v_aperto.impronta, '') <> coalesce(v_impronta, '') THEN 'nuova'
    WHEN v_aperto.ultima_notifica IS NULL
      OR v_aperto.ultima_notifica <= now() - make_interval(hours => v_ore) THEN 'promemoria'
    ELSE 'aspetta' END;

  IF v_motivo = 'aspetta' THEN
    RETURN jsonb_build_object('azione', 'aspetta', 'allarme', v_aperto.id,
                              'aziende', v_quante, 'distinte', v_distinte, 'scarto_massimo', v_scarto,
                              'prossimo_avviso', v_aperto.ultima_notifica + make_interval(hours => v_ore));
  END IF;

  IF p_anteprima THEN
    RETURN jsonb_build_object('azione', 'avvisa', 'anteprima', true, 'motivo', v_motivo,
                              'aziende', v_quante, 'distinte', v_distinte,
                              'scarto_massimo', v_scarto, 'elenco', v_aziende);
  END IF;
  UPDATE public.ops_quadratura_allarme
     SET ultima_notifica = now(), notifiche_inviate = notifiche_inviate + 1, impronta = v_impronta
   WHERE id = v_aperto.id
  RETURNING * INTO v_aperto;
  RETURN jsonb_build_object('azione', 'avvisa', 'motivo', v_motivo, 'allarme', v_aperto.id,
                            'aziende', v_quante, 'distinte', v_distinte, 'scarto_massimo', v_scarto,
                            'elenco', v_aziende, 'aperto_il', v_aperto.aperto_il,
                            'avviso_numero', v_aperto.notifiche_inviate);
END;
$function$;

REVOKE ALL ON FUNCTION public.ops_quadratura_allarme_controlla(integer, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_quadratura_allarme_controlla(integer, boolean) TO service_role;

COMMENT ON FUNCTION public.ops_quadratura_allarme_controlla(integer, boolean) IS
  'Guarda quali aziende non quadrano con la banca, apre/aggiorna/chiude l''allarme e dice cosa spedire: '
  'niente | avvisa (motivo primo/nuova/promemoria) | aspetta | risolto. Con anteprima non scrive nulla.';
