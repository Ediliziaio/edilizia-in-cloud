-- L25 — L'aliquota del reverse charge si prende, non si presume.
--
-- Misurato sui dati veri di Edilizia Scavolo (company c573e3c4…), ottobre 2026:
--   il nostro VP4   32.815,76
--   quello trasmesso 26.695,76
--   scarto           +6.120,00
-- che è esattamente 34.000,00 × (22% − 4%): le due fatture in reverse charge
-- (GRASSI VINCENZO nr. 40 del 02/10 e nr. 41 del 12/10, natura N6.3, aliquota «0»
-- sul riepilogo e `aliquota_reverse_charge` NULL) venivano integrate al 22% per
-- via del `coalesce(a.aliquota_reverse_charge, 22)` dentro la CTE `rc`.
-- In edilizia il reverse charge dell'art. 17 c. 6 lett. a) e a-ter) viaggia al 4%
-- e al 10% quanto al 22%: presumere l'ordinaria sbaglia quasi sempre.
--
-- Da qui l'aliquota si prende, in quest'ordine:
--   1. `fatture_ricevute.aliquota_reverse_charge`, se indicata;
--   2. l'aliquota della riga del riepilogo, se maggiore di zero (alcuni fornitori
--      compilano il campo anche con natura N6);
--   3. il codice IVA fermo sulla riga (`codice_iva` / `codice`), risolto
--      sull'anagrafica `iva_codici` dell'azienda: è lì che vivono 4RE, 10RE, 22RE.
-- Dove resta ignota, la riga NON viene integrata: imposta zero, il documento
-- finisce in `reverse_charge_da_chiedere` e la liquidazione si ferma col motivo
-- scritto. Il motore ha già questa abitudine (`calcolabile: false`): meglio un
-- numero che manca di un numero inventato.
--
-- Niente scritture su `fatture_ricevute` (19.950 righe, 438 MB): si legge e basta.
--
-- Provato sui dati veri di Edilizia Scavolo, ottobre 2026, in transazioni annullate:
--   senza aliquota          VP4 25.335,76 — i 7.480 inventati non ci sono più, e i due
--                           documenti escono per nome in `reverse_charge_da_chiedere`
--   aliquota 4% sul documento  VP4 26.695,76 = quello trasmesso, al centesimo
--   codice IVA 4RE sulla riga  VP4 26.695,76, IVA reverse charge 1.360,00 = 34.000 × 4%
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $guardia$
BEGIN
  IF to_regclass('public.iva_codici') IS NULL THEN
    RAISE EXCEPTION 'manca public.iva_codici: applica prima 20290720100000_iva_codici_anagrafica';
  END IF;
END $guardia$;

-- Pura lettura dell'anagrafica: STABLE e non definer, così su `iva_codici` vale
-- la RLS di chi chiama. Dentro liquidazione_iva_periodo (SECURITY DEFINER) il
-- proprietario della tabella la legge comunque.
CREATE OR REPLACE FUNCTION public.iva_rc_aliquota(
  p_company_id uuid,
  p_aliquota_documento numeric,
  p_riga jsonb
) RETURNS numeric
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $fn$
  WITH r AS (
    SELECT CASE WHEN p_aliquota_documento > 0 THEN p_aliquota_documento END AS al_doc,
           nullif(btrim(coalesce(p_riga ->> 'aliquota', p_riga ->> 'aliquota_iva', '')), '') AS al_riga,
           upper(nullif(btrim(coalesce(p_riga ->> 'codice_iva', p_riga ->> 'codice', '')), '')) AS cod
  )
  SELECT coalesce(
    r.al_doc,
    CASE WHEN r.al_riga ~ '^[0-9]+(\.[0-9]+)?$' AND r.al_riga::numeric > 0
         THEN r.al_riga::numeric END,
    (SELECT k.aliquota FROM public.iva_codici k
      WHERE k.company_id = p_company_id
        AND k.codice = r.cod
        AND k.attivo
        AND k.aliquota > 0
      LIMIT 1)
  ) FROM r;
$fn$;

COMMENT ON FUNCTION public.iva_rc_aliquota(uuid, numeric, jsonb) IS
  'Aliquota di integrazione del reverse charge: documento, poi riga, poi codice IVA dell''anagrafica. NULL quando è ignota: in quel caso non si integra.';

