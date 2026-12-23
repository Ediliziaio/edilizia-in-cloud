-- Confronto con la banca, saldi dopo la chiusura, apertura e chiusura protette.
--
-- 1. Con l'anno chiuso i saldi si riaprono all'01/01. Chi sommava tutte le scritture dall'inizio contava
--    due volte il riportato: confronto con la banca, cassa contanti e anticipi a fornitori del Controllo di
--    gestione. Ora si parte dall'ultima apertura viva.
-- 2. Il confronto con la banca guarda tutti i depositi bancari del piano (C.IV.1), non un conto solo: di là
--    si sommano già tutti i conti collegati.
-- 3. L'apertura e la chiusura nate dalla chiusura dell'esercizio non si stornano, modificano o eliminano da
--    sole: l'anno nuovo resterebbe senza saldi iniziali. Per correggerle si riapre l'esercizio.
--
-- Si sostituisce un punto solo nel corpo vivo delle funzioni, che deve comparire una volta. Si può rilanciare.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION private.contabilita_anno_partenza(p_company uuid, p_al date)
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT coalesce(max(s.esercizio), 0) FROM public.contabilita_scritture s
   WHERE s.company_id = $1 AND s.origine = 'apertura' AND s.data_registrazione <= $2
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
$function$;
REVOKE ALL ON FUNCTION private.contabilita_anno_partenza(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.contabilita_anno_partenza(uuid, date) TO authenticated, service_role;

DO $contabilita_saldi$
DECLARE
  x record; v_def text;
  c_guardia CONSTANT text := $g$  -- apertura_chiusura_protette
  IF s.origine IN ('apertura', 'chiusura') AND EXISTS (
    SELECT 1 FROM public.contabilita_esercizi e WHERE e.company_id = s.company_id AND e.chiuso_il IS NOT NULL
       AND e.anno = s.esercizio - CASE WHEN s.origine = 'apertura' THEN 1 ELSE 0 END) THEN
    RAISE EXCEPTION 'Questa scrittura nasce dalla chiusura: per correggerla riapri l''esercizio' USING ERRCODE = '22023';
  END IF;
$g$;
BEGIN
  FOR x IN
    SELECT * FROM (VALUES
      ('public.contabilita_quadratura_banca(uuid,date)', 'contabilita_anno_partenza',
       $a$coalesce(c.codice_standard, c.codice) = '06.01'$a$,
       $b$c.natura = 'attivo' AND c.voce_cee = 'C.IV.1'
     AND s.esercizio >= private.contabilita_anno_partenza(p_company, v_al)$b$),
      ('private.cg_saldo_cassa_contanti(uuid,date)', 'contabilita_anno_partenza',
       $a$c.natura='attivo' AND s.data_registrazione<=$2$a$,
       $b$c.natura='attivo' AND s.data_registrazione<=$2 AND s.esercizio>=private.contabilita_anno_partenza($1,$2)$b$),
      ('private.cg_anticipi_fornitori_al(uuid,date)', 'contabilita_anno_partenza',
       $a$s.data_registrazione<=$2 AND$a$,
       $b$s.data_registrazione<=$2 AND s.esercizio>=private.contabilita_anno_partenza($1,$2) AND$b$),
      ('public.contabilita_storna_scrittura(uuid,date,text)', 'apertura_chiusura_protette',
       $a$  IF btrim(coalesce(p_motivo, '')) = '' THEN$a$,
       c_guardia || $b$  IF btrim(coalesce(p_motivo, '')) = '' THEN$b$),
      ('public.contabilita_verifica_provvisoria(uuid,integer)', 'apertura_chiusura_protette',
       $a$  IF p_revisione IS NOT NULL AND s.revisione <> p_revisione THEN$a$,
       c_guardia || $b$  IF p_revisione IS NOT NULL AND s.revisione <> p_revisione THEN$b$)
    ) t(funzione, segno, prima, dopo)
  LOOP
    v_def := pg_get_functiondef(x.funzione::regprocedure);
    IF strpos(v_def, x.segno) > 0 THEN CONTINUE; END IF;
    IF (length(v_def) - length(replace(v_def, x.prima, ''))) / length(x.prima) <> 1 THEN
      RAISE EXCEPTION 'contabilita_saldi: in % il punto da sostituire non c''è una volta sola', x.funzione;
    END IF;
    EXECUTE replace(v_def, x.prima, x.dopo);
  END LOOP;
END
$contabilita_saldi$;
