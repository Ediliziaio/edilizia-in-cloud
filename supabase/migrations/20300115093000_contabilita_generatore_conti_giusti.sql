-- Il giornale generato dai documenti: i conti giusti, senza doppi e senza buchi (22/12/2026).
--
-- Dalla rilettura della contabilità generale. Cosa cambia per chi ha la contabilità accesa:
--  1. Un'uscita di prima nota senza categoria («altro») non è un onere: va su «Partite da verificare», con un
--     avviso solo per tutte. Le commissioni e le spese della banca, riconoscibili dalla causale, vanno fra gli
--     oneri finanziari.
--  2. I movimenti di banca chiusi «senza documento» entrano nel giornale: prima non ci arrivavano mai. Il conto
--     lo dice la scelta fatta chiudendoli (stipendi, F24, finanziamento, versamento soci, prelievo…).
--  3. La quota capitale di una rata chiude il finanziamento anche se la causale della banca nomina gli interessi
--     (finiva fra i materiali). Interessi e spese del finanziamento sono oneri finanziari.
--  4. Stipendi e contributi pagati come costi aziendali chiudono il debito nato dai cedolini, ma mese per mese:
--     solo nei mesi che i cedolini li hanno davvero. Vale anche per i tributi degli F24.
--  5. Un F24 e il movimento che lo paga sono lo stesso versamento anche con date diverse, con due deleghe lo
--     stesso giorno, o quando il tributo sta sia nel registro sia nel PDF.
--  6. Se nel documento cambia la data, il giornale la segue. Incassi, pagamenti e ritenute già registrati
--     seguono la loro fonte come il resto. Una scrittura corretta a mano resta com'è anche dopo la stampa.
--  7. Fatture di professionisti e manutenzioni: il conto scelto alla prima registrazione non torna indietro al
--     giro dopo. Restano sul conto vecchio solo quelle registrate prima del 5/12/2026.
--  8. Il giroconto fra due conti diversi si registra; un movimento riconosciuto come giroconto esce dai costi.
--  9. L'IVA integrata del reverse charge usa l'aliquota del registro IVA, quando c'è.
--
-- Le scritture provvisorie si correggono sul posto, con lo storico in contabilita_revisioni; quelle già
-- stampate in definitivo si stornano e si rifanno. Si può rilanciare.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- Movimenti di banca chiusi senza documento, con la scelta di chi li ha chiusi.
CREATE OR REPLACE FUNCTION private.contabilita_ponti_senza_documento(p_company uuid)
 RETURNS TABLE(movimento uuid, categoria text, banca text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
  SELECT pn.id, nullif(btrim(t.category), ''), nullif(btrim(coalesce(a.display_name, a.account_name)), '')
    FROM public.prima_nota_entries pn
    JOIN public.bank_transactions t ON t.id = pn.bank_transaction_id AND t.company_id = pn.company_id
    LEFT JOIN public.bank_accounts a ON a.id = t.account_id AND a.company_id = t.company_id
   WHERE pn.company_id = p_company AND pn.auto_source = 'bank_alignment' AND t.chiuso_senza_documento IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.bank_reconciliations br
                      WHERE br.company_id = t.company_id AND br.transaction_id = t.id AND br.unmatched_at IS NULL)
$f$;

-- «Cassa» è il contante. «Cassa di Risparmio», «Cassa Rurale» sono banche.
CREATE OR REPLACE FUNCTION private.contabilita_e_cassa(p_nome text)
 RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $f$
  SELECT lower(btrim(coalesce(p_nome, ''))) LIKE 'cassa%'
     AND lower(btrim(coalesce(p_nome, ''))) !~ '^cassa (di |rural|deposit|central|raiffeisen|padan|lombard|trentin)'
$f$;

-- La categoria di un movimento; se manca, la dice la causale solo quando è inequivocabile.
CREATE OR REPLACE FUNCTION private.contabilita_categoria_movimento(p_categoria text, p_descrizione text, p_uscita boolean)
 RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $f$
  SELECT CASE
    WHEN lower(btrim(coalesce(p_categoria, ''))) NOT IN ('', 'altro', 'altre', 'altra entrata', 'altra spesa') THEN p_categoria
    WHEN NOT coalesce(p_uscita, false) THEN p_categoria
    WHEN d ~ '(\mf24\M|\mdelega unica\M)' THEN 'fiscale'
    WHEN d ~ '\m(stipendi?o?|salario|retribuzion[ei]|emolument[io])\M' AND d !~ '(elaboraz|consulen|studio)' THEN 'stipendi'
    -- Solo se la causale comincia così: in fondo a un bonifico «commissioni 0,50» non dice di cosa si tratta.
    WHEN d ~ '^[^a-z]*(addebito |pagamento |recupero )?(commission[ei]|spese (di )?(tenuta|gestione|invio|incasso|istruttoria|liquidazione)|spese (bancarie|c/c|conto)|canone (mensile |annuo |trimestrale )?(conto|c/c|pos|home|internet)|interess[ei] (passiv|debitor)|competenze (di |a debito|trimestral|liquidaz)|imposta (di )?bollo (su |c/c|conto|e/?c|estratt|depos))' THEN 'spese bancarie'
    ELSE p_categoria END
  FROM (SELECT lower(coalesce(p_descrizione, '')) AS d) x
$f$;

-- Il mese ha i suoi cedolini in contabilità (generati da qui o registrati dal prospetto del consulente)?
CREATE OR REPLACE FUNCTION private.contabilita_paghe_del_mese(p_company uuid, p_mese date)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
  SELECT p_mese IS NOT NULL AND (
    (private.paghe_fonte_automatica(p_company, date_trunc('month', p_mese)::date)
     AND EXISTS (SELECT 1 FROM public.hr_cedolini h WHERE h.company_id = p_company AND h.stato IN ('emesso', 'pagato')
                    AND h.anno = extract(year FROM p_mese)::int AND h.mese = extract(month FROM p_mese)::int))
    OR EXISTS (SELECT 1 FROM public.contabilita_scritture s
                WHERE s.company_id = p_company AND s.origine = 'cedolini'
                  AND s.origine_id = md5('cedolini:' || p_company || ':' || extract(year FROM p_mese)::int || ':' || extract(month FROM p_mese)::int)::uuid
                  AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)))
$f$;

-- Il mese a cui si riferisce lo stipendio: quello scritto nella causale se è uno degli ultimi quattro,
-- altrimenti dal 25 in poi è il mese stesso e prima del 25 quello precedente.
CREATE OR REPLACE FUNCTION private.contabilita_mese_paga(p_testo text, p_data date)
 RETURNS date LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $f$
  WITH base AS (SELECT lower(coalesce(p_testo, '')) AS t, date_trunc('month', p_data)::date AS m),
  scritti AS (
    SELECT (b.m - make_interval(months => n))::date AS mese, b.t FROM base b, generate_series(0, 3) n)
  SELECT coalesce(
    (SELECT s.mese FROM scritti s
      WHERE s.t ~ ('\m' || (ARRAY['gennaio','febbraio','marzo','aprile','maggio','giugno','luglio','agosto','settembre','ottobre','novembre','dicembre'])[extract(month FROM s.mese)::int] || '\M')
         OR s.t ~ ('(^|[^0-9/.-])0?' || extract(month FROM s.mese)::int || '[/-]' || extract(year FROM s.mese)::int || '\M')
      ORDER BY s.mese DESC LIMIT 1),
    CASE WHEN extract(day FROM p_data) >= 25 THEN (SELECT m FROM base) ELSE ((SELECT m FROM base) - interval '1 month')::date END)
$f$;

-- Una spesa registrata fra i costi che è la paga dei dipendenti: lo dice la categoria, o il nome quando la
-- categoria è generica (una visita medica o un corso fra i costi del personale restano costo).
CREATE OR REPLACE FUNCTION private.contabilita_e_stipendio(p_categoria text, p_nome text)
 RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $f$
  SELECT CASE WHEN n ~ '(elaboraz|consulen|studio|inps|inail|contribut)' THEN false
    ELSE c ~ '(stipend|salari|retribuz)' OR (c ~ '(^$|personale|dipendent|altro)' AND n ~ '(\mstipend|\msalari|retribuz|mensilit|cedolin|\mbust[ae] paga)') END
  FROM (SELECT lower(btrim(coalesce(p_categoria, ''))) AS c, lower(coalesce(p_nome, '')) AS n) x
$f$;

-- I contributi INPS del personale. INAIL e Cassa Edile hanno le loro voci e restano come sono.
CREATE OR REPLACE FUNCTION private.contabilita_e_contributo(p_categoria text, p_nome text)
 RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $f$
  SELECT t !~ '(inail|cassa edile|edilcass|cnce|conai|consorti|associativ|fondo perduto|elaboraz|consulen|studio)'
     AND (c ~ '(\minps\M|contribut|previdenz)' OR (c ~ '(^$|personale|dipendent|altro)' AND t ~ '(\minps\M|\mdm10\M|contributi (previdenz|dipendent|personale))'))
  FROM (SELECT lower(btrim(coalesce(p_categoria, ''))) AS c, lower(coalesce(p_categoria, '') || ' ' || coalesce(p_nome, '')) AS t) x
$f$;

-- L'ultimo giorno del mese di una scrittura «cedolini», dal suo identificativo: la data di registrazione può
-- essere spostata (mese già stampato) e non dice di che mese si tratta.
CREATE OR REPLACE FUNCTION private.contabilita_mese_cedolini(p_company uuid, p_origine uuid, p_anno integer)
 RETURNS date LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $f$
  SELECT (make_date(a, m, 1) + interval '1 month - 1 day')::date
    FROM generate_series(p_anno - 1, p_anno + 1) a, generate_series(1, 12) m
   WHERE md5('cedolini:' || p_company || ':' || a || ':' || m)::uuid = p_origine LIMIT 1
$f$;

-- Il ruolo di un tributo tenendo conto del segno: a credito si usa quello che si era versato in più.
CREATE OR REPLACE FUNCTION private.contabilita_ruolo_tributo_segno(k jsonb, p_tributo text, p_importo numeric, p_cedolini boolean)
 RETURNS text LANGUAGE sql STABLE SET search_path TO ''
AS $f$
  SELECT CASE
    WHEN coalesce(p_importo, 0) >= 0 THEN r
    -- Eccedenze di ritenute e rimborsi da 730: riducono il debito per ritenute.
    WHEN p_tributo IN ('1627', '1628', '1631', '1669', '1671', '3796', '3797', '6781', '6782') AND k ? '13.12' THEN '13.12'
    -- IVA e imposte sul reddito a credito.
    WHEN r = '13.11' AND k ? '05.11' THEN '05.11'
    WHEN p_tributo IN ('2003', '3800') AND k ? '05.12' THEN '05.12'
    ELSE r END
  FROM (SELECT public.contabilita_ruolo_tributo(k, p_tributo, coalesce(p_cedolini, false)) AS r) x