REVOKE ALL ON FUNCTION public.iva_rc_aliquota(uuid, numeric, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.iva_rc_aliquota(uuid, numeric, jsonb) TO authenticated, service_role;

-- Il corpo di liquidazione_iva_periodo si modifica per sostituzioni puntuali, come ha
-- fatto 20290721170000 per il VP3: se un punto non c'è più (il corpo è cambiato sotto)
-- la migrazione si ferma invece di passare in silenzio. Idempotente: se il nuovo testo
-- c'è già, non fa niente.
DO $patch$
DECLARE
  d text := pg_get_functiondef('public.liquidazione_iva_periodo(uuid,text,integer,integer,integer)'::regprocedure);
  coppie text[][] := ARRAY[
    -- 1. acq_doc porta numero e fornitore: servono per dire QUALI documenti chiedono l'aliquota.
    ARRAY[
      $v$    SELECT f.id, f.data_fattura, f.imponibile_totale,$v$,
      $n$    SELECT f.id, f.numero_fattura, f.cedente_ragione_sociale AS fornitore, f.data_fattura, f.imponibile_totale,$n$
    ],
    -- 2. acq_righe porta la riga grezza: l'aliquota può stare lì, o il codice IVA.
    ARRAY[
      $v$           a.fattore * coalesce(public.num_da_json(r.value ->> 'imposta'), 0) AS imposta, a.detraibile_pct
    FROM acq_doc a$v$,
      $n$           a.fattore * coalesce(public.num_da_json(r.value ->> 'imposta'), 0) AS imposta, a.detraibile_pct, r.value AS riga
    FROM acq_doc a$n$
    ],
    ARRAY[
      $v$           a.fattore * coalesce(a.imponibile_totale, 0), a.fattore * coalesce(a.iva_totale, 0), a.detraibile_pct FROM acq_doc a$v$,
      $n$           a.fattore * coalesce(a.imponibile_totale, 0), a.fattore * coalesce(a.iva_totale, 0), a.detraibile_pct, NULL::jsonb FROM acq_doc a$n$
    ],
    -- 3. Il cuore: l'aliquota si prende, e dove non c'è non si integra.
    ARRAY[
      $v$    SELECT public.iva_aliquota_testo(coalesce(a.aliquota_reverse_charge, 22)) AS aliquota,
           (a.aliquota_reverse_charge IS NULL) AS presunta,
           a.id,
           r.imponibile,
           round(r.imponibile * coalesce(a.aliquota_reverse_charge, 22) / 100, 2) AS imposta, a.detraibile_pct$v$,
      $n$    SELECT coalesce(public.iva_aliquota_testo(
             public.iva_rc_aliquota(p_company_id, a.aliquota_reverse_charge, r.riga)), '—') AS aliquota,
           (public.iva_rc_aliquota(p_company_id, a.aliquota_reverse_charge, r.riga) IS NULL) AS ignota,
           a.id, a.numero_fattura, a.fornitore, a.data_fattura,
           r.imponibile,
           round(r.imponibile * coalesce(
             public.iva_rc_aliquota(p_company_id, a.aliquota_reverse_charge, r.riga), 0) / 100, 2) AS imposta, a.detraibile_pct$n$
    ],
    -- 4. Il contatore cambia nome perché cambia significato: non «presunta», «ignota».
    ARRAY[
      $v$      (SELECT count(DISTINCT id) FROM rc WHERE presunta) AS n_rc_presunta,$v$,
      $n$      (SELECT count(DISTINCT id) FROM rc WHERE ignota) AS n_rc_ignota,$n$
    ],
    -- 5. In uscita: il contatore col nome nuovo, l'elenco dei documenti da chiedere, e
    --    la vecchia chiave come alias, perché il cancello di liquidazione_iva_righi la legge.
    ARRAY[
      $v$                                    'reverse_charge_aliquota_presunta', t.n_rc_presunta,$v$,
      $n$                                    'reverse_charge_aliquota_presunta', t.n_rc_ignota,
                                    'reverse_charge_aliquota_ignota', t.n_rc_ignota,
                                    'reverse_charge_da_chiedere', coalesce((
                                      SELECT jsonb_agg(s.x ORDER BY s.x ->> 'data', s.x ->> 'numero')
                                        FROM (SELECT jsonb_build_object(
                                                       'id', q.id, 'numero', q.numero_fattura,
                                                       'data', q.data_fattura, 'fornitore', q.fornitore,
                                                       'imponibile', round(sum(q.imponibile), 2)) AS x
                                                FROM rc q WHERE q.ignota
                                               GROUP BY q.id, q.numero_fattura, q.data_fattura, q.fornitore) s),
                                      '[]'::jsonb),$n$
    ],
    -- 6. L'ipotesi dichiarata al lettore: non più «calcolate al 22%».
    ARRAY[
      $v$    || CASE WHEN (v_doc ->> 'n_rc_presunta')::int > 0 THEN jsonb_build_array(
         (v_doc ->> 'n_rc_presunta') || ' fatture in reverse charge senza aliquota di integrazione: calcolate al 22%. Il saldo non cambia (stessa IVA a debito e a credito), cambiano i righi dell''IVA esigibile e detratta')$v$,
      $n$    || CASE WHEN (v_doc ->> 'n_rc_ignota')::int > 0 THEN jsonb_build_array(
         (v_doc ->> 'n_rc_ignota') || ' fatture in reverse charge senza aliquota di integrazione: NON integrate, perché l''aliquota non si presume. Indicala sul documento — in edilizia (art. 17 c. 6 DPR 633/72) è spesso il 4% o il 10% — oppure metti il codice IVA sulla riga (4RE, 10RE, 22RE)')$n$
    ]
  ];
  i int;
  prima text;
BEGIN
  FOR i IN 1 .. array_length(coppie, 1) LOOP
    IF position(coppie[i][2] IN d) > 0 THEN CONTINUE; END IF;   -- già applicata
    prima := d;
    d := replace(d, coppie[i][1], coppie[i][2]);
    IF d = prima THEN
      RAISE EXCEPTION 'L25: sostituzione % non trovata nel corpo di liquidazione_iva_periodo', i;
    END IF;
  END LOOP;
  EXECUTE d;
END $patch$;

-- Il cancello di liquidazione_iva_righi continua a bloccare (legge la chiave alias),
-- ma il motivo che mostra al titolare non può più dire «presunta».
DO $motivo$
DECLARE
  d text := pg_get_functiondef('public.liquidazione_iva_righi(uuid,integer,integer,jsonb)'::regprocedure);
  vecchio constant text := $v$      THEN 'Nel registro ci sono fatture reverse charge con IVA calcolata a un’aliquota presunta.'$v$;
  nuovo   constant text := $n$      THEN 'Nel registro ci sono fatture reverse charge senza aliquota di integrazione: indicala sul documento o col codice IVA della riga.'$n$;
BEGIN
  IF position(nuovo IN d) > 0 THEN RETURN; END IF;
  IF position(vecchio IN d) = 0 THEN
    RAISE EXCEPTION 'L25: il motivo del reverse charge non è più quello atteso in liquidazione_iva_righi';
  END IF;
  EXECUTE replace(d, vecchio, nuovo);
END $motivo$;
