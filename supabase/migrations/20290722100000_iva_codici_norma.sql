-- Il titolo di inapplicabilità nel registro IVA (30/11/2026, lotto L17).
--
-- Artt. 23 e 25 DPR 633/1972 (testo vigente fino al 31/12/2026, letto su
-- Normattiva con vigenza al 30/11/2026): per le operazioni dell'art. 21 c. 6 e
-- 6-bis il registro riporta, «in luogo dell'ammontare dell'imposta, il titolo
-- di inapplicabilità di essa» e, eventualmente, la relativa norma. Fin qui il
-- registro stampava la natura SDI (N1, N4…), che è un codice del tracciato
-- della fattura elettronica, non un titolo di legge.
--
-- Qui nasce soltanto il campo `norma` sui codici IVA. Il titolo («Operazione
-- esente», «Inversione contabile»…) si ricava dal regime del codice, in
-- `src/lib/contabilita/titoloInapplicabilita.ts`, che compone la riga del
-- registro. Il testo della norma è quello del DPR 633/1972, scritto come lo
-- scrive il modulo dei riferimenti datati (lotto L10): quando quel modulo
-- deciderà quale testo vale a quale data, il campo resta la scelta
-- dell'azienda e la data dell'operazione sceglie la versione.
--
-- NULL = nessuna norma: un codice senza norma non ne inventa una, e il
-- registro lo dice.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

ALTER TABLE public.iva_codici ADD COLUMN IF NOT EXISTS norma text;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'iva_codici_norma_lunghezza' AND conrelid = 'public.iva_codici'::regclass) THEN
    ALTER TABLE public.iva_codici ADD CONSTRAINT iva_codici_norma_lunghezza
      CHECK (norma IS NULL OR length(btrim(norma)) BETWEEN 1 AND 160);
  END IF;
END $$;
COMMENT ON COLUMN public.iva_codici.norma IS
  'Norma di riferimento del titolo di inapplicabilità (artt. 23 c. 3 e 25 c. 1 DPR 633/72), es. «art. 10 DPR 633/1972». NULL = nessuna: il registro lo segnala, non la inventa.';

-- ---------------------------------------------------------------------------
-- Insieme standard, con la norma. Stessi 14 codici di 20290720100000.
-- Gli imponibili (4, 10, 22, ND*) non hanno titolo di inapplicabilità: l'imposta
-- c'è. FCI (fuori campo, N2.2) resta senza norma: «fuori campo» copre casi
-- diversi (artt. 2, 3, 4, 5, 7-bis…) e nessun articolo vale per tutti.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.iva_codici_standard()
RETURNS TABLE(codice text, descrizione text, aliquota numeric, lato text, regime text, detraibile numeric, natura text, registro text, norma text)
LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $function$
  VALUES
    ('4',    'IVA 4%',                                     4::numeric,   'entrambi', 'imponibile',     100::numeric, NULL::text, NULL::text, NULL::text),
    ('10',   'IVA 10%',                                    10::numeric,  'entrambi', 'imponibile',     100::numeric, NULL,  NULL,  NULL),
    ('22',   'IVA 22%',                                    22::numeric,  'entrambi', 'imponibile',     100::numeric, NULL,  NULL,  NULL),
    ('4RE',  'Reverse charge edilizia art. 17 c. 6 — 4%',  4::numeric,   'entrambi', 'reverse_charge', 100::numeric, 'N6.7', 'reverse_charge', 'art. 17, c. 6, lett. a) e a-ter), DPR 633/1972'),
    ('10RE', 'Reverse charge edilizia art. 17 c. 6 — 10%', 10::numeric,  'entrambi', 'reverse_charge', 100::numeric, 'N6.7', 'reverse_charge', 'art. 17, c. 6, lett. a) e a-ter), DPR 633/1972'),
    ('22RE', 'Reverse charge edilizia art. 17 c. 6 — 22%', 22::numeric,  'entrambi', 'reverse_charge', 100::numeric, 'N6.7', 'reverse_charge', 'art. 17, c. 6, lett. a) e a-ter), DPR 633/1972'),
    ('CE22', 'Acquisto intra CEE di beni 22%',             22::numeric,  'entrambi', 'intra_beni',     100::numeric, NULL,  'autofatture', 'artt. 46 e 47 D.L. 331/1993'),
    ('CS22', 'Acquisto intra CEE di servizi 22%',          22::numeric,  'entrambi', 'intra_servizi',  100::numeric, NULL,  'autofatture', 'art. 17, c. 2, DPR 633/1972'),
    ('ES10', 'Esente art. 10',                             NULL::numeric,'entrambi', 'esente',         100::numeric, 'N4',  NULL,  'art. 10 DPR 633/1972'),
    ('EL15', 'Escluso art. 15',                            NULL::numeric,'entrambi', 'escluso',        100::numeric, 'N1',  NULL,  'art. 15 DPR 633/1972'),
    ('FCI',  'Fuori campo IVA',                            NULL::numeric,'entrambi', 'fuori_campo',    100::numeric, 'N2.2', NULL, NULL),
    ('ND4',  'IVA 4% indetraibile 100%',                   4::numeric,   'acquisti', 'imponibile',     0::numeric,   NULL,  NULL,  NULL),
    ('ND10', 'IVA 10% indetraibile 100%',                  10::numeric,  'acquisti', 'imponibile',     0::numeric,   NULL,  NULL,  NULL),
    ('ND22', 'IVA 22% indetraibile 100%',                  22::numeric,  'acquisti', 'imponibile',     0::numeric,   NULL,  NULL,  NULL)