$f$;

-- Quale movimento di prima nota paga quale tributo. Prima il collegamento scritto, poi il PDF, poi gli importi:
-- tutto l'F24 del giorno, un tributo solo, la combinazione di tributi che fa l'importo (più deleghe insieme).
-- Un movimento che dice «F24» si riconosce anche fino a sette giorni di distanza.
CREATE OR REPLACE FUNCTION private.contabilita_f24_movimenti(p_company uuid)
 RETURNS TABLE(movimento_id uuid, f24_entry_id uuid) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE
  m record; v_usati uuid[] := '{}'; v_scelti uuid[]; v_giorno date; v_id uuid[]; v_imp numeric[]; n int; i int; j int; s numeric;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.f24_entries f WHERE f.company_id = p_company AND f.stato <> 'annullato') THEN RETURN; END IF;
  FOR m IN
    SELECT pn.id, pn.entry_date, abs(pn.amount) AS importo, pn.f24_id, pn.scadenza_id,
           lower(concat_ws(' ', pn.category, q.categoria, pn.description)) ~ '(\mf24\M|fiscal|tribut|delega unica|agenzia (delle )?entrate|erario)' AS fiscale
      FROM public.prima_nota_entries pn
      LEFT JOIN private.contabilita_ponti_senza_documento(p_company) q ON q.movimento = pn.id
     WHERE pn.company_id = p_company AND pn.direction = 'uscita' AND pn.amount <> 0 AND pn.cost_id IS NULL
       AND pn.documento_fiscale_id IS NULL AND pn.invoice_id IS NULL
       AND (pn.auto_source IS DISTINCT FROM 'bank_alignment' OR q.movimento IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM public.prima_nota_entries st WHERE st.reversal_of = pn.id)
       AND pn.id NOT IN (SELECT gm.id FROM public.contabilita_prima_nota_gemelle(p_company) gm)
       AND (pn.f24_id IS NOT NULL OR pn.scadenza_id IS NOT NULL
            OR EXISTS (SELECT 1 FROM public.f24_entries f WHERE f.company_id = p_company AND f.stato = 'pagato'
                          AND f.data_pagamento BETWEEN pn.entry_date - 7 AND pn.entry_date + 7))
     ORDER BY (pn.f24_id IS NULL), (pn.scadenza_id IS NULL), pn.entry_date, abs(pn.amount) DESC, pn.id
  LOOP
    v_scelti := NULL;
    IF m.f24_id IS NOT NULL THEN
      SELECT array_agg(f.id) INTO v_scelti FROM public.f24_entries f
       WHERE f.id = m.f24_id AND f.company_id = p_company AND f.stato <> 'annullato' AND f.id <> ALL (v_usati);
    ELSIF m.scadenza_id IS NOT NULL THEN
      SELECT array_agg(DISTINCT f.id) INTO v_scelti
        FROM public.f24_versamenti v
        JOIN public.f24_versamenti_righe l ON l.versamento_id = v.id AND l.debito > 0
        JOIN public.f24_entries f ON f.company_id = p_company AND f.stato <> 'annullato' AND f.tributo_code = l.codice
         AND f.importo = l.debito AND (f.anno, f.mese) IN ((v.anno, v.mese), (l.anno, l.mese))
       WHERE v.company_id = p_company AND v.scadenza_id = m.scadenza_id AND abs(v.saldo - m.importo) < 0.01 AND f.id <> ALL (v_usati);
    END IF;
    IF v_scelti IS NULL THEN
      FOR v_giorno IN
        SELECT DISTINCT ON (abs(f.data_pagamento - m.entry_date), f.data_pagamento) f.data_pagamento FROM public.f24_entries f
         WHERE f.company_id = p_company AND f.stato = 'pagato' AND coalesce(f.importo, 0) <> 0 AND f.id <> ALL (v_usati)
           AND abs(f.data_pagamento - m.entry_date) <= CASE WHEN m.fiscale THEN 7 ELSE 0 END
         ORDER BY abs(f.data_pagamento - m.entry_date), f.data_pagamento
      LOOP
        SELECT array_agg(f.id ORDER BY f.importo DESC, f.id), array_agg(f.importo ORDER BY f.importo DESC, f.id), count(*), sum(f.importo)
          INTO v_id, v_imp, n, s FROM public.f24_entries f
         WHERE f.company_id = p_company AND f.stato = 'pagato' AND coalesce(f.importo, 0) <> 0 AND f.data_pagamento = v_giorno AND f.id <> ALL (v_usati);
        IF abs(s - m.importo) < 0.01 THEN
          v_scelti := v_id;
        ELSIF array_position(v_imp, m.importo) IS NOT NULL THEN
          v_scelti := ARRAY[v_id[array_position(v_imp, m.importo)]];
        ELSIF n BETWEEN 3 AND 12 AND m.importo < s THEN
          FOR j IN 1 .. (1 << n) - 1 LOOP
            s := 0;
            FOR i IN 1 .. n LOOP IF (j & (1 << (i - 1))) <> 0 THEN s := s + v_imp[i]; END IF; END LOOP;
            IF abs(s - m.importo) < 0.01 THEN
              SELECT array_agg(v_id[g]) INTO v_scelti FROM generate_series(1, n) g WHERE (j & (1 << (g - 1))) <> 0;
              EXIT;
            END IF;
          END LOOP;
        END IF;
        EXIT WHEN v_scelti IS NOT NULL;
      END LOOP;
    END IF;
    IF v_scelti IS NOT NULL THEN
      v_usati := v_usati || v_scelti;
      movimento_id := m.id;
      FOREACH f24_entry_id IN ARRAY v_scelti LOOP RETURN NEXT; END LOOP;
    END IF;
  END LOOP;
END
$f$;

-- Una fattura di professionista, manutenzione o pedaggio registrata prima che quelle categorie avessero il loro
-- conto (5/12/2026) resta sul conto di allora. Le altre usano il conto giusto, e ci restano.
CREATE OR REPLACE FUNCTION private.contabilita_ricevuta_storica(p_company uuid, p_fattura uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
  SELECT EXISTS (SELECT 1 FROM public.contabilita_scritture s
    WHERE s.company_id = p_company AND s.origine = 'fattura_ricevuta' AND s.origine_id = p_fattura AND s.storno_di IS NULL
      AND s.created_at < timestamptz '2026-12-05 00:00:00+01'
      AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id))
$f$;

-- L'IVA da integrare: l'aliquota è quella del registro (documento, riga, codice IVA); 22% solo se non si sa.
CREATE OR REPLACE FUNCTION private.contabilita_rc_iva(p_company uuid, p_aliquota numeric, p_righe jsonb, p_riepilogo jsonb, p_imponibile numeric)
 RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
  WITH r AS (
    SELECT coalesce(nullif(x->>'imponibile', '')::numeric, 0) AS imp, public.iva_rc_aliquota(p_company, p_aliquota, x) AS al
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_righe) = 'array' THEN p_righe ELSE '[]'::jsonb END) x WHERE x->>'natura_iva' LIKE 'N6%'
  ), s AS (
    SELECT * FROM r UNION ALL
    SELECT coalesce(nullif(x->>'imponibile', '')::numeric, 0), public.iva_rc_aliquota(p_company, p_aliquota, x)
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_riepilogo) = 'array' THEN p_riepilogo ELSE '[]'::jsonb END) x
     WHERE x->>'natura' LIKE 'N6%' AND coalesce((SELECT sum(imp) FROM r), 0) = 0
  )
  SELECT coalesce((SELECT abs(sum(q)) * sign(p_imponibile) FROM (SELECT round(sum(imp) * coalesce(al, 22) / 100, 2) AS q FROM s GROUP BY coalesce(al, 22)) z),
                  round(p_imponibile * 22 / 100, 2))
$f$;

-- Il conto di denaro di un movimento: quello scelto, quello col nome della banca, la cassa, la banca.
CREATE OR REPLACE FUNCTION private.contabilita_conto_del_movimento(p_company uuid, k jsonb, p_scelto uuid, p_nome text)
 RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
  SELECT coalesce(p_scelto::text,
    (SELECT c.id::text FROM public.contabilita_conti c
      WHERE c.company_id = p_company AND c.natura = 'attivo' AND c.movimentabile AND c.attivo
        AND btrim(coalesce(p_nome, '')) <> '' AND lower(btrim(c.descrizione)) = lower(btrim(p_nome)) ORDER BY c.codice LIMIT 1),
    CASE WHEN private.contabilita_e_cassa(p_nome) AND k ? '06.02' THEN k->>'06.02' ELSE k->>'06.01' END)
$f$;

