-- L12, la parte che regge — Percentuale provvisoria e definitiva, col conguaglio
-- (30/11/2026)
--
-- Questo NON è il L12 del piano. Il piano chiedeva di applicare il pro-rata alla sola
-- IVA degli acquisti a utilizzo promiscuo: la verifica su fonte primaria dice il
-- contrario, e il motore resta com'è. La ragione è in
-- docs/iva-split-payment-pro-rata-20261130.md §2, e in breve:
--   circ. 328/E/1997 §3.3    «da applicare a TUTTA l'imposta a monte e non soltanto a
--                            quella relativa a beni e servizi ad uso promiscuo»; i
--                            soggetti misti «non devono procedere ad alcuna
--                            distinzione degli acquisti»
--   circ. 328/E/1997 §3.3.1  «applicata a tutti gli acquisti»
--   AdE risposta 2/2021      «a tutta l'imposta assolta a monte sugli acquisti»
--
-- Quello che si applica qui è il **secondo periodo dell'art. 19 c. 5 DPR 633/72**, che
-- è testo di legge e non prassi (dal 1° gennaio 2027: art. 56 c. 5 del Testo unico
-- IVA, D.Lgs. 19 gennaio 2026 n. 10, dove il periodo è riprodotto parola per parola):
--
--   «Nel corso dell'anno la detrazione è provvisoriamente operata con l'applicazione
--    della percentuale di detrazione dell'anno precedente, salvo conguaglio alla fine
--    dell'anno. I soggetti che iniziano l'attività operano la detrazione in base ad una
--    percentuale di detrazione determinata presuntivamente, salvo conguaglio alla fine
--    dell'anno.»
--
-- Fino a oggi la tabella aveva un campo solo, `pro_rata_percentuale`, e nessuno sapeva
-- se dentro ci fosse la provvisoria o la definitiva. Da qui sono due:
--   · `pro_rata_percentuale`            quella APPLICATA nelle liquidazioni dell'anno
--   · `pro_rata_definitivo_percentuale` quella DEFINITIVA dell'anno, da dichiarazione
-- La definitiva non entra nelle liquidazioni dell'anno a cui si riferisce: serve a
-- proporre la provvisoria dell'anno dopo e a calcolare il conguaglio.
--
-- Il conguaglio si indica nella dichiarazione IVA annuale (righi VF34/VF37), non nella
-- comunicazione liquidazioni periodiche: il prodotto produce il numero e lo dice, non
-- lo mette in un rigo. E non va confuso con la rettifica per variazione del pro-rata
-- dell'art. 19-bis2 c. 4, che è l'istituto pluriennale sui beni ammortizzabili (L13).
--
-- Il terzo periodo — la percentuale «determinata presuntivamente» di chi inizia
-- l'attività — NON è automatizzato: chi la determina, e con quale criterio, è una
-- domanda aperta al commercialista (§4 della relazione). Qui chi inizia l'attività
-- compila a mano `pro_rata_percentuale`, come prima, e nessuna proposta gli arriva da
-- un anno precedente che non esiste.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- ───────────────────────────────────────────────────────────────────────────────
-- 1. Due campi invece di uno
-- ───────────────────────────────────────────────────────────────────────────────

alter table public.fiscalita_impostazioni_iva
  add column if not exists pro_rata_definitivo_percentuale numeric(5,2);

alter table public.fiscalita_impostazioni_iva
  drop constraint if exists fiscalita_impostazioni_iva_pro_rata_definitivo_check;
alter table public.fiscalita_impostazioni_iva
  add constraint fiscalita_impostazioni_iva_pro_rata_definitivo_check
  check (pro_rata_definitivo_percentuale is null
         or pro_rata_definitivo_percentuale between 0 and 100);

comment on column public.fiscalita_impostazioni_iva.pro_rata_percentuale is
  'Percentuale di pro-rata APPLICATA nelle liquidazioni dell''anno (provvisoria, art. 19 c. 5 secondo periodo DPR 633/72). Vuota = nessun pro-rata, salvo che l''anno precedente abbia una definitiva, che allora si applica in via provvisoria.';
comment on column public.fiscalita_impostazioni_iva.pro_rata_definitivo_percentuale is
  'Percentuale DEFINITIVA dell''anno, quella della dichiarazione IVA annuale (art. 19-bis). Non entra nelle liquidazioni dell''anno a cui si riferisce: propone la provvisoria dell''anno dopo e determina il conguaglio (iva_pro_rata_conguaglio).';

