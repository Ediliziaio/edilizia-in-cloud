-- P0-3 dell'audit del 30/11/2026: la conferma manuale deve rifiutare
-- l'impossibile.
--
-- Provato dall'audit in transazione annullata, sulla produzione:
--   liquidazione_iva_conferma(scavolo, 2026, 1,
--     {"totali_registro":true,"vp2":-999999,"vp3":-888888,"vp4":-7,"vp5":-3})
--   → PASSATA, e il file LIPE che ne usciva superava la validazione XSD.
-- L'unico controllo su VP2–VP5 era `abs(valore) < 1e12`: il segno non era
-- vincolato da nulla, in tutta la catena.
--
-- La regola dei segni esiste già nel prodotto, in `src/lib/contabilita/lipeXml.ts`:
-- `RIGHI_FIRMATI` (il tracciato ammette il segno) e `RIGHI_POSITIVI` (non lo
-- ammette). Qui non se ne scrive una seconda: `lipe_rigo_motivo` rilegge quegli
-- stessi nomi, e il test `lipeRighiSegni` controlla che i due posti non si
-- contraddicano — ogni rigo che il tracciato vuole positivo è positivo anche
-- qui, e VP9 resta firmato in entrambi (il credito dell'anno precedente si può
-- estromettere, e allora è negativo).
--
-- Dove invece questo controllo è PIÙ STRETTO del tracciato, e va saputo: su
-- VP2–VP5 il tracciato IVP18 accetta il segno, e che un VP2 negativo esca
-- valido contro lo XSD ufficiale è provato in `lipeSchema` («persona fisica,
-- imponibile negativo»). Il generatore del file resta quindi com'è: un file che
-- la norma ammette si deve poter produrre. Ma chi scrive quei quattro righi a
-- mano li copia dal registro IVA, dove sono ammontari del periodo: lì un
-- negativo è un errore di trascrizione, e la conferma lo rifiuta. Se un giorno
-- un periodo vero avesse note di credito prevalenti su VP2–VP5, questo è il
-- controllo da rivedere — col commercialista, non da soli.
--
-- `liquidazione_iva_righi` vive solo nel database (non ha un file che la
-- contenga: è il P1 «B7» dell'audit, che resta aperto): si modifica per
-- sostituzione puntuale, che se l'ancora non c'è più si ferma invece di passare
-- in silenzio. Idempotente.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- Il motivo per cui un rigo VP non può valere quel numero, o NULL se può.
-- Pura: non legge niente. Le due liste sono quelle di `lipeXml.ts`.
CREATE OR REPLACE FUNCTION public.lipe_rigo_motivo(p_rigo text, p_valore numeric)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $fn$
  WITH d AS (
    SELECT lower(btrim(coalesce(p_rigo, ''))) AS rigo,
           -- Il segno è ammesso solo qui: VP9, il credito dell'anno precedente,
           -- che può essere estromesso e allora va in negativo.
           ARRAY['vp9'] AS firmati,
           ARRAY['vp2','vp3','vp4','vp5','vp6_debito','vp6_credito','vp7','vp8',
                 'vp10','vp11','vp12','vp13','vp14_debito','vp14_credito'] AS positivi
  )
  SELECT CASE
    WHEN p_valore IS NULL THEN NULL
    -- Prima la grandezza, poi il segno: un rigo firmato non è un rigo senza
    -- limiti, e un numero da dodici cifre non sta nel tracciato in nessun caso.
    WHEN abs(p_valore) >= 1000000000000 THEN
      format('%s: l''importo è fuori dal tracciato della LIPE.', upper(d.rigo))
    WHEN d.rigo = ANY(d.firmati) THEN NULL
    WHEN d.rigo = ANY(d.positivi) AND p_valore < 0 THEN
      format('%s non ammette un importo negativo: %s. Controlla il totale sul registro IVA.%s',
             upper(split_part(d.rigo, '_', 1)),
             CASE d.rigo
               WHEN 'vp2' THEN 'è l''ammontare delle operazioni attive del periodo'
               WHEN 'vp3' THEN 'è l''ammontare delle operazioni passive del periodo'
               WHEN 'vp4' THEN 'è l''IVA esigibile del periodo'
               WHEN 'vp5' THEN 'è l''IVA detratta del periodo'
               ELSE 'i righi della LIPE sono ammontari' END,
             CASE WHEN d.rigo IN ('vp2','vp3','vp4','vp5')
                  THEN ' Se nel periodo prevalgono le note di credito, verifica la competenza con il commercialista.'
                  ELSE '' END)
    ELSE NULL
  END FROM d;
$fn$;

COMMENT ON FUNCTION public.lipe_rigo_motivo(text, numeric) IS
  'Perché un rigo VP non può valere quel numero (NULL se può). Le liste dei righi firmati e positivi sono quelle di src/lib/contabilita/lipeXml.ts.';

REVOKE ALL ON FUNCTION public.lipe_rigo_motivo(text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lipe_rigo_motivo(text, numeric) TO authenticated, service_role;

DO $patch$
DECLARE
  d text := pg_get_functiondef('public.liquidazione_iva_righi(uuid,integer,integer,jsonb)'::regprocedure);
  coppie text[][] := ARRAY[
    ARRAY[
      $v$  v_totali_registro boolean; v_campo text;$v$,
      $n$  v_totali_registro boolean; v_campo text; v_fuori_norma text;$n$
    ],
    ARRAY[
      $v$          'motivo', coalesce(v_motivo_registro || ' ', '') || 'Inserisci tutti i righi da VP2 a VP5 verificati sul registro IVA.');
      END IF;
    END LOOP;$v$,
      $n$          'motivo', coalesce(v_motivo_registro || ' ', '') || 'Inserisci tutti i righi da VP2 a VP5 verificati sul registro IVA.');
      END IF;
      -- Un numero possibile, non soltanto un numero: VP2–VP5 sono ammontari.
      v_fuori_norma := public.lipe_rigo_motivo(v_campo, (m ->> v_campo)::numeric);
      IF v_fuori_norma IS NOT NULL THEN
        RETURN jsonb_build_object('calcolabile', false, 'richiede_registro', true,
          'dal', v_dal, 'al', v_al, 'motivo', v_fuori_norma, 'anteprima', v_anteprima);
      END IF;
    END LOOP;$n$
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
      RAISE EXCEPTION 'P0-3: sostituzione % non trovata nel corpo di liquidazione_iva_righi', i;
    END IF;
  END LOOP;
  EXECUTE d;
END $patch$;