-- L'altra gamba di un giroconto: stesso importo, verso opposto, entro sette giorni, abbinate una a una.
-- 'stesso' se è lo stesso conto (non c'è niente da registrare), l'id del conto se è un altro, NULL se non c'è.
CREATE OR REPLACE FUNCTION private.contabilita_giroconto_conto(p_company uuid, k jsonb, p_movimento uuid)
 RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
  WITH g AS (
    SELECT pn.id, pn.direction, pn.entry_date,
           private.contabilita_conto_del_movimento(p_company, k, pn.conto_liquidita_id, coalesce(q.banca, pn.account_label)) AS conto,
           row_number() OVER (PARTITION BY pn.direction ORDER BY pn.entry_date, pn.id) AS n
      FROM public.prima_nota_entries pn LEFT JOIN private.contabilita_ponti_senza_documento(p_company) q ON q.movimento = pn.id
     WHERE pn.company_id = p_company AND pn.cost_id IS NULL
       AND (lower(coalesce(q.categoria, pn.category, '')) ~ 'giroconto' OR lower(coalesce(pn.description, '')) ~ '^\W*giroconto\M')
       AND pn.amount = (SELECT x.amount FROM public.prima_nota_entries x WHERE x.id = p_movimento AND x.company_id = p_company))
  SELECT CASE WHEN b.conto IS DISTINCT FROM a.conto THEN b.conto ELSE 'stesso' END
    FROM g a JOIN g b ON b.direction <> a.direction AND b.n = a.n AND abs(b.entry_date - a.entry_date) <= 7
   WHERE a.id = p_movimento LIMIT 1
$f$;

-- Di questo movimento ha già deciso una persona: ha corretto la scrittura o l'ha tolta. Niente più avvisi.
CREATE OR REPLACE FUNCTION private.contabilita_deciso_a_mano(p_company uuid, p_origine text, p_id uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
  SELECT EXISTS (SELECT 1 FROM public.contabilita_escluse x WHERE x.company_id = p_company AND x.origine = p_origine AND x.origine_id = p_id)
      OR EXISTS (SELECT 1 FROM public.contabilita_scritture s WHERE s.company_id = p_company AND s.origine = p_origine AND s.origine_id = p_id AND s.a_mano
                    AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id))
$f$;

-- La scrittura già registrata si confronta con quella appena calcolata:
--   'nuova'    non c'è ancora           → si registra
--   'uguale'   niente da fare           (anche quando l'ha corretta una persona: comanda lei, stampata o no)
--   'rivista'  corretta sul posto       (periodo provvisorio, stesso esercizio)
--   'stornata' annullata con uno storno → si registra quella nuova
CREATE OR REPLACE FUNCTION private.contabilita_allinea_viva(p_company uuid, p_origine text, p_id uuid, p_data date, p_righe jsonb,
  p_causale text, p_descrizione text, p_numero text, p_documento_data date, p_motivo text)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE v public.contabilita_scritture; v_data date; v_stesse boolean; v_stessa_testata boolean; v_context text;
BEGIN
  SELECT s.* INTO v FROM public.contabilita_scritture s
   WHERE s.company_id = p_company AND s.origine = p_origine AND s.origine_id = p_id
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
   ORDER BY s.created_at DESC LIMIT 1;
  IF v.id IS NULL THEN RETURN 'nuova'; END IF;
  IF v.a_mano THEN RETURN 'uguale'; END IF;
  v_stesse := public.contabilita_righe_uguali(v.id, p_righe);
  -- Numero e data del documento contano sulle fatture: sul resto non vale una revisione.
  v_stessa_testata := p_origine NOT IN ('fattura_emessa', 'fattura_ricevuta')
    OR (btrim(coalesce(p_numero, '')) = btrim(coalesce(v.documento_numero, '')) AND p_documento_data IS NOT DISTINCT FROM v.documento_data);
  IF v_stesse AND v_stessa_testata AND p_data = v.data_registrazione THEN RETURN 'uguale'; END IF; -- quasi sempre finisce qui
  -- In un periodo definitivo la data non si tocca più: contano solo i conti e gli importi.
  IF EXISTS (SELECT 1 FROM public.contabilita_esercizi e WHERE e.company_id = p_company AND e.anno = v.esercizio
              AND (e.chiuso_il IS NOT NULL OR e.stampato_fino_al >= v.data_registrazione)) THEN
    IF v_stesse THEN RETURN 'uguale'; END IF;
  ELSE
    v_data := public.contabilita_data_utile(p_company, p_data);
    -- Un mese chiuso per l'IVA, un esercizio chiuso o già stampato non ricevono e non perdono scritture da soli.
    IF v_data <> v.data_registrazione AND (
         EXISTS (SELECT 1 FROM public.fiscalita_periodi f WHERE f.company_id = p_company AND f.stato = 'chiuso'
                    AND f.mese IN (date_trunc('month', v_data)::date, date_trunc('month', v.data_registrazione)::date))
      OR EXISTS (SELECT 1 FROM public.contabilita_esercizi e WHERE e.company_id = p_company AND e.anno = extract(year FROM v_data)::int
                    AND (e.chiuso_il IS NOT NULL OR e.stampato_fino_al >= v_data))) THEN
      v_data := v.data_registrazione;
    END IF;
    IF v_stesse AND v_stessa_testata AND v_data = v.data_registrazione THEN RETURN 'uguale'; END IF;
    IF extract(year FROM v_data)::int = v.esercizio THEN
      -- La revisione la chiede la generazione, non una persona: la scrittura resta automatica.
      v_context := current_setting('app.contabilita_revisione_automatica', true);
      PERFORM set_config('app.contabilita_revisione_automatica', v.id::text, true);
      PERFORM public.contabilita_sostituisci_provvisoria(v.id, v.revisione, to_jsonb(v) || jsonb_build_object(
        'data_registrazione', v_data, 'causale', p_causale, 'descrizione', p_descrizione, 'documento_numero', p_numero, 'documento_data', p_documento_data),
        p_righe, p_motivo);
      PERFORM set_config('app.contabilita_revisione_automatica', coalesce(v_context, ''), true);
      RETURN 'rivista';
    END IF;
  END IF;
  PERFORM public.contabilita_storna_viva(p_company, p_origine, p_id, p_motivo);
  RETURN 'stornata';
END
$f$;

-- Gli importi negli avvisi li legge una persona: 5.000,00 e non 5000.00.
CREATE OR REPLACE FUNCTION private.contabilita_euro(p_importo numeric)
 RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $f$ SELECT translate(to_char(coalesce(p_importo, 0), 'FM999,999,999,990.00'), ',.', '.,') $f$;

-- I movimenti da classificare: uno per uno se sono pochi, altrimenti un avviso per le uscite e uno per le entrate.
CREATE OR REPLACE FUNCTION private.contabilita_avvisi_da_classificare(p_movimenti jsonb)
 RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $f$
  SELECT coalesce(CASE WHEN jsonb_array_length(p_movimenti) <= 5
    THEN (SELECT jsonb_agg(m->>'t') FROM jsonb_array_elements(p_movimenti) m)
    ELSE (SELECT jsonb_agg(format('%s %s di prima nota da classificare, %s € in tutto: %s. Indica cosa sono in Prima nota (o in Banca) e si spostano da soli.',
                   n, CASE WHEN u THEN 'uscite' ELSE 'entrate' END, private.contabilita_euro(tot), dove) ORDER BY u DESC)
            FROM (SELECT (m->>'u')::boolean AS u, m->>'dove' AS dove, count(*) AS n, sum((m->>'i')::numeric) AS tot
                    FROM jsonb_array_elements(p_movimenti) m GROUP BY 1, 2) x) END, '[]'::jsonb)
$f$;

DO $permessi$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['contabilita_euro(numeric)', 'contabilita_ponti_senza_documento(uuid)', 'contabilita_e_cassa(text)', 'contabilita_categoria_movimento(text,text,boolean)',
    'contabilita_paghe_del_mese(uuid,date)', 'contabilita_mese_paga(text,date)', 'contabilita_e_stipendio(text,text)', 'contabilita_e_contributo(text,text)', 'contabilita_mese_cedolini(uuid,uuid,integer)',
    'contabilita_ruolo_tributo_segno(jsonb,text,numeric,boolean)', 'contabilita_f24_movimenti(uuid)', 'contabilita_ricevuta_storica(uuid,uuid)',
    'contabilita_rc_iva(uuid,numeric,jsonb,jsonb,numeric)', 'contabilita_conto_del_movimento(uuid,jsonb,uuid,text)', 'contabilita_giroconto_conto(uuid,jsonb,uuid)', 'contabilita_deciso_a_mano(uuid,text,uuid)',
    'contabilita_allinea_viva(uuid,text,uuid,date,jsonb,text,text,text,date,text)', 'contabilita_avvisi_da_classificare(jsonb)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION private.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.%s TO service_role', f);
  END LOOP;
END $permessi$;

-- Il nome del conto decide fra banca e contante anche per gli incassi delle fatture.
DO $liquidita$
DECLARE v_def text := pg_get_functiondef('public.contabilita_liquidita_incasso(uuid,uuid,text,text)'::regprocedure);
  v_prima text := $a$lower(coalesce(n.account_label,'')) LIKE 'cassa%'$a$;
BEGIN
  IF strpos(v_def, 'private.contabilita_e_cassa(') > 0 THEN RETURN; END IF;
  IF (length(v_def) - length(replace(v_def, v_prima, ''))) / length(v_prima) <> 1 THEN
    RAISE EXCEPTION 'contabilita_liquidita_incasso: la condizione sulla cassa non c''è una volta sola';
  END IF;
  EXECUTE replace(v_def, v_prima, 'private.contabilita_e_cassa(n.account_label)');
END $liquidita$;

DO $contabilita_generatore$
DECLARE
  v_def text; x record; v_dove text; v_n text; v_nome text; v_ristretta boolean;
  v_nomi constant text[] := ARRAY['documento_registrato', 'storna_viva', 'inserisci_scrittura', 'data_utile', 'ruolo_tributo', 'rivedi_provvisoria'];
BEGIN
 -- Il numero delle copie interne cambia da un database all'altro: si legge dalla funzione pubblica.
 v_n := substring(pg_get_functiondef('public.contabilita_genera_da_documenti(uuid,integer,uuid)'::regprocedure)
                  from 'commercial_[a-z]+_rpc_([0-9]+)');
 -- Le due copie della funzione restano uguali.
 FOREACH v_dove IN ARRAY CASE WHEN v_n IS NULL THEN ARRAY['public.contabilita_genera_da_documenti(uuid,integer,uuid)']
   ELSE ARRAY[format('private.commercial_raw_rpc_%s(uuid,integer,uuid)', v_n),
              format('private.commercial_rls_rpc_%s(uuid,integer,uuid)', v_n)] END LOOP
  v_def := pg_get_functiondef(v_dove::regprocedure);
  IF strpos(v_def, 'contabilita_generatore_2212') > 0 THEN CONTINUE; END IF;
  -- La copia «rls» chiama le stesse sei funzioni dallo schema private: si confronta con un nome solo, poi si rimette.
  -- Dopo 20300115091000 nessuno passa più dalla copia «rls»: si tiene allineata solo perché un involucro rifatto
  -- potrebbe tornare a usarla. Le funzioni nuove restano senza EXECUTE per authenticated, di proposito.
  v_ristretta := strpos(v_dove, 'commercial_rls_rpc') > 0;
  FOREACH v_nome IN ARRAY v_nomi LOOP
    v_def := replace(v_def, 'private.contabilita_' || v_nome || '(', 'public.contabilita_' || v_nome || '(');
  END LOOP;
  FOR x IN
    SELECT * FROM (VALUES
      ($a$n_rif int := 0; v_banca_f24 numeric;$a$,
       $b$n_rif int := 0; v_banca_f24 numeric;
  v_ced_mov boolean; v_ced_prec boolean; v_mese_ced date; v_esito_viva text; v_dv jsonb := '[]'::jsonb;
  v_f24_mov jsonb := '{}'::jsonb; v_f24_usati uuid[] := '{}'::uuid[]; v_giro jsonb; -- contabilita_generatore_2212$b$),
      ($a$  -- Tutti i fatti dell'esercizio, in ordine di data: così anche i numeri seguono il calendario.
$a$,
       $b$  -- Quale movimento paga quale F24, deciso una volta per tutto il giro: un versamento entra una volta sola.
  SELECT coalesce(jsonb_object_agg(x.movimento_id::text, x.f24), '{}'::jsonb) INTO v_f24_mov
    FROM (SELECT q.movimento_id, jsonb_agg(q.f24_entry_id::text) AS f24 FROM private.contabilita_f24_movimenti(p_company) q GROUP BY q.movimento_id) x;
  SELECT coalesce(array_agg(u.v::uuid), '{}'::uuid[]) INTO v_f24_usati FROM jsonb_each(v_f24_mov) m, jsonb_array_elements_text(m.value) u(v);

  -- Tutti i fatti dell'esercizio, in ordine di data: così anche i numeri seguono il calendario.
$b$),
      ($a$  FOR e IN SELECT * FROM (
$a$,
       $b$  -- Gemelle e movimenti chiusi senza documento servono due volte: si calcolano una volta sola.
  FOR e IN WITH gemelle AS MATERIALIZED (SELECT gm.id FROM public.contabilita_prima_nota_gemelle(p_company) gm),
    ponti AS MATERIALIZED (SELECT q.movimento FROM private.contabilita_ponti_senza_documento(p_company) q)
  SELECT * FROM (
$b$),
      ($a$     AND pn.id NOT IN (SELECT gm.id FROM public.contabilita_prima_nota_gemelle(p_company) gm)
$a$,
       $b$     AND pn.id NOT IN (SELECT gm.id FROM gemelle gm)
$b$),
      ($a$              AND s.origine_id NOT IN (SELECT gm.id FROM public.contabilita_prima_nota_gemelle(p_company) gm)
$a$,
       $b$              AND s.origine_id NOT IN (SELECT gm.id FROM gemelle gm)
$b$),
      ($a$     AND pn.documento_fiscale_id IS NULL AND pn.invoice_id IS NULL AND pn.auto_source IS DISTINCT FROM 'bank_alignment'
$a$,
       $b$     AND pn.documento_fiscale_id IS NULL AND pn.invoice_id IS NULL
     -- Il riflesso di un movimento di banca lo racconta il suo documento. Senza documento, entra lui.
     AND (pn.auto_source IS DISTINCT FROM 'bank_alignment' OR pn.id IN (SELECT q.movimento FROM ponti q))
$b$),
      ($a$  SELECT 'cedolini', s.origine_id, s.data_registrazione, 5 FROM public.contabilita_scritture s
$a$,
       $b$  SELECT 'cedolini', s.origine_id, coalesce(private.contabilita_mese_cedolini(p_company, s.origine_id, p_anno), s.data_registrazione), 5 FROM public.contabilita_scritture s
$b$),
      ($a$     -- Lo stesso versamento già in prima nota (stesso giorno, stesso importo): conta lì.
     AND NOT EXISTS (SELECT 1 FROM public.prima_nota_entries pn WHERE pn.company_id = p_company AND pn.direction = 'uscita'
                      AND pn.entry_date = f.data_pagamento AND pn.cost_id IS NULL
                      AND (abs(pn.amount - f.importo) < 0.01
                           -- Con più righe dello stesso importo il movimento ne copre una sola, la prima.
                           AND f.id = (SELECT h.id FROM public.f24_entries h WHERE h.company_id = p_company AND h.stato = 'pagato'
                                        AND h.data_pagamento = f.data_pagamento AND abs(h.importo - pn.amount) < 0.01 ORDER BY h.id LIMIT 1)
                        -- Un solo movimento per tutto l'F24 del giorno (più tributi): conta lì, diviso per tributo.
                        OR abs(pn.amount - (SELECT sum(g.importo) FROM public.f24_entries g WHERE g.company_id = p_company
                                              AND g.stato = 'pagato' AND g.data_pagamento = f.data_pagamento)) < 0.01))
$a$,
       $b$     -- Lo stesso versamento già in prima nota: conta lì, diviso per tributo.
     AND f.id <> ALL (v_f24_usati)
$b$),
      ($a$'incasso_documento', 'ritenuta_subita', 'f24')
     AND (p_solo IS NULL$a$,
       $b$'incasso_documento', 'ritenuta_subita', 'f24', 'incasso_fattura')
     AND (p_solo IS NULL$b$),
      ($a$              AND f.company_id = p_company AND f.stato = 'pagato' AND coalesce(f.importo, 0) <> 0)
$a$,
       $b$              AND f.company_id = p_company AND f.stato = 'pagato' AND coalesce(f.importo, 0) <> 0 AND f.id <> ALL (v_f24_usati))
       -- Con gli incassi veri nel registro pagamenti, quello ricavato dal totale incassato è un doppione.
       WHEN 'incasso_fattura' THEN EXISTS (SELECT 1 FROM public.invoices i WHERE i.id = s.origine_id AND i.company_id = p_company AND i.deleted_at IS NULL
              AND NOT EXISTS (SELECT 1 FROM public.invoice_payments p WHERE p.invoice_id = i.id))
$b$),
      ($a$EXISTS (SELECT 1 FROM public.prima_nota_entries pn WHERE pn.id = s.origine_id AND pn.company_id = p_company AND pn.amount <> 0)
$a$,
       $b$EXISTS (SELECT 1 FROM public.prima_nota_entries pn WHERE pn.id = s.origine_id AND pn.company_id = p_company AND pn.amount <> 0
              -- Collegato dopo a una fattura: i soldi li racconta il documento.
              AND pn.documento_fiscale_id IS NULL AND pn.invoice_id IS NULL
              AND (pn.auto_source IS DISTINCT FROM 'bank_alignment' OR pn.id IN (SELECT q.movimento FROM ponti q)))
$b$),
      ($a$    -- Fatture, incassi di fatture importate, cedolini e prima nota si ricalcolano a ogni giro e si
    -- rifanno se il documento è cambiato; il resto, una volta registrato, resta.
    IF e.tipo NOT IN ('cedolini', 'incasso_fattura', 'emessa', 'ricevuta', 'sparita', 'prima_nota', 'pagamento_banca', 'f24') AND public.contabilita_documento_registrato(p_company, v_origine, e.id) THEN
      s_gia := s_gia + 1;
      CONTINUE;
    END IF;
$a$,
       $b$    -- Tutto si ricalcola a ogni giro e segue la sua fonte (private.contabilita_allinea_viva).
$b$),
      ($a$        -- Già registrata: se il documento è cambiato dopo (importi, conto, righe) si storna e si rifà.
        SELECT s.* INTO v_viva FROM public.contabilita_scritture s
         WHERE s.company_id = p_company AND s.origine = v_origine AND s.origine_id = e.id
           AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
         ORDER BY s.created_at DESC LIMIT 1;
        IF v_viva.id IS NOT NULL THEN
          IF public.contabilita_righe_uguali(v_viva.id, v_righe) THEN s_gia := s_gia + 1; CONTINUE; END IF;
          -- revisioni automatiche delle provvisorie
          IF public.contabilita_rivedi_provvisoria(v_viva.id,v_righe,'Dati della fonte aggiornati: revisione della scrittura provvisoria') THEN
            n_rif:=n_rif+1; CONTINUE;
          END IF;
          PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, v_viva.data_registrazione),
            'Storno n. ' || v_viva.numero || '/' || v_viva.esercizio, 'Documento cambiato dopo la registrazione', v_viva.documento_numero, v_viva.documento_data,
            (SELECT jsonb_agg(jsonb_build_object('conto_id', conto_id, 'dare', avere, 'avere', dare, 'descrizione', descrizione) ORDER BY riga)
               FROM public.contabilita_righe WHERE scrittura_id = v_viva.id), 'storno', v_viva.id, v_viva.id);
          n_rif := n_rif + 1;
        END IF;
        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, r.data_emissione), v_causale,$a$,
       $b$        -- Già registrata: se il documento è cambiato dopo (importi, conto, righe, data, numero) la scrittura lo segue.
        v_esito_viva := private.contabilita_allinea_viva(p_company, v_origine, e.id, r.data_emissione, v_righe, v_causale, r.cliente_snapshot->>'ragione_sociale',
          r.numero, r.data_emissione, 'Dati della fonte aggiornati');
        IF v_esito_viva = 'uguale' THEN s_gia := s_gia + 1; CONTINUE; END IF;
        IF v_esito_viva IN ('rivista', 'stornata') THEN n_rif := n_rif + 1; END IF;
        IF v_esito_viva = 'rivista' THEN CONTINUE; END IF;
        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, r.data_emissione), v_causale,$b$),
      ($a$        -- Già registrata: se il documento è cambiato dopo (importi, conto, righe) si storna e si rifà.
        SELECT s.* INTO v_viva FROM public.contabilita_scritture s
         WHERE s.company_id = p_company AND s.origine = v_origine AND s.origine_id = e.id
           AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
         ORDER BY s.created_at DESC LIMIT 1;
        IF v_viva.id IS NOT NULL THEN
          IF public.contabilita_righe_uguali(v_viva.id, v_righe) THEN s_gia := s_gia + 1; CONTINUE; END IF;
          -- revisioni automatiche delle provvisorie
          IF public.contabilita_rivedi_provvisoria(v_viva.id,v_righe,'Dati della fonte aggiornati: revisione della scrittura provvisoria') THEN
            n_rif:=n_rif+1; CONTINUE;
          END IF;
          PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, v_viva.data_registrazione),
            'Storno n. ' || v_viva.numero || '/' || v_viva.esercizio, 'Documento cambiato dopo la registrazione', v_viva.documento_numero, v_viva.documento_data,
            (SELECT jsonb_agg(jsonb_build_object('conto_id', conto_id, 'dare', avere, 'avere', dare, 'descrizione', descrizione) ORDER BY riga)
               FROM public.contabilita_righe WHERE scrittura_id = v_viva.id), 'storno', v_viva.id, v_viva.id);
          n_rif := n_rif + 1;
        END IF;
        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, r.data_fattura), v_causale,$a$,
       $b$        -- Già registrata: se il documento è cambiato dopo (importi, conto, righe, data, numero) la scrittura lo segue.
        v_esito_viva := private.contabilita_allinea_viva(p_company, v_origine, e.id, r.data_fattura, v_righe, v_causale, r.cedente_ragione_sociale,
          r.numero_fattura, r.data_fattura, 'Dati della fonte aggiornati');
        IF v_esito_viva = 'uguale' THEN s_gia := s_gia + 1; CONTINUE; END IF;
        IF v_esito_viva IN ('rivista', 'stornata') THEN n_rif := n_rif + 1; END IF;
        IF v_esito_viva = 'rivista' THEN CONTINUE; END IF;
        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, r.data_fattura), v_causale,$b$),
      ($a$        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, e.data),
          CASE WHEN tot < 0 THEN 'Rimborso nota di credito' ELSE 'Incasso fattura' END, r.client_company_name,
