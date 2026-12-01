-- ============================================================================
-- L'indice di completezza, con la memoria di ieri (01/12/2026) — lotto 6
-- ----------------------------------------------------------------------------
-- I contatori ci sono quasi tutti — `scadenzario_quadratura`, le soglie
-- dell'azienda, la copertura bancaria del lotto 5 — ma sono sparsi, e un numero
-- che nessuno guarda ogni mattina non protegge niente. Su Impresa Vulcano un
-- buco da 151.036,59 € è cresciuto per OTTO MESI: nessuno dei contatori era
-- sbagliato, nessuno li guardava.
--
-- Qui diventano una riga per azienda nel rapporto del mattino, con la parte che
-- conta davvero: **l'andamento**. Un buco fermo è un lavoro arretrato; un buco
-- che cresce è un guasto. Senza memoria non c'è andamento, quindi la misura di
-- ogni giorno si conserva — una riga per azienda per giorno, in
-- `ops_completezza_storico` — e ogni misura si confronta con l'ultima
-- precedente.
--
-- Tre scelte, e il motivo:
--
--  1. **Si misurano tutte le aziende con attività, si riportano solo quelle che
--     hanno qualcosa aperto.** Lo storico deve avere la riga anche del giorno
--     in cui tutto era a posto, altrimenti domani «da 0 a 12» non si vede.
--  2. **`euro` non somma lo scarto massimo delle distinte.** È un massimo, non
--     una somma: sommarlo a dei totali darebbe un numero che non vuol dire
--     niente. Lo scarto resta una voce a sé.
--  3. **Gli addebiti Ri.Ba./RID dietro cui non c'è nessuna rata hanno una voce
--     loro, detta sempre, e fuori dal totale.** Sono il silenzio peggiore: la
--     banca ha pagato un effetto che in piattaforma non esiste. Fuori dal
--     totale perché, quando il movimento è `pending`, gli stessi euro sono già
--     contati fra le uscite senza documento, e un totale che li conta due
--     volte non è «da spiegare», è gonfiato. Aggiunta il 01/12/2026 dopo
--     l'addebito del 07/09 su Vulcano (14.623,73 €) che non compariva da
--     nessuna parte (vedi `20290717170000`).
--  4. **I mesi che la banca non copre stanno fuori dal totale.** Non sono cose
--     da sistemare: sono la cecità del controllo. Un mese non si somma a una
--     fattura, e `aperti`/`euro` restano numeri di documenti; i mesi scoperti
--     hanno un campo loro, e una riga che viene detta sempre (un controllo che
--     non può guardare deve dirlo).
--
-- Chiusa al solo service role: dice i nomi delle aziende e i loro importi.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.ops_completezza_storico (
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  -- Un giorno, una misura: due controlli in parallelo non creano due storie.
  giorno date NOT NULL,
  aperti integer NOT NULL DEFAULT 0,
  euro numeric NOT NULL DEFAULT 0,
  -- Fuori da `aperti`: i mesi in cui la banca non porta niente.
  mesi_scoperti integer NOT NULL DEFAULT 0,
  voci jsonb NOT NULL DEFAULT '{}'::jsonb,
  misurato_il timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, giorno)
);

-- `CREATE TABLE IF NOT EXISTS` su una tabella che c'è già non fa niente e non
-- lo dice: la colonna si aggiunge a parte.
ALTER TABLE public.ops_completezza_storico
  ADD COLUMN IF NOT EXISTS mesi_scoperti integer NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.ops_completezza_storico.mesi_scoperti IS
  'I mesi in cui la banca non porta nessun movimento: fuori da `aperti`, perché sono la cecità del controllo e non cose da sistemare.';

COMMENT ON TABLE public.ops_completezza_storico IS
  'La misura della completezza di ogni azienda, una riga al giorno. Serve solo a dire se un buco cresce o resta fermo: senza memoria non c''è andamento. La scrive ops_completezza_aziende(); nessuno la legge dal browser.';

ALTER TABLE public.ops_completezza_storico ENABLE ROW LEVEL SECURITY;
-- Nessuna policy: ci arriva solo il service role, che la RLS non guarda.
REVOKE ALL ON TABLE public.ops_completezza_storico FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.ops_completezza_storico TO service_role;

CREATE INDEX IF NOT EXISTS ops_completezza_storico_giorno_idx
  ON public.ops_completezza_storico (company_id, giorno DESC);