-- Il GRANT di questa tabella è PER COLONNA: senza queste due righe la colonna nuova
-- non si scrive dal browser, e la pagina salverebbe «senza errori» lasciandola com'era.
grant insert (pro_rata_definitivo_percentuale),
      update (pro_rata_definitivo_percentuale)
  on public.fiscalita_impostazioni_iva to authenticated;

-- ───────────────────────────────────────────────────────────────────────────────
-- 2. Quale percentuale si applica, e da dove viene
-- ───────────────────────────────────────────────────────────────────────────────
-- SECURITY INVOKER: dentro il motore (SECURITY DEFINER) legge la riga, da fuori la
-- legge chi ha accesso all'azienda. Nessuna superficie nuova.

create or replace function public.iva_pro_rata(p_company uuid, p_anno integer)
returns jsonb language sql stable set search_path to 'public' as $function$
  with a as (
    select pro_rata_percentuale as p, pro_rata_definitivo_percentuale as d
      from public.fiscalita_impostazioni_iva
     where company_id = p_company and anno = p_anno
  ), prec as (
    select pro_rata_definitivo_percentuale as d
      from public.fiscalita_impostazioni_iva
     where company_id = p_company and anno = p_anno - 1
  )
  select jsonb_build_object(
    'anno', p_anno,
    -- Vince la provvisoria scritta sull'anno; se manca, la definitiva dell'anno
    -- precedente, che è ciò che la norma chiede di applicare in corso d'anno.
    'percentuale', coalesce((select p from a), (select d from prec)),
    'fonte', case
      when (select p from a) is not null then 'anno'
      when (select d from prec) is not null then 'definitiva_anno_precedente'
      end,
    'definitiva_anno', (select d from a),
    'proposta_anno_precedente', (select d from prec));
$function$;

comment on function public.iva_pro_rata(uuid, integer) is
  'La percentuale di pro-rata da applicare nelle liquidazioni dell''anno e la sua provenienza: quella scritta sull''anno, oppure la definitiva dell''anno precedente (percentuale provvisoria, art. 19 c. 5 secondo periodo DPR 633/72). NULL = nessun pro-rata.';

revoke all on function public.iva_pro_rata(uuid, integer) from public, anon;
grant execute on function public.iva_pro_rata(uuid, integer) to authenticated, service_role;

-- ───────────────────────────────────────────────────────────────────────────────
-- 3. Il motore dei righi: la percentuale la decide `iva_pro_rata`
-- ───────────────────────────────────────────────────────────────────────────────
-- Sostituzione testuale sul corpo di produzione, con la guardia che ferma la
-- migrazione se un punto non è più quello atteso.
--
-- La BASE non cambia: il pro-rata moltiplica il VP5 intero, come prima e come la
-- prassi ufficiale chiede. Cambia solo da dove viene la percentuale, e che l'avviso
-- dice quale percentuale è e da dove arriva — perché una percentuale applicata senza
-- che nessuno sappia se è provvisoria o definitiva è il modo in cui un conguaglio si
-- dimentica.