$a$,
       $b$        v_esito_viva := private.contabilita_allinea_viva(p_company, v_origine, e.id, e.data, v_righe, CASE WHEN tot < 0 THEN 'Rimborso nota di credito' ELSE 'Incasso fattura' END, r.client_company_name,
          r.invoice_number, NULL, 'Incasso cambiato dopo la registrazione');
        IF v_esito_viva = 'uguale' THEN s_gia := s_gia + 1; CONTINUE; END IF;
        IF v_esito_viva IN ('rivista', 'stornata') THEN n_rif := n_rif + 1; END IF;
        IF v_esito_viva = 'rivista' THEN CONTINUE; END IF;
        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, e.data),
          CASE WHEN tot < 0 THEN 'Rimborso nota di credito' ELSE 'Incasso fattura' END, r.client_company_name,
$b$),
      ($a$        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, e.data),
          CASE WHEN r.direction = 'entrata' THEN 'Incasso fattura' ELSE 'Annullamento incasso' END, r.cliente,
$a$,
       $b$        v_esito_viva := private.contabilita_allinea_viva(p_company, v_origine, e.id, e.data, v_righe, CASE WHEN r.direction = 'entrata' THEN 'Incasso fattura' ELSE 'Annullamento incasso' END, r.cliente,
          r.numero, NULL, 'Incasso cambiato dopo la registrazione');
        IF v_esito_viva = 'uguale' THEN s_gia := s_gia + 1; CONTINUE; END IF;
        IF v_esito_viva IN ('rivista', 'stornata') THEN n_rif := n_rif + 1; END IF;
        IF v_esito_viva = 'rivista' THEN CONTINUE; END IF;
        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, e.data),
          CASE WHEN r.direction = 'entrata' THEN 'Incasso fattura' ELSE 'Annullamento incasso' END, r.cliente,
