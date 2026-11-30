-- L11 — Il termine della detrazione, e l'avviso su una fattura fuori termine.
--
-- NORMA, RILETTA SU FONTE PRIMARIA (Normattiva, 30/11/2026)
-- Il D.Lgs. 7 agosto 2026 n. 148 esiste (GU n. 185 dell'11/08/2026, suppl. ord. n. 30,
-- in vigore dal 12/08/2026) e il suo art. 12, «Detrazione», dice alla lettera:
--   c. 1 a) all'art. 19, comma 1, secondo periodo, le parole «all'anno» sono sostituite
--          dalle seguenti «al secondo anno successivo a quello»;
--   c. 1 b) all'art. 25, primo comma, le parole «all'anno di ricezione della fattura e con
--          riferimento al medesimo anno» sono sostituite da «al secondo anno successivo a
--          quello di ricezione della fattura».
-- Quindi la detrazione si esercita al più tardi con la dichiarazione relativa al SECONDO
-- anno successivo a quello in cui il diritto è sorto: per un diritto del 2026, la
-- dichiarazione del 2028, da presentare entro il 30 aprile 2029.
--   https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2026;148~art12
-- Il §3.9 dell'analisi normativa avvertiva di essersi fermata a fonti secondarie: il testo
-- letterale dell'art. 12 conferma quello che diceva.
--
-- QUELLO CHE RESTA APERTO, E CHE QUI NON SI DECIDE
-- Il §3.2 chiedeva se ci sia una norma transitoria. Non c'è, negli articoli letti: l'art. 12
-- non ne contiene, e il Titolo XII («Disposizioni di coordinamento e finali», artt. 35, 36 e
-- 37) parla d'altro — l'art. 37 è la sola entrata in vigore. Non sono stati letti gli artt.
-- 2-11 e 13-34. Perciò, per un diritto sorto fino al 2025 — il cui termine vecchio (30 aprile
-- dell'anno dopo) era già scaduto il 12/08/2026 — NESSUNO qui può dire se il termine nuovo
-- lo recuperi. Quel caso prende lo stato `termine_incerto`, con l'avvertenza scritta accanto:
-- è una domanda al commercialista, non una decisione del software.
-- Dal 2026 in poi il dubbio non c'è: il termine vecchio di un diritto del 2026 scadeva il
-- 30/04/2027, cioè era ancora aperto quando il correttivo è entrato in vigore.
--
-- L'unica data di questo lotto NON riletta su fonte primaria è il 30 aprile come termine
-- della dichiarazione IVA annuale (art. 8 DPR 322/1998): è scritto nel commento della
-- funzione perché chi la rilegge sappia dove guardare.
--
-- Sui dati veri di produzione, al 30/11/2026, la regola classifica così le fatture ricevute
-- con imposta: 6.224 in termine (14 aziende), 3.060 fuori termine (3 aziende, 1.163.316,39 €
-- di imposta) e 7.445 a termine incerto (8 aziende, 3.291.436,90 €). Su Edilizia Scavolo
-- l'elenco è vuoto: le sue fatture sono tutte del 2026.
--
-- Nessuna scrittura: lo stato si deduce in lettura dalla data della fattura.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION public.iva_detrazione_scadenza(p_anno_diritto integer)
RETURNS date LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $fn$
  SELECT CASE WHEN p_anno_diritto IS NULL THEN NULL ELSE make_date(p_anno_diritto + 3, 4, 30) END;
$fn$;

COMMENT ON FUNCTION public.iva_detrazione_scadenza(integer) IS
  'Ultimo giorno utile per detrarre: 30 aprile del terzo anno dopo quello in cui il diritto è sorto (dichiarazione del secondo anno successivo, art. 19 c. 1 DPR 633/72 dal D.Lgs. 148/2026). Il 30 aprile è il termine ordinario della dichiarazione IVA annuale (art. 8 DPR 322/1998): è l''unica data di questo lotto non riletta su fonte primaria.';

REVOKE ALL ON FUNCTION public.iva_detrazione_scadenza(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.iva_detrazione_scadenza(integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.iva_detrazione_stato(p_anno_diritto integer, p_oggi date DEFAULT current_date)
RETURNS text LANGUAGE sql STABLE SET search_path TO 'public' AS $fn$
  WITH d AS (
    SELECT p_anno_diritto AS anno, coalesce(p_oggi, current_date) AS oggi,
           public.iva_detrazione_scadenza(p_anno_diritto) AS nuova,
           make_date(p_anno_diritto + 1, 4, 30) AS vecchia
  )
  SELECT CASE
    WHEN anno IS NULL THEN 'da_verificare'
    WHEN oggi > nuova THEN 'fuori_termine'
    WHEN anno <= 2025 AND oggi > vecchia THEN 'termine_incerto'
    WHEN oggi > nuova - 90 THEN 'in_scadenza'
    ELSE 'in_termine'
  END FROM d;
$fn$;

COMMENT ON FUNCTION public.iva_detrazione_stato(integer, date) IS
  'in_termine / in_scadenza (ultimi 90 giorni) / fuori_termine / termine_incerto. «Incerto» è il diritto sorto fino al 2025, il cui termine vecchio era già scaduto il 12/08/2026: il D.Lgs. 148/2026 non ha norma transitoria, quindi non si decide da qui.';

REVOKE ALL ON FUNCTION public.iva_detrazione_stato(integer, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.iva_detrazione_stato(integer, date) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.iva_detrazione_termini(
  p_company_id uuid, p_oggi date DEFAULT current_date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE
  v_oggi date := coalesce(p_oggi, current_date);
  v_out jsonb;
BEGIN
  IF public.contabilita_puo_leggere(p_company_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  WITH f AS (
    SELECT r.id, r.numero_fattura, r.data_fattura, r.cedente_ragione_sociale AS fornitore,
           extract(year from r.data_fattura)::int AS anno_diritto,
           round(coalesce(r.iva_totale, 0), 2) AS imposta,
           round(coalesce(r.imponibile_totale, 0), 2) AS imponibile,
           public.iva_detrazione_scadenza(extract(year from r.data_fattura)::int) AS scadenza,
           public.iva_detrazione_stato(extract(year from r.data_fattura)::int, v_oggi) AS stato
      FROM public.fatture_ricevute r
     WHERE r.company_id = p_company_id
       AND r.stato IN ('non_letta', 'letta', 'contabilizzata')
       AND coalesce(r.iva_totale, 0) <> 0
  )
  SELECT jsonb_build_object(
    'oggi', v_oggi,
    'norma', 'Art. 19 c. 1 e art. 25 c. 1 DPR 633/72, come modificati dall''art. 12 c. 1 lett. a) e b) del D.Lgs. 7 agosto 2026 n. 148, in vigore dal 12/08/2026: la detrazione si esercita al più tardi con la dichiarazione relativa al secondo anno successivo a quello in cui il diritto è sorto.',
    'avvertenza_termine_incerto', 'Il D.Lgs. 148/2026 non ha norma transitoria (letti su Normattiva gli artt. 1, 12, 35, 36 e 37): per i diritti sorti fino al 2025, il cui termine vecchio era già scaduto quando il correttivo è entrato in vigore, non si può dire se il termine nuovo li recuperi. Vanno chiesti al commercialista, non decisi da qui.',
    'riepilogo', coalesce((
      SELECT jsonb_agg(jsonb_build_object('stato', s.stato, 'documenti', s.n,
               'imponibile', s.imp, 'imposta', s.iva) ORDER BY s.stato)
        FROM (SELECT stato, count(*) AS n, round(sum(imponibile), 2) AS imp, round(sum(imposta), 2) AS iva
                FROM f WHERE stato <> 'in_termine' GROUP BY stato) s), '[]'::jsonb),
    'documenti', coalesce((
      SELECT jsonb_agg(to_jsonb(x) ORDER BY x.data_fattura, x.numero_fattura)
        FROM (SELECT * FROM f WHERE stato <> 'in_termine'
               ORDER BY data_fattura, numero_fattura LIMIT 500) x), '[]'::jsonb),
    'oltre_i_500', greatest((SELECT count(*) FROM f WHERE stato <> 'in_termine') - 500, 0)
  ) INTO v_out;
  RETURN v_out;
END;
$fn$;

COMMENT ON FUNCTION public.iva_detrazione_termini(uuid, date) IS
  'Gli acquisti con IVA il cui termine di detrazione è scaduto, incerto o in scadenza, col motivo e la norma. Anno del diritto: quello della data della fattura (art. 19, effettuazione), che non è mai dopo l''anno di ricezione dell''art. 25: è il limite più prudente dei due.';

REVOKE ALL ON FUNCTION public.iva_detrazione_termini(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.iva_detrazione_termini(uuid, date) TO authenticated, service_role;

-- Il motore conta i documenti fuori termine e quelli a termine incerto, come già conta gli
-- acquisti senza data di ricezione. Sostituzioni puntuali con guardia: se un punto non c'è
-- più, la migrazione si ferma.
DO $patch$
DECLARE
  d text := pg_get_functiondef('public.liquidazione_iva_periodo(uuid,text,integer,integer,integer)'::regprocedure);
  coppie text[][] := ARRAY[
    ARRAY[
      $v$           (f.ricezione_origine = 'da_verificare') AS da_verificare$v$,
      $n$           (f.ricezione_origine = 'da_verificare') AS da_verificare,
           public.iva_detrazione_stato(extract(year from f.data_fattura)::int) AS termine_detrazione$n$
    ],
    ARRAY[
      $v$      (SELECT count(*) FROM acq_doc WHERE da_verificare) AS n_da_verificare,$v$,
      $n$      (SELECT count(*) FROM acq_doc WHERE da_verificare) AS n_da_verificare,
      (SELECT count(*) FROM acq_doc WHERE termine_detrazione = 'fuori_termine') AS n_fuori_termine,
      (SELECT count(*) FROM acq_doc WHERE termine_detrazione = 'termine_incerto') AS n_termine_incerto,$n$
    ],
    ARRAY[
      $v$                                    'acquisti_ricezione_da_verificare', t.n_da_verificare,$v$,
      $n$                                    'acquisti_ricezione_da_verificare', t.n_da_verificare,
                                    'acquisti_fuori_termine_detrazione', t.n_fuori_termine,
                                    'acquisti_termine_detrazione_incerto', t.n_termine_incerto,$n$
    ]
  ];
  i int; prima text;
BEGIN
  FOR i IN 1 .. array_length(coppie, 1) LOOP
    IF position(coppie[i][2] IN d) > 0 THEN CONTINUE; END IF;
    prima := d;
    d := replace(d, coppie[i][1], coppie[i][2]);
    IF d = prima THEN RAISE EXCEPTION 'L11: sostituzione % non trovata in liquidazione_iva_periodo', i; END IF;
  END LOOP;
  EXECUTE d;
END $patch$;

-- Un periodo che contiene un acquisto fuori termine non si conferma in silenzio.
DO $cancello$
DECLARE
  d text := pg_get_functiondef('public.liquidazione_iva_righi(uuid,integer,integer,jsonb)'::regprocedure);
  vecchio constant text := $v$    WHEN coalesce((b #>> '{documenti,acquisti_senza_data_ricezione}')::int, 0) > 0$v$;
  nuovo   constant text := $n$    WHEN coalesce((b #>> '{documenti,acquisti_fuori_termine_detrazione}')::int, 0) > 0
      THEN 'Nel periodo ci sono acquisti il cui termine di detrazione è scaduto (art. 19 c. 1 DPR 633/72): togli la detrazione o chiedi al commercialista.'
    WHEN coalesce((b #>> '{documenti,acquisti_senza_data_ricezione}')::int, 0) > 0$n$;
BEGIN
  IF position(nuovo IN d) > 0 THEN RETURN; END IF;
  IF position(vecchio IN d) = 0 THEN
    RAISE EXCEPTION 'L11: il cancello degli acquisti senza data di ricezione non è più quello atteso';
  END IF;
  EXECUTE replace(d, vecchio, nuovo);
END $cancello$;