DO $righi$
DECLARE
  d text := pg_get_functiondef('public.liquidazione_iva_righi(uuid,integer,integer,jsonb)'::regprocedure);
  n text;
  coppie text[][] := ARRAY[
    -- Le due variabili nuove.
    ARRAY[E'  v_debito_riportabile numeric := 0; v_credito_riportabile numeric := 0;\n'
          || E'  m jsonb := coalesce(p_manuali, ''{}''::jsonb);',
          E'  v_debito_riportabile numeric := 0; v_credito_riportabile numeric := 0;\n'
          || E'  v_prorata jsonb; v_prorata_pct numeric;\n'
          || E'  m jsonb := coalesce(p_manuali, ''{}''::jsonb);'],
    -- La lettura, prima dell'anteprima che la usa.
    ARRAY[E'  -- Stima dalle fatture (24/11/2026)',
          E'  -- La percentuale applicabile: quella scritta sull''anno o, se manca, la\n'
          || E'  -- definitiva dell''anno precedente (art. 19 c. 5, secondo periodo).\n'
          || E'  v_prorata := public.iva_pro_rata(p_company, p_anno);\n'
          || E'  v_prorata_pct := (v_prorata ->> ''percentuale'')::numeric;\n\n'
          || E'  -- Stima dalle fatture (24/11/2026)'],
    -- L'anteprima.
    ARRAY[E'    ''vp5'', CASE WHEN imp.pro_rata_percentuale IS NOT NULL\n'
          || E'                THEN round(coalesce((b #>> ''{lipe,vp5}'')::numeric, 0) * imp.pro_rata_percentuale / 100, 2)\n'
          || E'                ELSE coalesce((b #>> ''{lipe,vp5}'')::numeric, 0) END,',
          E'    ''vp5'', CASE WHEN v_prorata_pct IS NOT NULL\n'
          || E'                THEN round(coalesce((b #>> ''{lipe,vp5}'')::numeric, 0) * v_prorata_pct / 100, 2)\n'
          || E'                ELSE coalesce((b #>> ''{lipe,vp5}'')::numeric, 0) END,'],
    -- Il calcolo e l'avviso.
    ARRAY[E'  IF NOT v_totali_registro AND imp.pro_rata_percentuale IS NOT NULL THEN\n'
          || E'    vp5 := round(vp5 * imp.pro_rata_percentuale / 100, 2);\n'
          || E'    v_avvisi := v_avvisi || to_jsonb(format(''IVA detratta ridotta al %s%% di pro-rata.'', imp.pro_rata_percentuale));\n'
          || E'  END IF;',
          -- Il pro-rata dell'art. 19 c. 5 è un criterio forfettario: si applica a tutta
          -- l'imposta a monte, non ai soli acquisti promiscui (circ. 328/E/1997 §3.3 e
          -- §3.3.1, AdE risposta 2/2021). L'indetraibilità per oggetto è già stata
          -- tolta dal motore, quindi un acquisto detraibile al 40% con pro-rata al 60%
          -- si detrae al 24%: è il prodotto delle due percentuali, come i righi VF21,
          -- VF27 e VF37 del modello IVA.
          E'  IF NOT v_totali_registro AND v_prorata_pct IS NOT NULL THEN\n'
          || E'    vp5 := round(vp5 * v_prorata_pct / 100, 2);\n'
          || E'    v_avvisi := v_avvisi || to_jsonb(format(\n'
          || E'      ''IVA detratta ridotta al %s%% di pro-rata (art. 19 c. 5 DPR 633/72): la percentuale si applica a tutta l''''IVA degli acquisti del periodo.'',\n'
          || E'      trim_scale(v_prorata_pct)));\n'
          || E'    IF v_prorata ->> ''fonte'' = ''definitiva_anno_precedente'' THEN\n'
          || E'      v_avvisi := v_avvisi || to_jsonb(format(\n'
          || E'        ''È la percentuale definitiva del %s, applicata in via provvisoria: il conguaglio si fa nella dichiarazione annuale.'',\n'
          || E'        p_anno - 1));\n'
          || E'    ELSIF imp.pro_rata_definitivo_percentuale IS NOT NULL\n'
          || E'          AND imp.pro_rata_definitivo_percentuale <> v_prorata_pct THEN\n'
          || E'      v_avvisi := v_avvisi || to_jsonb(format(\n'
          || E'        ''La percentuale definitiva dell''''anno è %s%%: a fine anno il conguaglio è dovuto.'',\n'
          || E'        trim_scale(imp.pro_rata_definitivo_percentuale)));\n'
          || E'    END IF;\n'
          || E'  END IF;'],
    -- E l'uscita lo dice, così la scheda non deve indovinare.
    ARRAY[E'    ''escluso'', b -> ''escluso'',',
          E'    ''escluso'', b -> ''escluso'',\n'
          || E'    ''pro_rata'', v_prorata || jsonb_build_object(\n'
          || E'      ''applicato'', NOT v_totali_registro AND v_prorata_pct IS NOT NULL),']
  ];
  i integer;
BEGIN
  IF to_regprocedure('public.iva_pro_rata(uuid,integer)') IS NULL THEN
    RAISE EXCEPTION 'manca public.iva_pro_rata: è creata in testa a questa stessa migrazione';
  END IF;
  -- Già applicata: la migrazione si rigioca senza fare niente.
  IF position('v_prorata_pct' in d) > 0 THEN
    RETURN;
  END IF;
  n := d;
  FOR i IN 1 .. array_length(coppie, 1) LOOP
    IF position(coppie[i][1] in n) = 0 THEN
      RAISE EXCEPTION 'liquidazione_iva_righi: il punto % non è più quello atteso. Rileggere la funzione prima di sostituire.', i;
    END IF;
    n := replace(n, coppie[i][1], coppie[i][2]);
  END LOOP;
  EXECUTE n;
END $righi$;

-- ───────────────────────────────────────────────────────────────────────────────
-- 4. Il conguaglio di fine anno
-- ───────────────────────────────────────────────────────────────────────────────
--
-- Differenza fra quello che si è detratto applicando la provvisoria, periodo per
-- periodo, e quello che si sarebbe detratto con la definitiva sull'IVA dell'anno.
-- Si somma periodo per periodo perché è così che l'arrotondamento è andato davvero:
-- `round` su dodici mesi non dà lo stesso numero di un `round` sull'anno.
--
-- Chiama il motore una volta per periodo: è un calcolo annuale, su richiesta, non
-- qualcosa che gira a ogni apertura di pagina.