$b$),
      ($a$        v_conto := CASE WHEN lower(coalesce(r.account_label,'')) LIKE 'cassa%' AND k ? '06.02' THEN '06.02' ELSE '06.01' END;$a$,
       $b$        v_conto := CASE WHEN private.contabilita_e_cassa(r.account_label) AND k ? '06.02' THEN '06.02' ELSE '06.01' END;$b$),
      ($a$        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, e.data), 'Ritenuta d''acconto subita', r.cliente,
$a$,
       $b$        v_esito_viva := private.contabilita_allinea_viva(p_company, v_origine, e.id, e.data, v_righe, 'Ritenuta d''acconto subita', r.cliente,
          r.numero, NULL, 'Ritenuta cambiata dopo la registrazione');
        IF v_esito_viva = 'uguale' THEN s_gia := s_gia + 1; CONTINUE; END IF;
        IF v_esito_viva IN ('rivista', 'stornata') THEN n_rif := n_rif + 1; END IF;
        IF v_esito_viva = 'rivista' THEN CONTINUE; END IF;
        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, e.data), 'Ritenuta d''acconto subita', r.cliente,
$b$),
      ($a$        SELECT s.* INTO v_viva FROM public.contabilita_scritture s WHERE s.company_id=p_company
         AND s.origine=v_origine AND s.origine_id=e.id
         AND NOT EXISTS(SELECT 1 FROM public.contabilita_scritture z WHERE z.storno_di=s.id)
         ORDER BY s.created_at DESC LIMIT 1;
        IF v_viva.id IS NOT NULL THEN
          IF public.contabilita_righe_uguali(v_viva.id,v_righe) THEN s_gia:=s_gia+1;CONTINUE;END IF;
          IF public.contabilita_rivedi_provvisoria(v_viva.id,v_righe,'Quota bancaria aggiornata') THEN
            n_rif:=n_rif+1;CONTINUE;
          END IF;
          PERFORM public.contabilita_storna_viva(p_company,v_origine,e.id,'Quota bancaria aggiornata');
        END IF;
$a$,
       $b$        v_esito_viva := private.contabilita_allinea_viva(p_company, v_origine, e.id, e.data, v_righe, 'Pagamento fornitore · quota bancaria', r.cedente_ragione_sociale,
          r.numero_fattura, NULL, 'Quota bancaria aggiornata');
        IF v_esito_viva = 'uguale' THEN s_gia := s_gia + 1; CONTINUE; END IF;
        IF v_esito_viva IN ('rivista', 'stornata') THEN n_rif := n_rif + 1; END IF;
        IF v_esito_viva = 'rivista' THEN CONTINUE; END IF;
$b$),
      ($a$        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, e.data), 'Pagamento fornitore', r.cedente_ragione_sociale,
$a$,
       $b$        v_esito_viva := private.contabilita_allinea_viva(p_company, v_origine, e.id, e.data, v_righe, 'Pagamento fornitore', r.cedente_ragione_sociale,
          r.numero_fattura, NULL, 'Pagamento cambiato dopo la registrazione');
        IF v_esito_viva = 'uguale' THEN s_gia := s_gia + 1; CONTINUE; END IF;
        IF v_esito_viva IN ('rivista', 'stornata') THEN n_rif := n_rif + 1; END IF;
        IF v_esito_viva = 'rivista' THEN CONTINUE; END IF;
        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, e.data), 'Pagamento fornitore', r.cedente_ragione_sociale,
$b$),
      ($a$        v_banca := CASE WHEN lower(coalesce(r.account_label, '')) LIKE 'cassa%' AND k ? '06.02' THEN '06.02' ELSE '06.01' END;
$a$,
       $b$        v_f24 := NULL;
        IF r.auto_source = 'bank_alignment' THEN
          -- Movimento di banca chiuso senza documento: cos'è, e su quale conto, lo dice la banca.
          SELECT nullif(btrim(t.category), ''), coalesce(nullif(btrim(coalesce(a.display_name, a.account_name)), ''), r.account_label) INTO r.category, r.account_label
            FROM public.bank_transactions t LEFT JOIN public.bank_accounts a ON a.id = t.account_id AND a.company_id = t.company_id
           WHERE t.id = r.bank_transaction_id AND t.company_id = p_company;
        END IF;
        IF r.cost_id IS NULL THEN
          r.category := private.contabilita_categoria_movimento(r.category, r.description, r.direction = 'uscita');
        END IF;
        -- I cedolini aprono il debito del loro mese: solo quello si chiude pagando. Gli altri mesi sono costo.
        v_ced_mov := v_cedolini AND private.contabilita_paghe_del_mese(p_company, private.contabilita_mese_paga(concat_ws(' ', r.costo_nome, r.description), r.entry_date));
        v_ced_prec := v_cedolini AND private.contabilita_paghe_del_mese(p_company, (date_trunc('month', r.entry_date) - interval '1 month')::date);
        v_banca := CASE WHEN private.contabilita_e_cassa(r.account_label) AND k ? '06.02' THEN '06.02' ELSE '06.01' END;
$b$),
      ($a$        IF lower(coalesce(r.category, '')) ~ 'giroconto' THEN s_giro := s_giro + 1; CONTINUE; END IF;
        IF r.fattura_id IS NOT NULL THEN
$a$,
       $b$        -- Un giroconto lo dice la categoria, o la causale quando si trova anche l'altra metà.
        v_conto := CASE WHEN r.cost_id IS NOT NULL THEN CASE WHEN lower(coalesce(r.category, '')) ~ 'giroconto' THEN 'stesso' END
          WHEN lower(coalesce(r.category, '')) ~ 'giroconto' THEN coalesce(private.contabilita_giroconto_conto(p_company, k, e.id), 'stesso')
          WHEN lower(coalesce(r.description, '')) ~ '^\W*giroconto\M' THEN private.contabilita_giroconto_conto(p_company, k, e.id) END;
        IF v_conto IS NOT NULL THEN
          -- Fra due conti diversi si registra una volta, dall'uscita. Sullo stesso conto non sposta niente:
          -- se il movimento era già nel giornale come costo o entrata, ne esce.
          IF v_conto = 'stesso' OR r.direction <> 'uscita' THEN
            s_giro := s_giro + 1;
            IF EXISTS (SELECT 1 FROM public.contabilita_scritture s WHERE s.company_id = p_company AND s.origine = v_origine AND s.origine_id = e.id AND NOT s.a_mano
                          AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)) THEN
              PERFORM public.contabilita_storna_viva(p_company, v_origine, e.id, 'Il movimento è un giroconto');
              n_rif := n_rif + 1;
            END IF;
            CONTINUE;
          END IF;
          v_contro := r.description; v_causale := 'Giroconto';
          v_righe := public.contabilita_riga(v_conto, 'dare', tot, NULL) || public.contabilita_riga(k->>v_banca, 'avere', tot, NULL);
        ELSIF r.fattura_id IS NOT NULL THEN
$b$),
      ($a$          AND NOT (coalesce(v_cedolini,false) AND lower(coalesce(r.category,'')) ~ '(stipend|salari|retribuz)' AND k ? '13.30') THEN
$a$,
       $b$          AND NOT (v_ced_mov AND private.contabilita_e_stipendio(coalesce(r.costo_categoria, r.category), r.costo_nome) AND k ? '13.30')
          AND NOT (v_ced_prec AND private.contabilita_e_contributo(coalesce(r.costo_categoria, r.category), r.costo_nome) AND k ? '13.20') THEN
$b$),
      ($a$            WHEN v_cedolini AND lower(coalesce(r.category, '')) ~ '(stipend|salari|retribuz)' AND k ? '13.30' THEN '13.30'
            WHEN r.cost_id IS NOT NULL THEN$a$,
       $b$            WHEN v_ced_mov AND private.contabilita_e_stipendio(coalesce(r.costo_categoria, r.category), r.costo_nome) AND k ? '13.30' THEN '13.30'
            WHEN v_ced_prec AND r.cost_id IS NOT NULL AND private.contabilita_e_contributo(coalesce(r.costo_categoria, r.category), r.costo_nome) AND k ? '13.20' THEN '13.20'
            WHEN r.cost_id IS NOT NULL THEN$b$),
      ($a$            WHEN lower(coalesce(r.category, '')) ~ '^incass' THEN '05.01'
$a$,
       $b$            WHEN lower(coalesce(r.category, '')) ~ '^(storno[_ ]?)?incass' THEN '05.01'
            -- Contanti presi o versati in banca: l'altra parte è la cassa.
            WHEN r.auto_source = 'bank_alignment' AND lower(coalesce(r.category, '')) ~ '^(prelievo|versamento contanti)' AND k ? '06.02' AND v_banca <> '06.02' THEN '06.02'
            WHEN r.auto_source = 'bank_alignment' AND r.direction = 'entrata' AND lower(coalesce(r.category, '')) ~ '^contribut' AND k ? '20.05' THEN '20.05'
            WHEN r.direction = 'entrata' AND r.cost_id IS NULL AND k ? '40.01'
                 AND lower(coalesce(r.category, '') || ' ' || coalesce(r.description, '')) ~ '(^bancario|interess[ei] (attiv|creditor))' THEN '40.01'
$b$),
      ($a$            WHEN r.cost_id IS NULL AND lower(coalesce(r.category, '') || ' ' || coalesce(r.description, '')) !~ '(spes[ae]|interess|commission|istruttori)'
$a$,
       $b$            -- I canoni di leasing hanno la loro fattura: il pagamento senza documento si guarda, non si indovina.
            WHEN r.auto_source = 'bank_alignment' AND r.direction = 'uscita' AND v_da_verificare IS NOT NULL
                 AND lower(coalesce(r.category, '')) ~ 'finanziament' AND lower(coalesce(r.description, '')) ~ '\mleas(ing|e)\M' THEN v_da_verificare
            -- La quota capitale di una rata chiude il debito, anche se la causale della banca nomina gli interessi.
            WHEN r.cost_id IS NULL AND lower(coalesce(r.description, '')) ~ '^\W*quota capitale' THEN '13.02'
            WHEN r.cost_id IS NULL AND lower(coalesce(r.category, '') || ' ' || coalesce(r.description, '')) !~ '(spes[ae]|interess|commission|istruttori)'
$b$),
      ($a$~ '(erogazione|rata)( del| di)? (mutuo|finanziamento|prestito)') THEN '13.02'