$function$;

CREATE OR REPLACE FUNCTION public.iva_codici_precarica(p_company uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_inseriti integer;
BEGIN
  IF p_company IS NULL OR public.utente_bloccato() OR NOT public.contabilita_puo_scrivere(p_company) THEN
    RAISE EXCEPTION 'Non hai il permesso di gestire i codici IVA' USING ERRCODE = '42501';
  END IF;
  WITH ins AS (
    INSERT INTO public.iva_codici (company_id, codice, descrizione, aliquota, lato, regime, detraibile_percentuale, natura_sdi, registro, norma)
    SELECT p_company, s.codice, s.descrizione, s.aliquota, s.lato, s.regime, s.detraibile, s.natura, s.registro, s.norma
      FROM public.iva_codici_standard() s
    ON CONFLICT (company_id, codice) DO NOTHING
    RETURNING 1
  )
  SELECT count(*)::int INTO v_inseriti FROM ins;
  -- Chi ha caricato lo standard prima della norma: la si aggiunge solo ai codici
  -- rimasti come lo standard li ha creati e ancora senza norma. Un codice che
  -- l'azienda ha cambiato non si tocca.
  UPDATE public.iva_codici c SET norma = s.norma
    FROM public.iva_codici_standard() s
   WHERE c.company_id = p_company AND c.codice = s.codice AND c.norma IS NULL
     AND s.norma IS NOT NULL AND c.descrizione = s.descrizione AND c.regime = s.regime;
  RETURN v_inseriti;
END $function$;

-- Le aziende che hanno già lo standard (oggi nessuna: la tabella è vuota al
-- 30/11/2026) ricevono la norma con la stessa regola.
UPDATE public.iva_codici c SET norma = s.norma
  FROM public.iva_codici_standard() s
 WHERE c.codice = s.codice AND c.norma IS NULL AND s.norma IS NOT NULL
   AND c.descrizione = s.descrizione AND c.regime = s.regime;

-- ---------------------------------------------------------------------------
-- Salvataggio con la norma. `p_norma` NULL = lascia quella che c'è (così un
-- client vecchio, che non la manda, non la cancella); stringa vuota = togli.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.iva_codice_salva(uuid, text, text, text, uuid, numeric, text, numeric, text, text, boolean);
CREATE OR REPLACE FUNCTION public.iva_codice_salva(
  p_company uuid,
  p_codice text,
  p_descrizione text,
  p_regime text,
  p_id uuid DEFAULT NULL,
  p_aliquota numeric DEFAULT NULL,
  p_lato text DEFAULT 'entrambi',
  p_detraibile numeric DEFAULT 100,
  p_natura text DEFAULT NULL,
  p_registro text DEFAULT NULL,
  p_attivo boolean DEFAULT true,
  p_norma text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_id uuid; v_codice text; v_azienda uuid;
BEGIN
  IF p_company IS NULL OR public.utente_bloccato() OR NOT public.contabilita_puo_scrivere(p_company) THEN
    RAISE EXCEPTION 'Non hai il permesso di gestire i codici IVA' USING ERRCODE = '42501';
  END IF;
  v_codice := upper(btrim(coalesce(p_codice, '')));
  IF v_codice = '' OR nullif(btrim(coalesce(p_descrizione, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Codice e descrizione sono obbligatori' USING ERRCODE = '22023';
  END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.iva_codici (company_id, codice, descrizione, aliquota, lato, regime, detraibile_percentuale, natura_sdi, registro, attivo, norma)
      VALUES (p_company, v_codice, btrim(p_descrizione), p_aliquota, coalesce(p_lato, 'entrambi'), p_regime,
              coalesce(p_detraibile, 100), nullif(btrim(coalesce(p_natura, '')), ''), nullif(btrim(coalesce(p_registro, '')), ''),
              coalesce(p_attivo, true), nullif(btrim(coalesce(p_norma, '')), ''))
      RETURNING id INTO v_id;
    RETURN v_id;
  END IF;
  SELECT company_id INTO v_azienda FROM public.iva_codici WHERE id = p_id;
  IF v_azienda IS NULL OR v_azienda <> p_company THEN
    RAISE EXCEPTION 'Codice IVA non disponibile per questa azienda' USING ERRCODE = '22023';
  END IF;
  UPDATE public.iva_codici SET
    codice = v_codice,
    descrizione = btrim(p_descrizione),
    aliquota = p_aliquota,
    lato = coalesce(p_lato, 'entrambi'),
    regime = p_regime,
    detraibile_percentuale = coalesce(p_detraibile, 100),
    natura_sdi = nullif(btrim(coalesce(p_natura, '')), ''),
    registro = nullif(btrim(coalesce(p_registro, '')), ''),
    attivo = coalesce(p_attivo, true),
    norma = CASE WHEN p_norma IS NULL THEN norma ELSE nullif(btrim(p_norma), '') END
  WHERE id = p_id;
  RETURN p_id;
END $function$;

REVOKE ALL ON FUNCTION
  public.iva_codici_standard(),
  public.iva_codici_precarica(uuid),
  public.iva_codice_salva(uuid, text, text, text, uuid, numeric, text, numeric, text, text, boolean, text)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.iva_codici_standard(),
  public.iva_codici_precarica(uuid),
  public.iva_codice_salva(uuid, text, text, text, uuid, numeric, text, numeric, text, text, boolean, text)
TO authenticated, service_role;