create or replace function public.iva_pro_rata_conguaglio(p_company uuid, p_anno integer)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
DECLARE
  imp public.fiscalita_impostazioni_iva;
  v_prorata jsonb; v_applicata numeric; v_definitiva numeric;
  v_mensile boolean; v_max int; i int;
  b jsonb; v_vp5 numeric := 0; v_detratto numeric := 0; v_periodi jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL OR public.user_can_access_company(p_company) IS NOT TRUE
     OR NOT (public.e_amministratore_di(p_company) OR public.has_role(auth.uid(), 'super_admin')
             OR public.user_can_write_accountant_company(p_company)) THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO imp FROM public.fiscalita_impostazioni_iva WHERE company_id = p_company AND anno = p_anno;
  IF imp.company_id IS NULL OR imp.periodicita IS NULL THEN
    RETURN jsonb_build_object('calcolabile', false, 'anno', p_anno,
      'motivo', 'Compila le Impostazioni IVA dell''anno.');
  END IF;

  v_prorata := public.iva_pro_rata(p_company, p_anno);
  v_applicata := (v_prorata ->> 'percentuale')::numeric;
  v_definitiva := imp.pro_rata_definitivo_percentuale;

  IF v_applicata IS NULL AND v_definitiva IS NULL THEN
    RETURN jsonb_build_object('calcolabile', false, 'anno', p_anno,
      'motivo', 'L''azienda non applica il pro-rata in questo anno: nessun conguaglio.');
  END IF;
  IF v_definitiva IS NULL THEN
    RETURN jsonb_build_object('calcolabile', false, 'anno', p_anno,
      'percentuale_applicata', v_applicata,
      'motivo', 'Indica la percentuale di pro-rata definitiva dell''anno, quella della dichiarazione IVA annuale.');
  END IF;

  v_mensile := imp.periodicita = 'mensile';
  v_max := CASE WHEN v_mensile THEN 12 ELSE 4 END;
  FOR i IN 1..v_max LOOP
    b := public.liquidazione_iva_periodo(p_company,
           CASE WHEN v_mensile THEN 'mensile' ELSE 'trimestrale' END, p_anno,
           CASE WHEN v_mensile THEN i END, CASE WHEN v_mensile THEN NULL ELSE i END);
    v_vp5 := v_vp5 + coalesce((b #>> '{lipe,vp5}')::numeric, 0);
    -- Quello che si è detratto davvero, con l'arrotondamento del periodo.
    v_detratto := v_detratto + round(coalesce((b #>> '{lipe,vp5}')::numeric, 0)
                                     * coalesce(v_applicata, 100) / 100, 2);
    v_periodi := v_periodi || jsonb_build_array(jsonb_build_object(
      'periodo', i, 'vp5', round(coalesce((b #>> '{lipe,vp5}')::numeric, 0), 2)));
  END LOOP;

  RETURN jsonb_build_object(
    'calcolabile', true, 'anno', p_anno, 'periodicita', imp.periodicita,
    'percentuale_applicata', v_applicata,
    'percentuale_definitiva', v_definitiva,
    'iva_acquisti_anno', round(v_vp5, 2),
    'detratto_con_provvisoria', round(v_detratto, 2),
    'detraibile_con_definitiva', round(v_vp5 * v_definitiva / 100, 2),
    -- Positivo: si è detratto meno del dovuto, c'è un recupero.
    -- Negativo: si è detratto di più, va restituito.
    'conguaglio', round(v_vp5 * v_definitiva / 100, 2) - round(v_detratto, 2),
    'periodi', v_periodi,
    'nota', 'Il conguaglio del pro-rata si indica nella dichiarazione IVA annuale (righi VF34 e VF37), non nella comunicazione liquidazioni periodiche. Non è la rettifica della detrazione dell''art. 19-bis2 c. 4, che riguarda i beni ammortizzabili.');
END $function$;

comment on function public.iva_pro_rata_conguaglio(uuid, integer) is
  'Conguaglio annuale del pro-rata (art. 19 c. 5 DPR 633/72): differenza fra quello che si è detratto applicando la percentuale provvisoria, periodo per periodo, e quello che si sarebbe detratto con la definitiva dell''anno. Da portare in dichiarazione annuale.';

revoke all on function public.iva_pro_rata_conguaglio(uuid, integer) from public, anon;
grant execute on function public.iva_pro_rata_conguaglio(uuid, integer) to authenticated, service_role;