$a$,
       $b$~ '(erogazione|rata)( del| di)? (mutuo|finanziamento|prestito)') THEN '13.02'
            -- Interessi e spese di un finanziamento sono oneri finanziari; una rata intera, capitale e interessi insieme, si divide a mano.
            WHEN r.cost_id IS NULL AND r.direction = 'uscita' AND lower(coalesce(r.category, '')) ~ '(finanziament|mutuo|prestit)' THEN
              CASE WHEN lower(coalesce(r.description, '')) ~ '(\mrata\M|capitale)' AND v_da_verificare IS NOT NULL THEN v_da_verificare ELSE '40.02' END
$b$),
      ($a$                   WHEN lower(coalesce(r.description, '')) ~ '(ritenut|1040|1001)' AND k ? '13.12' THEN '13.12'
                   WHEN lower(coalesce(r.description, '')) ~ '(inps|contribut|dm10)' AND v_cedolini AND k ? '13.20' THEN '13.20'
$a$,
       $b$                   WHEN lower(coalesce(r.description, '')) ~ '(\m1001\M|\m1012\M|dipendent)' AND NOT v_ced_prec AND k ? '30.10' THEN '30.10'
                   WHEN lower(coalesce(r.description, '')) ~ '(ritenut|1040|1001)' AND k ? '13.12' THEN '13.12'
                   WHEN lower(coalesce(r.description, '')) ~ '(inps|contribut|dm10)' AND v_ced_prec AND k ? '13.20' THEN '13.20'
$b$),
      ($a$            WHEN lower(coalesce(r.category, '')) IN ('', 'altro', 'altre') THEN v_costo_altro
$a$,
       $b$            -- E un'uscita che non si sa cosa sia non è un costo: si guarda.
            WHEN lower(btrim(coalesce(r.category, ''))) IN ('', 'altro', 'altre', 'altra spesa') THEN coalesce(v_da_verificare, v_costo_altro)
$b$),
      ($a$          IF v_conto = v_da_verificare OR (v_da_verificare IS NULL AND r.direction = 'entrata' AND v_conto = v_ricavo_altro AND r.cost_id IS NULL
               AND lower(coalesce(r.category, '')) !~ '(ricav|vendit|rimbors|interess|contribut)') THEN
            v_avvisi := v_avvisi || to_jsonb(format('Movimento di prima nota del %s (%s €, «%s»): %s, va classificato.',
              to_char(r.entry_date, 'DD/MM/YYYY'), abs(r.amount), coalesce(r.description, r.category, ''),
              CASE WHEN v_conto = v_da_verificare THEN 'su «Partite da verificare»' ELSE 'messo fra gli altri ricavi (manca il conto «Partite da verificare», 13.90)' END));
          END IF;
$a$,
       $b$$b$),
      ($a$          -- Il movimento paga un F24 registrato (stesso giorno, l'importo di un tributo o di tutto
          -- l'F24 del giorno): ogni tributo va sul suo conto, come se l'F24 si registrasse da sé.
          IF r.direction = 'uscita' AND r.cost_id IS NULL THEN
            SELECT jsonb_agg(jsonb_build_object('id', g.id, 't', g.tributo_code, 'd', g.tributo_descrizione, 'i', g.importo) ORDER BY g.tributo_code, g.id) INTO v_f24
              FROM public.f24_entries g
             WHERE g.company_id = p_company AND g.stato = 'pagato' AND g.data_pagamento = r.entry_date AND coalesce(g.importo, 0) <> 0
               AND (abs((SELECT sum(h.importo) FROM public.f24_entries h WHERE h.company_id = p_company AND h.stato = 'pagato'
                           AND h.data_pagamento = r.entry_date) - abs(r.amount)) < 0.01
                 OR g.id = (SELECT h.id FROM public.f24_entries h WHERE h.company_id = p_company AND h.stato = 'pagato'
                             AND h.data_pagamento = r.entry_date AND abs(h.importo - abs(r.amount)) < 0.01 ORDER BY h.id LIMIT 1));
            IF v_f24 IS NULL AND r.scadenza_id IS NOT NULL THEN
              -- F24 caricato dal PDF: una riga per codice tributo, debito meno credito.
              SELECT jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 't', x.t, 'd', x.d, 'i', x.i) ORDER BY x.sezione, x.rid) INTO v_f24
                FROM (SELECT CASE WHEN l.codice IN ('1701', '1704') AND NOT private.paghe_credito_su_0512(p_company, v.anno, v.mese, r.id) THEN '1001'
                                  WHEN l.sezione = 'inps' AND coalesce(l.causale, '') <> '' THEN l.causale
                                  ELSE l.codice END AS t,
                             concat_ws(' ', l.sezione, nullif(l.ente, ''), CASE WHEN l.codice IN ('1701', '1704') THEN l.codice END) AS d,
                             round(l.debito - l.credito, 2) AS i, l.sezione, l.id AS rid
                        FROM public.f24_versamenti v
                        JOIN public.f24_versamenti_righe l ON l.versamento_id = v.id
                       WHERE v.company_id = p_company AND v.scadenza_id = r.scadenza_id
                         AND abs(v.saldo - abs(r.amount)) < 0.01
                         AND (l.debito <> 0 OR l.credito <> 0)) x;
            END IF;
            IF v_f24 IS NOT NULL THEN
              -- Un tributo già registrato da solo (l'F24 è arrivato prima del movimento) ha già tolto
              -- la sua parte dalla banca: qui restano gli altri.
              SELECT jsonb_agg(t) INTO v_f24 FROM jsonb_array_elements(v_f24) t
               WHERE NOT public.contabilita_documento_registrato(p_company, 'f24', (t->>'id')::uuid);
              IF v_f24 IS NULL THEN s_gia := s_gia + 1; CONTINUE; END IF;
              SELECT sum((t->>'i')::numeric) INTO v_banca_f24 FROM jsonb_array_elements(v_f24) t;
              v_righe := public.contabilita_riga(k->>v_banca, 'avere', v_banca_f24 * sign(tot), NULL);
              FOR v_trib IN SELECT value AS t FROM jsonb_array_elements(v_f24) LOOP
                v_righe := v_righe || public.contabilita_riga(k->>(CASE /* credito IVA in compensazione */ WHEN (v_trib.t->>'i')::numeric < 0 AND k ? '05.11'
                         AND public.contabilita_ruolo_tributo(k, v_trib.t->>'t', v_cedolini) = '13.11' THEN '05.11'
                         ELSE public.contabilita_ruolo_tributo(k, v_trib.t->>'t', v_cedolini) END), 'dare',
                  (v_trib.t->>'i')::numeric * sign(tot), concat_ws(' ', 'tributo', v_trib.t->>'t', v_trib.t->>'d'));
              END LOOP;
              v_conto := '13.11';
            END IF;
          END IF;
$a$,
       $b$          -- Il movimento paga un F24: ogni tributo va sul suo conto, come se l'F24 si registrasse da sé.
          IF r.direction = 'uscita' AND r.cost_id IS NULL THEN
            IF r.scadenza_id IS NOT NULL THEN
              -- F24 caricato dal PDF: una riga per codice tributo, debito meno credito.
              SELECT jsonb_agg(jsonb_build_object('t', x.t, 'd', x.d, 'i', x.i, 'c', x.c) ORDER BY x.sezione, x.rid) INTO v_f24
                FROM (SELECT CASE WHEN l.codice IN ('1701', '1704') AND NOT private.paghe_credito_su_0512(p_company, v.anno, v.mese, r.id) THEN '1001'
                                  WHEN l.sezione = 'inps' AND coalesce(l.causale, '') <> '' THEN l.causale
                                  ELSE l.codice END AS t,
                             concat_ws(' ', l.sezione, nullif(l.ente, ''), CASE WHEN l.codice IN ('1701', '1704') THEN l.codice END) AS d,
                             round(l.debito - l.credito, 2) AS i, l.sezione, l.id AS rid,
                             private.contabilita_paghe_del_mese(p_company, make_date(v.anno, v.mese, 1)) AS c
                        FROM public.f24_versamenti v
                        JOIN public.f24_versamenti_righe l ON l.versamento_id = v.id
                       WHERE v.company_id = p_company AND v.scadenza_id = r.scadenza_id
                         AND abs(v.saldo - abs(r.amount)) < 0.01
                         AND (l.debito <> 0 OR l.credito <> 0)) x;
            END IF;
            IF v_f24 IS NULL AND v_f24_mov ? r.id::text THEN
              SELECT jsonb_agg(jsonb_build_object('t', g.tributo_code, 'd', g.tributo_descrizione, 'i', g.importo,
                       'c', private.contabilita_paghe_del_mese(p_company, make_date(g.anno, g.mese, 1))) ORDER BY g.tributo_code, g.id) INTO v_f24
                FROM public.f24_entries g WHERE g.company_id = p_company AND (v_f24_mov->(r.id::text)) ? g.id::text;
            END IF;
            IF v_f24 IS NOT NULL THEN
              SELECT sum((t->>'i')::numeric) INTO v_banca_f24 FROM jsonb_array_elements(v_f24) t;
              v_righe := public.contabilita_riga(k->>v_banca, 'avere', tot, NULL)
                      || public.contabilita_riga(k->>coalesce(v_da_verificare, v_costo_altro), 'dare', tot - v_banca_f24, 'differenza con i tributi dell''F24');
              FOR v_trib IN SELECT value AS t FROM jsonb_array_elements(v_f24) LOOP
                v_righe := v_righe || public.contabilita_riga(k->>private.contabilita_ruolo_tributo_segno(k, v_trib.t->>'t', (v_trib.t->>'i')::numeric, (v_trib.t->>'c')::boolean), 'dare',
                  (v_trib.t->>'i')::numeric, concat_ws(' ', 'tributo', v_trib.t->>'t', v_trib.t->>'d'));
              END LOOP;
              v_conto := '13.11';
              IF abs(tot - v_banca_f24) >= 0.01 AND NOT private.contabilita_deciso_a_mano(p_company, v_origine, e.id) THEN
                v_avvisi := v_avvisi || to_jsonb(format('Pagamento del %s (%s €): il suo F24 è di %s €. La differenza è su «Partite da verificare».',
                  to_char(r.entry_date, 'DD/MM/YYYY'), private.contabilita_euro(abs(r.amount)), private.contabilita_euro(v_banca_f24)));
              END IF;
            END IF;
          END IF;
          IF v_f24 IS NULL AND (v_conto = v_da_verificare OR (v_da_verificare IS NULL AND r.direction = 'entrata' AND v_conto = v_ricavo_altro AND r.cost_id IS NULL
               AND lower(coalesce(r.category, '')) !~ '(ricav|vendit|rimbors|interess|contribut)'))
             AND NOT private.contabilita_deciso_a_mano(p_company, v_origine, e.id) THEN
            v_dv := v_dv || jsonb_build_array(jsonb_build_object('u', r.direction = 'uscita', 'i', abs(r.amount),
              'dove', CASE WHEN v_conto = v_da_verificare THEN 'su «Partite da verificare»' ELSE 'fra gli altri ricavi (manca il conto «Partite da verificare», 13.90)' END,
              't', format('Movimento di prima nota del %s (%s €, «%s»): %s, va classificato.', to_char(r.entry_date, 'DD/MM/YYYY'), private.contabilita_euro(abs(r.amount)), coalesce(r.description, r.category, ''),
                CASE WHEN v_conto = v_da_verificare THEN 'su «Partite da verificare»' ELSE 'messo fra gli altri ricavi (manca il conto «Partite da verificare», 13.90)' END)));
          END IF;
$b$),
      ($a$        -- Già registrato: se il movimento è cambiato (importo, categoria, la fattura arrivata dopo che lo
        -- spiega) si storna e si rifà, come i documenti.
        SELECT s.* INTO v_viva FROM public.contabilita_scritture s
         WHERE s.company_id = p_company AND s.origine = v_origine AND s.origine_id = e.id
           AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
         ORDER BY s.created_at DESC LIMIT 1;
        IF v_viva.id IS NOT NULL THEN
          IF public.contabilita_righe_uguali(v_viva.id, v_righe) THEN s_gia := s_gia + 1; CONTINUE; END IF;
          -- revisioni automatiche delle provvisorie
          IF public.contabilita_rivedi_provvisoria(v_viva.id,v_righe,'Dati della fonte aggiornati: revisione della scrittura provvisoria') THEN
            n_rif:=n_rif+1; CONTINUE;
          END IF;
          PERFORM public.contabilita_storna_viva(p_company, v_origine, e.id, 'Movimento cambiato dopo la registrazione');
          n_rif := n_rif + 1;
        END IF;
$a$,
       $b$        -- Già registrato: se il movimento è cambiato (importo, categoria, data, la fattura arrivata dopo che lo
        -- spiega) la scrittura lo segue, come per i documenti.
        v_esito_viva := private.contabilita_allinea_viva(p_company, v_origine, e.id, e.data, v_righe, v_causale, coalesce(r.description, v_contro),
          r.reference_number, NULL, 'Movimento cambiato dopo la registrazione');
        IF v_esito_viva = 'uguale' THEN s_gia := s_gia + 1; CONTINUE; END IF;
        IF v_esito_viva IN ('rivista', 'stornata') THEN n_rif := n_rif + 1; END IF;
        IF v_esito_viva = 'rivista' THEN CONTINUE; END IF;
$b$),
      ($a$      ELSIF e.tipo = 'cedolini' THEN IF NOT private.paghe_fonte_automatica(p_company,e.data::date) THEN CONTINUE; END IF;
$a$,
       $b$      ELSIF e.tipo = 'cedolini' THEN
        -- Il mese lo dice l'identificativo: la data di registrazione può essere spostata.
        v_mese_ced := coalesce(private.contabilita_mese_cedolini(p_company, e.id, p_anno), e.data);
        IF NOT private.paghe_fonte_automatica(p_company, v_mese_ced) THEN CONTINUE; END IF;
$b$),
      ($a$AND h.anno = extract(year FROM e.data)::int AND h.mese = extract(month FROM e.data)::int
$a$,
       $b$AND h.anno = extract(year FROM v_mese_ced)::int AND h.mese = extract(month FROM v_mese_ced)::int
$b$),
      ($a$-- Il mese si registra una volta, ma i cedolini cambiano (una bozza emessa dopo, una correzione):
        -- se la scrittura viva non corrisponde più, si storna e si rifà.
        SELECT s.* INTO v_viva FROM public.contabilita_scritture s
         WHERE s.company_id = p_company AND s.origine = 'cedolini' AND s.origine_id = e.id
           AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
         ORDER BY s.created_at DESC LIMIT 1;
        IF v_viva.id IS NOT NULL THEN
          IF (SELECT jsonb_agg(jsonb_build_array(conto_id, dare, avere) ORDER BY conto_id, dare, avere) FROM public.contabilita_righe WHERE scrittura_id = v_viva.id)
             = (SELECT jsonb_agg(jsonb_build_array((x->>'conto_id')::uuid, coalesce((x->>'dare')::numeric, 0), coalesce((x->>'avere')::numeric, 0))
                                 ORDER BY (x->>'conto_id')::uuid, coalesce((x->>'dare')::numeric, 0), coalesce((x->>'avere')::numeric, 0))
                  FROM jsonb_array_elements(v_righe) x) THEN
            s_gia := s_gia + 1; CONTINUE;
          END IF;
          IF r.n>0 AND public.contabilita_rivedi_provvisoria(v_viva.id,v_righe,'Cedolini del mese aggiornati') THEN
            n_rif:=n_rif+1; CONTINUE;
          END IF;
          PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, v_viva.data_registrazione),
            'Storno n. ' || v_viva.numero || '/' || v_viva.esercizio, 'Cedolini del mese cambiati', NULL, NULL,
            (SELECT jsonb_agg(jsonb_build_object('conto_id', conto_id, 'dare', avere, 'avere', dare, 'descrizione', descrizione) ORDER BY riga)
               FROM public.contabilita_righe WHERE scrittura_id = v_viva.id),
            'storno', v_viva.id, v_viva.id);
        END IF;
        IF r.n = 0 THEN CONTINUE; END IF;
