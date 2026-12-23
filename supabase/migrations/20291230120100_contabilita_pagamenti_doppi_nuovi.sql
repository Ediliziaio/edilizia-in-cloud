-- Pagamenti doppi: da qui in avanti non ne restano più.
--
-- 1. Il doppione nasce così: il pagamento della fattura e il movimento di prima nota sono già tutti e due nel
--    giornale, e solo dopo il movimento viene collegato al costo di quella fattura. Restavano vivi entrambi.
--    Ora, a importo identico, quello della fattura si storna da solo al giro successivo.
--    I doppioni che ci sono già al momento dell'applicazione NON si toccano: finiscono in un elenco
--    (private.contabilita_doppi_sospesi) e restano com'erano finché non si svuota l'elenco.
-- 2. Incassi da documento, ritenute subite e F24 cancellati escono dal giornale con uno storno, come il
--    resto. Al 22/12/2026 riguarda una sola scrittura, nell'azienda demo.
-- Si può rilanciare.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION private.contabilita_pagamento_in_prima_nota(p_scrittura uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
  -- Solo a importo identico: un acconto o una cifra diversa si guardano a mano.
  SELECT abs(sum(CASE WHEN pn.direction = 'uscita' THEN abs(pn.amount) ELSE -abs(pn.amount) END)
             - (SELECT sum(r.avere) FROM public.contabilita_righe r JOIN public.contabilita_conti c ON c.id = r.conto_id
                 WHERE r.scrittura_id = $1 AND c.natura = 'attivo')) < 0.01
    FROM public.contabilita_scritture s
    JOIN public.fatture_ricevute f ON f.id = s.origine_id AND f.company_id = s.company_id
    JOIN public.prima_nota_entries pn ON pn.company_id = f.company_id AND pn.cost_id = f.company_cost_id
     AND pn.invoice_id IS NULL AND pn.documento_fiscale_id IS NULL
    JOIN public.contabilita_scritture z ON z.company_id = f.company_id AND z.origine = 'prima_nota' AND z.origine_id = pn.id
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = z.id)
   WHERE s.id = $1 AND s.origine = 'pagamento'
$f$;
REVOKE ALL ON FUNCTION private.contabilita_pagamento_in_prima_nota(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.contabilita_pagamento_in_prima_nota(uuid) TO service_role;

DO $elenco$
BEGIN
  IF to_regclass('private.contabilita_doppi_sospesi') IS NOT NULL THEN RETURN; END IF;
  CREATE TABLE private.contabilita_doppi_sospesi (
    scrittura_id uuid PRIMARY KEY,
    company_id uuid NOT NULL
  );
  ALTER TABLE private.contabilita_doppi_sospesi ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON private.contabilita_doppi_sospesi FROM PUBLIC, anon, authenticated;
  INSERT INTO private.contabilita_doppi_sospesi
  SELECT s.id, s.company_id FROM public.contabilita_scritture s
   WHERE s.origine = 'pagamento'
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
     AND private.contabilita_pagamento_in_prima_nota(s.id);
END
$elenco$;

DO $contabilita_doppi$
DECLARE
  v_def text; x record; v_dove text; v_n text;
BEGIN
 -- Il numero delle copie interne cambia da un database all'altro: si legge dalla funzione pubblica.
 v_n := substring(pg_get_functiondef('public.contabilita_genera_da_documenti(uuid,integer,uuid)'::regprocedure)
                  from 'commercial_[a-z]+_rpc_([0-9]+)');
 -- Le due copie della funzione e quella da cui il controllo commerciale la ricostruisce restano uguali.
 FOREACH v_dove IN ARRAY CASE WHEN v_n IS NULL THEN ARRAY['public.contabilita_genera_da_documenti(uuid,integer,uuid)']
   ELSE ARRAY[format('private.commercial_raw_rpc_%s(uuid,integer,uuid)', v_n),
              format('private.commercial_rls_rpc_%s(uuid,integer,uuid)', v_n), 'originale'] END LOOP
  IF v_dove = 'originale' THEN
    SELECT original_definition INTO v_def FROM private.commercial_rpc_versions
     WHERE signature = 'contabilita_genera_da_documenti(uuid,integer,uuid)';
  ELSE
    v_def := pg_get_functiondef(v_dove::regprocedure);
  END IF;
  IF v_def IS NULL OR strpos(v_def, 'pagamento_gia_in_prima_nota') > 0 THEN CONTINUE; END IF;
  FOR x IN
    SELECT * FROM (VALUES
      ($a$'incasso', 'prima_nota', 'pagamento_banca')
     AND (p_solo IS NULL$a$,
       $b$'incasso', 'prima_nota', 'pagamento_banca', 'incasso_documento', 'ritenuta_subita', 'f24')
     AND (p_solo IS NULL$b$),
      ($a$       WHEN 'pagamento_banca' THEN EXISTS(SELECT 1 FROM public.bank_reconciliations br$a$,
       $b$              -- pagamento_gia_in_prima_nota: lo stesso pagamento è vivo dalla prima nota del costo.
              AND (EXISTS (SELECT 1 FROM private.contabilita_doppi_sospesi ds WHERE ds.scrittura_id = s.id)
                   OR private.contabilita_pagamento_in_prima_nota(s.id) IS NOT TRUE)
       WHEN 'pagamento_banca' THEN EXISTS(SELECT 1 FROM public.bank_reconciliations br$b$),
      ($a$       WHEN 'incasso' THEN EXISTS (SELECT 1 FROM public.invoice_payments p$a$,
       $b$       WHEN 'incasso_documento' THEN EXISTS (SELECT 1 FROM public.prima_nota_entries p WHERE p.id = s.origine_id
              AND p.company_id = p_company AND p.documento_fiscale_id IS NOT NULL AND p.amount <> 0)
       WHEN 'ritenuta_subita' THEN EXISTS (SELECT 1 FROM public.documenti_fiscali d WHERE d.id = s.origine_id
              AND d.company_id = p_company AND d.deleted_at IS NULL AND d.stato = 'pagata' AND coalesce(d.ritenuta_importo, 0) > 0)
       WHEN 'f24' THEN EXISTS (SELECT 1 FROM public.f24_entries f WHERE f.id = s.origine_id
              AND f.company_id = p_company AND f.stato = 'pagato' AND coalesce(f.importo, 0) <> 0)
       WHEN 'incasso' THEN EXISTS (SELECT 1 FROM public.invoice_payments p$b$)
    ) t(prima, dopo)
  LOOP
    IF (length(v_def) - length(replace(v_def, x.prima, ''))) / length(x.prima) <> 1 THEN
      RAISE EXCEPTION 'contabilita_doppi: il punto «%» non c''è una volta sola', left(x.prima, 60);
    END IF;
    v_def := replace(v_def, x.prima, x.dopo);
  END LOOP;
  IF v_dove = 'originale' THEN
    UPDATE private.commercial_rpc_versions SET original_definition = v_def
     WHERE signature = 'contabilita_genera_da_documenti(uuid,integer,uuid)';
  ELSE
    EXECUTE v_def;
  END IF;
 END LOOP;
END
$contabilita_doppi$;