CREATE OR REPLACE FUNCTION public.ops_completezza_aziende(p_registra boolean DEFAULT true)
RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_righe jsonb := '[]'::jsonb;
  r record;
  v_oggi date := (now() at time zone 'Europe/Rome')::date;
  v_q jsonb;
  v_soglie jsonb;
  v_copertura jsonb;
  v_scarti record;
  v_buio record;
  v_voci jsonb;
  v_aperti integer;
  v_euro numeric;
  v_mesi integer;
  v_senza_rate integer;
  v_ieri record;
BEGIN
  IF NOT public.ai_is_service_role() THEN
    RAISE EXCEPTION 'L''indice di completezza lo legge solo il controllo di piattaforma' USING errcode = '42501';
  END IF;

  -- `scadenzario_quadratura`, `riba_quadratura_distinte` e `banca_copertura`
  -- chiedono il permesso sui costi dell'azienda, che nessun utente ha quando il
  -- controllo gira da solo. Si dichiara il service role per la sola durata
  -- della transazione (`true` = locale), come fa ops_quadratura_aziende.
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);

  FOR r IN
    SELECT c.id, c.name
      FROM public.companies c
     WHERE c.deleted_at IS NULL
       -- Un'azienda senza nemmeno una fattura o una rata non ha niente da
       -- confrontare: misurarla vorrebbe dire inventarle un problema.
       AND (EXISTS (SELECT 1 FROM public.fatture_ricevute f WHERE f.company_id = c.id)
         OR EXISTS (SELECT 1 FROM public.rate_fornitori x WHERE x.company_id = c.id))
     ORDER BY c.name
  LOOP
    v_q := public.scadenzario_quadratura(r.id);
    v_soglie := public.quadratura_soglie(r.id);
    v_copertura := public.banca_copertura(r.id) - 'elenco';

    -- Le distinte fuori dalla soglia che l'azienda si è tarata, non il >1 €
    -- della striscia nella pagina: è la stessa misura dell'avviso.
    SELECT count(*)::int AS quante, coalesce(max(abs(coalesce(d.scarto, 0))), 0) AS massimo
      INTO v_scarti
      FROM public.riba_quadratura_distinte(r.id) d
     WHERE d.riga = 'distinta'
       AND abs(coalesce(d.scarto, 0))     > coalesce((v_soglie->>'scarto_euro')::numeric, 500)
       AND abs(coalesce(d.scarto_pct, 0)) > coalesce((v_soglie->>'scarto_pct')::numeric, 1);

    -- Gli addebiti Ri.Ba./RID per cui non risulta NIENTE: la banca ha ritirato
    -- e dietro non c'è nessuna rata. Non è «una distinta che non quadra», è un
    -- pagamento di cui non si sa niente, e si conta anche quando il movimento
    -- è già segnato riconciliato — è così che i 14.623,73 € del 07/09 erano
    -- invisibili da entrambe le parti.
    -- Si porta anche il PIÙ GROSSO e lo spacchetto Ri.Ba./RID: su Vulcano i
    -- diciotto addebiti al buio fanno 23.337,45 € in tutto, e il totale da solo
    -- seppellirebbe la Ri.Ba. da 14.623,73 € che è il problema vero. Diciassette
    -- sono RID piccoli (leasing, utenze che nessuno registra), uno è una
    -- distinta Ri.Ba. che non risulta da nessuna parte: non sono la stessa cosa.
    SELECT count(*)::int AS quante,
           coalesce(sum(coalesce(d.importo_banca, 0)), 0) AS euro,
           coalesce(max(coalesce(d.importo_banca, 0)), 0) AS massimo,
           count(*) FILTER (WHERE d.strumento = 'riba')::int AS riba,
           count(*) FILTER (WHERE d.strumento = 'rid')::int AS rid
      INTO v_buio
      FROM public.riba_quadratura_distinte(r.id) d
     WHERE d.riga = 'distinta' AND coalesce(d.riba_nostre, 0) = 0;

    v_voci := jsonb_build_object(
      'addebiti_senza_rate', jsonb_build_object(
        'quante', coalesce(v_buio.quante, 0), 'importo', coalesce(v_buio.euro, 0),
        'massimo', coalesce(v_buio.massimo, 0),
        'riba', coalesce(v_buio.riba, 0), 'rid', coalesce(v_buio.rid, 0)),
      'uscite_banca_senza_documento', v_q->'uscite_banca_non_abbinate',
      'distinte_non_abbinate',        v_q->'distinte_non_riconciliate',
      'rid_non_abbinati',             v_q->'rid_non_abbinati',
      'distinte_con_scarto', jsonb_build_object(
        'quante', coalesce(v_scarti.quante, 0), 'scarto_massimo', coalesce(v_scarti.massimo, 0)),
      'fatture_non_registrate',       v_q->'fatture_non_registrate',
      'rate_senza_data',              v_q->'rate_senza_data',
      'note_credito_scollegate',      v_q->'note_credito_scollegate',
      'mesi_senza_copertura', jsonb_build_object(
        'quante', coalesce((v_copertura->>'mesi_scoperti')::int, 0),
        'periodi', coalesce(v_copertura->'periodi', '[]'::jsonb))
    );

    v_mesi := coalesce((v_copertura->>'mesi_scoperti')::int, 0);
    v_senza_rate := coalesce(v_buio.quante, 0);

    -- `aperti` ed `euro` contano documenti: i mesi scoperti restano fuori (un
    -- mese non si somma a una fattura) e lo scarto massimo nemmeno, perché è
    -- un massimo e non una somma.
    SELECT coalesce(sum(coalesce((v->>'quante')::int, 0)), 0),
           coalesce(sum(coalesce((v->>'importo')::numeric, 0)), 0)
      INTO v_aperti, v_euro
      FROM jsonb_each(v_voci) AS e(k, v)
     WHERE e.k NOT IN ('mesi_senza_copertura', 'addebiti_senza_rate');

    IF p_registra THEN
      INSERT INTO public.ops_completezza_storico AS s
             (company_id, giorno, aperti, euro, mesi_scoperti, voci, misurato_il)
      VALUES (r.id, v_oggi, v_aperti, v_euro, v_mesi, v_voci, now())
      ON CONFLICT (company_id, giorno) DO UPDATE
        SET aperti = excluded.aperti, euro = excluded.euro,
            mesi_scoperti = excluded.mesi_scoperti,
            voci = excluded.voci, misurato_il = excluded.misurato_il;
    END IF;

    -- Niente aperto, banca che copre tutto e nessun addebito al buio: la riga
    -- nello storico c'è (serve a domani), nel rapporto no.
    CONTINUE WHEN v_aperti = 0 AND v_mesi = 0 AND v_senza_rate = 0;

    -- L'ultima misura PRIMA di oggi: di norma ieri, ma se il controllo non ha
    -- girato per un giorno si confronta con quella che c'è, dicendo quando.
    SELECT h.giorno, h.aperti, h.euro, h.mesi_scoperti, h.voci INTO v_ieri
      FROM public.ops_completezza_storico h
     WHERE h.company_id = r.id AND h.giorno < v_oggi
     ORDER BY h.giorno DESC LIMIT 1;

    v_righe := v_righe || jsonb_build_object(
      'company_id', r.id,
      'azienda', r.name,
      'giorno', v_oggi,
      'aperti', v_aperti,
      'euro', v_euro,
      'mesi_scoperti', v_mesi,
      'addebiti_senza_rate', v_senza_rate,
      'voci', v_voci,
      'copertura', v_copertura,
      'avvisi_spenti', NOT coalesce((v_soglie->>'attiva')::boolean, true),
      'ieri', CASE WHEN v_ieri.giorno IS NULL THEN NULL ELSE jsonb_build_object(
        'giorno', v_ieri.giorno, 'aperti', v_ieri.aperti, 'euro', v_ieri.euro,
        'mesi_scoperti', v_ieri.mesi_scoperti, 'voci', v_ieri.voci) END
    );
  END LOOP;

  IF p_registra THEN
    -- Più di un anno di storia non serve a nessuno.
    DELETE FROM public.ops_completezza_storico WHERE giorno < v_oggi - 400;
  END IF;

  RETURN v_righe;
END;
$function$;

REVOKE ALL ON FUNCTION public.ops_completezza_aziende(boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_completezza_aziende(boolean) TO service_role;

COMMENT ON FUNCTION public.ops_completezza_aziende(boolean) IS
  'L''indice di completezza per azienda e le sue sette parti (addebiti Ri.Ba./RID dietro cui non c''è nessuna rata, uscite di banca senza documento, Ri.Ba. e RID senza distinta, distinte con scarto oltre la soglia dell''azienda, fatture ricevute senza costo, rate senza scadenza, note di credito scollegate, mesi senza copertura bancaria), con la misura precedente per l''andamento. `aperti` ed `euro` contano documenti; i mesi senza copertura e gli addebiti senza rate stanno in campi a sé, perché sono la cecità del controllo e non cose da sistemare. Misura tutte le aziende con attività e le registra in ops_completezza_storico; restituisce solo quelle con qualcosa aperto. Con p_registra=false non scrive niente (anteprima).';

NOTIFY pgrst, 'reload schema';