$a$,
       $b$
        IF r.n = 0 THEN
          -- Tolti tutti i cedolini del mese: la loro scrittura si annulla.
          IF public.contabilita_storna_viva(p_company, v_origine, e.id, 'Cedolini del mese tolti') THEN n_rif := n_rif + 1; END IF;
          CONTINUE;
        END IF;
        -- Il mese si registra una volta, ma i cedolini cambiano (una bozza emessa dopo, una correzione).
        v_esito_viva := private.contabilita_allinea_viva(p_company, v_origine, e.id, v_mese_ced, v_righe, 'Cedolini del mese', r.n || ' cedolini di ' || to_char(v_mese_ced, 'MM/YYYY'),
          NULL, NULL, 'Cedolini del mese aggiornati');
        IF v_esito_viva = 'uguale' THEN s_gia := s_gia + 1; CONTINUE; END IF;
        IF v_esito_viva IN ('rivista', 'stornata') THEN n_rif := n_rif + 1; END IF;
        IF v_esito_viva = 'rivista' THEN CONTINUE; END IF;
$b$),
      ($a$        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, e.data), 'Cedolini del mese',
          r.n || ' cedolini di ' || to_char(e.data, 'MM/YYYY'),$a$,
       $b$        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, v_mese_ced), 'Cedolini del mese',
          r.n || ' cedolini di ' || to_char(v_mese_ced, 'MM/YYYY'),$b$),
      ($a$        v_conto := public.contabilita_ruolo_tributo(k, r.tributo_code, v_cedolini);
$a$,
       $b$        v_conto := private.contabilita_ruolo_tributo_segno(k, r.tributo_code, r.importo, private.contabilita_paghe_del_mese(p_company, make_date(r.anno, r.mese, 1)));
$b$),
      ($a$        SELECT s.* INTO v_viva FROM public.contabilita_scritture s
         WHERE s.company_id = p_company AND s.origine = v_origine AND s.origine_id = e.id
           AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
         ORDER BY s.created_at DESC LIMIT 1;
        IF v_viva.id IS NOT NULL THEN
          IF public.contabilita_righe_uguali(v_viva.id, v_righe) THEN s_gia := s_gia + 1; CONTINUE; END IF;
          IF public.contabilita_rivedi_provvisoria(v_viva.id, v_righe, 'F24 ricalcolato: è cambiato il conto del tributo') THEN
            n_rif := n_rif + 1; CONTINUE;
          END IF;
          PERFORM public.contabilita_storna_viva(p_company, v_origine, e.id, 'F24 ricalcolato: è cambiato il conto del tributo');
          n_rif := n_rif + 1;
        END IF;
$a$,
       $b$        v_esito_viva := private.contabilita_allinea_viva(p_company, v_origine, e.id, e.data, v_righe, 'Versamento F24', concat_ws(' ', 'F24', lpad(r.mese::text, 2, '0') || '/' || r.anno, r.tributo_code),
          r.tributo_code, NULL, 'F24 ricalcolato');
        IF v_esito_viva = 'uguale' THEN s_gia := s_gia + 1; CONTINUE; END IF;
        IF v_esito_viva IN ('rivista', 'stornata') THEN n_rif := n_rif + 1; END IF;
        IF v_esito_viva = 'rivista' THEN CONTINUE; END IF;
$b$),
      ($a$              v_rc_iva := round(v_rc_imp * 22 / 100, 2);
$a$,
       $b$              v_rc_iva := private.contabilita_rc_iva(p_company, r.aliquota_reverse_charge, r.righe, r.riepilogo_iva, v_rc_imp);
$b$),
      ($a$EXISTS(SELECT 1 FROM public.contabilita_scritture legacy WHERE legacy.company_id=p_company AND legacy.origine='fattura_ricevuta' AND legacy.origine_id=r.id AND legacy.storno_di IS NULL AND NOT EXISTS(SELECT 1 FROM public.contabilita_scritture reverse_entry WHERE reverse_entry.storno_di=legacy.id))$a$,
       $b$private.contabilita_ricevuta_storica(p_company,r.id)$b$),
      ($a$          v_avvisi := v_avvisi || to_jsonb(format('Fattura emessa %s del %s: c''è solo il totale (%s €), senza imponibile né IVA. Non è nel giornale.',
            r.numero, to_char(r.data_emissione, 'DD/MM/YYYY'), tot));
$a$,
       $b$          v_avvisi := v_avvisi || to_jsonb(format('Fattura emessa %s del %s: c''è solo il totale (%s €), senza imponibile né IVA. Non è nel giornale.',
            r.numero, to_char(r.data_emissione, 'DD/MM/YYYY'), private.contabilita_euro(tot)));
$b$),
      ($a$          v_avvisi := v_avvisi || to_jsonb(format('Fattura emessa %s del %s: %s € fra totale e imponibile più IVA, su «Partite da verificare».',
            r.numero, to_char(r.data_emissione, 'DD/MM/YYYY'), dif));
$a$,
       $b$          v_avvisi := v_avvisi || to_jsonb(format('Fattura emessa %s del %s: %s € fra totale e imponibile più IVA, su «Partite da verificare».',
            r.numero, to_char(r.data_emissione, 'DD/MM/YYYY'), private.contabilita_euro(dif)));
$b$),
      ($a$          v_avvisi := v_avvisi || to_jsonb(format('Fattura emessa %s del %s: %s € fra totale e imponibile più IVA, messi fra gli altri ricavi (manca il conto «Partite da verificare», 13.90).',
            r.numero, to_char(r.data_emissione, 'DD/MM/YYYY'), dif));
$a$,
       $b$          v_avvisi := v_avvisi || to_jsonb(format('Fattura emessa %s del %s: %s € fra totale e imponibile più IVA, messi fra gli altri ricavi (manca il conto «Partite da verificare», 13.90).',
            r.numero, to_char(r.data_emissione, 'DD/MM/YYYY'), private.contabilita_euro(dif)));
$b$),
      ($a$          v_avvisi := v_avvisi || to_jsonb(format('Fattura emessa %s del %s: sconto in fattura di %s € lasciato a riduzione del ricavo (manca il conto dei crediti d''imposta).',
            r.numero, to_char(r.data_emissione, 'DD/MM/YYYY'), v_sconto));
$a$,
       $b$          v_avvisi := v_avvisi || to_jsonb(format('Fattura emessa %s del %s: sconto in fattura di %s € lasciato a riduzione del ricavo (manca il conto dei crediti d''imposta).',
            r.numero, to_char(r.data_emissione, 'DD/MM/YYYY'), private.contabilita_euro(v_sconto)));
$b$),
      ($a$            v_avvisi := v_avvisi || to_jsonb(format('Fattura ricevuta %s del %s: c''è solo il totale (%s €), senza imponibile né IVA. Non è nel giornale.',
              r.numero_fattura, to_char(r.data_fattura, 'DD/MM/YYYY'), tot));
$a$,
       $b$            v_avvisi := v_avvisi || to_jsonb(format('Fattura ricevuta %s del %s: c''è solo il totale (%s €), senza imponibile né IVA. Non è nel giornale.',
              r.numero_fattura, to_char(r.data_fattura, 'DD/MM/YYYY'), private.contabilita_euro(tot)));
$b$),
      ($a$                v_avvisi := v_avvisi || to_jsonb(format('Fattura ricevuta %s del %s: %s € fra totale e imponibile più IVA, su «Partite da verificare».',
                  r.numero_fattura, to_char(r.data_fattura, 'DD/MM/YYYY'), dif));
$a$,
       $b$                v_avvisi := v_avvisi || to_jsonb(format('Fattura ricevuta %s del %s: %s € fra totale e imponibile più IVA, su «Partite da verificare».',
                  r.numero_fattura, to_char(r.data_fattura, 'DD/MM/YYYY'), private.contabilita_euro(dif)));
$b$),
      ($a$                v_avvisi := v_avvisi || to_jsonb(format('Fattura ricevuta %s del %s: %s € fra totale e imponibile più IVA, messi fra gli oneri diversi (manca il conto «Partite da verificare», 13.90).',
                  r.numero_fattura, to_char(r.data_fattura, 'DD/MM/YYYY'), dif));
$a$,
       $b$                v_avvisi := v_avvisi || to_jsonb(format('Fattura ricevuta %s del %s: %s € fra totale e imponibile più IVA, messi fra gli oneri diversi (manca il conto «Partite da verificare», 13.90).',
                  r.numero_fattura, to_char(r.data_fattura, 'DD/MM/YYYY'), private.contabilita_euro(dif)));
$b$),
      ($a$to_char(r.entry_date, 'DD/MM/YYYY'), abs(r.amount), v_conto, coalesce(v_da_verificare,$a$,
       $b$to_char(r.entry_date, 'DD/MM/YYYY'), private.contabilita_euro(abs(r.amount)), v_conto, coalesce(v_da_verificare,$b$),
      ($a$  RETURN jsonb_build_object(
    'fatture_emesse', n_em,$a$,
       $b$  v_giro := jsonb_build_object(
    'fatture_emesse', n_em,$b$),
      ($a$    'avvisi', v_avvisi);$a$,
       $b$    'avvisi', v_avvisi || private.contabilita_avvisi_da_classificare(v_dv));
  -- L'esito resta scritto anche quando si preme «Aggiorna adesso»: lo scriveva solo il giro automatico, e un avviso
  -- appena sistemato restava nella pagina fino al giro dopo.
  IF p_solo IS NULL THEN
    INSERT INTO public.contabilita_esercizi (company_id, anno, generato_il, generato_esito, aggiornato_il)
    VALUES (p_company, p_anno, now(), v_giro, now())
    ON CONFLICT (company_id, anno) DO UPDATE SET generato_il = now(), generato_esito = EXCLUDED.generato_esito, aggiornato_il = now();
  END IF;
  RETURN v_giro;$b$)
    ) t(prima, dopo)
  LOOP
    IF (length(v_def) - length(replace(v_def, x.prima, ''))) / length(x.prima) <> 1 THEN
      RAISE EXCEPTION 'contabilita_generatore: il punto «%» non c''è una volta sola in %', left(btrim(x.prima), 80), v_dove;
    END IF;
    v_def := replace(v_def, x.prima, x.dopo);
  END LOOP;
  IF v_ristretta THEN
    FOREACH v_nome IN ARRAY v_nomi LOOP
      v_def := replace(v_def, 'public.contabilita_' || v_nome || '(', 'private.contabilita_' || v_nome || '(');
    END LOOP;
  END IF;
  EXECUTE v_def;
 END LOOP;

 -- Il testo da cui il controllo commerciale ricostruirebbe la funzione. In un database che vive da tempo è rimasto
 -- indietro (altre correzioni hanno cambiato solo le copie vive), quindi lì i punti non si cercano: prende il corpo
 -- della copia ufficiale appena corretta. Intestazione e impostazioni restano le sue.
 IF v_n IS NOT NULL AND to_regclass('private.commercial_rpc_versions') IS NOT NULL THEN
   SELECT p.prosrc INTO v_def FROM pg_proc p WHERE p.oid = to_regprocedure(format('private.commercial_raw_rpc_%s(uuid,integer,uuid)', v_n));
   UPDATE private.commercial_rpc_versions v
      SET original_definition = left(v.original_definition, strpos(v.original_definition, 'AS $function$') + 12) || v_def || E'$function$\n'
    WHERE v.signature = 'contabilita_genera_da_documenti(uuid,integer,uuid)' AND strpos(v.original_definition, 'AS $function$') > 0;
 END IF;
END
$contabilita_generatore$;

-- Il conto della fattura scelto a mano passa da due funzioni sue: stessa aliquota e stesso conto proposto,
-- altrimenti il giro successivo rimetterebbe mano alla scrittura.
DO $conto_fattura$
DECLARE v_def text; x record; v_n int;
BEGIN
  FOR x IN
    SELECT * FROM (VALUES
      ('private.fattura_conto_generale_genera(uuid,integer,uuid)', $a$round(v_rc_imp * 22 / 100, 2)$a$,
       $b$private.contabilita_rc_iva(p_company, r.aliquota_reverse_charge, r.righe, r.riepilogo_iva, v_rc_imp)$b$),
      ('private.fattura_conto_generale_genera(uuid,integer,uuid)', $a$EXISTS(SELECT 1 FROM public.contabilita_scritture legacy WHERE legacy.company_id=p_company AND legacy.origine='fattura_ricevuta' AND legacy.origine_id=r.id AND legacy.storno_di IS NULL AND NOT EXISTS(SELECT 1 FROM public.contabilita_scritture reverse_entry WHERE reverse_entry.storno_di=legacy.id))$a$,
       $b$private.contabilita_ricevuta_storica(p_company,r.id)$b$),
      ('private.fattura_conto_generale_contesto(uuid,uuid,boolean)', $a$EXISTS(SELECT 1 FROM public.contabilita_scritture legacy WHERE legacy.company_id=p_company AND legacy.origine='fattura_ricevuta' AND legacy.origine_id=p_fattura AND legacy.storno_di IS NULL AND NOT EXISTS(SELECT 1 FROM public.contabilita_scritture reverse_entry WHERE reverse_entry.storno_di=legacy.id))$a$,
       $b$private.contabilita_ricevuta_storica(p_company,p_fattura)$b$)
    ) t(funzione, prima, dopo)
  LOOP
    IF to_regprocedure(x.funzione) IS NULL THEN CONTINUE; END IF;
    v_def := pg_get_functiondef(x.funzione::regprocedure);
    IF strpos(v_def, x.dopo) > 0 THEN CONTINUE; END IF;
    v_n := (length(v_def) - length(replace(v_def, x.prima, ''))) / length(x.prima);
    IF v_n <> 1 THEN RAISE EXCEPTION '%: il punto «%» c''è % volte', x.funzione, left(x.prima, 60), v_n; END IF;
    EXECUTE replace(v_def, x.prima, x.dopo);
  END LOOP;
END $conto_fattura$;
