-- Anagrafica dei codici IVA per azienda (30/11/2026).
--
-- Il prospetto di liquidazione dello studio commercialista non ragiona per
-- aliquota: ragiona per CODICE. `4RE` è l'edilizia in reverse charge, `ND10`
-- è l'IVA al 10% indetraibile al 100%, `ES10` è l'esente art. 10, `FCI` è
-- fuori campo. Senza un codice per riga non si può dire «questa imposta è
-- indetraibile» né «questo acquisto rientra anche nel registro vendite».
--
-- Qui c'è solo l'anagrafica: nessuna migrazione di dati sulle fatture
-- esistenti. Per lo storico il codice si deduce al volo in lettura
-- (`iva_codice_deduci`) e si salva soltanto quando l'utente lo conferma.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE TABLE IF NOT EXISTS public.iva_codici (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  codice text NOT NULL CHECK (length(btrim(codice)) BETWEEN 1 AND 10),
  descrizione text NOT NULL CHECK (length(btrim(descrizione)) BETWEEN 1 AND 160),
  -- NULL per esenti, esclusi e fuori campo: lì un'aliquota non esiste, e
  -- scrivere 0 vorrebbe dire «imponibile allo zero per cento», che è altro.
  aliquota numeric(5,2) CHECK (aliquota IS NULL OR aliquota BETWEEN 0 AND 100),
  lato text NOT NULL DEFAULT 'entrambi' CHECK (lato IN ('acquisti','vendite','entrambi')),
  regime text NOT NULL CHECK (regime IN ('imponibile','non_imponibile','esente','escluso','fuori_campo','reverse_charge','intra_beni','intra_servizi')),
  detraibile_percentuale numeric(5,2) NOT NULL DEFAULT 100 CHECK (detraibile_percentuale BETWEEN 0 AND 100),
  natura_sdi text CHECK (natura_sdi IS NULL OR natura_sdi ~ '^N[1-7](\.[1-9])?$'),
  -- Solo quando il codice genera ANCHE una riga nel registro vendite:
  -- il doppio passaggio del reverse charge e delle integrazioni intra.
  registro text CHECK (registro IS NULL OR registro IN ('vendite','autofatture','reverse_charge')),
  attivo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, codice),
  UNIQUE (company_id, id)
);
CREATE INDEX IF NOT EXISTS iva_codici_azienda_attivi ON public.iva_codici(company_id, codice) WHERE attivo;

ALTER TABLE public.iva_codici ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS iva_codici_leggi ON public.iva_codici;
CREATE POLICY iva_codici_leggi ON public.iva_codici FOR SELECT TO authenticated
  USING ((SELECT public.contabilita_puo_leggere(company_id)));
REVOKE ALL ON public.iva_codici FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.iva_codici TO authenticated;

-- ---------------------------------------------------------------------------
-- Deduzione del codice per lo storico.
--
-- Pura: non legge niente, non scrive niente. Serve a mostrare un codice sulle
-- fatture registrate prima di questa tabella, senza riscriverle.
-- `p_natura` accetta la natura SDI (N1…N7.x) e, per le integrazioni intra che
-- non hanno natura, il tipo documento (TD17 servizi, TD18/TD19 beni).
-- Dove nessun codice dell'insieme standard calza restituisce NULL: un codice
-- inventato sarebbe peggio di un codice mancante.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.iva_codice_deduci(
  p_aliquota numeric,
  p_natura text DEFAULT NULL,
  p_detraibilita numeric DEFAULT NULL,
  p_lato text DEFAULT 'acquisti'
) RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $function$
  WITH d AS (
    SELECT upper(btrim(coalesce(p_natura, ''))) AS nat,
           CASE WHEN p_aliquota IS NULL OR p_aliquota <= 0 THEN NULL ELSE p_aliquota END AS al,
           lower(btrim(coalesce(p_lato, 'acquisti'))) AS lato
  ), f AS (
    SELECT nat, al, lato,
           rtrim(rtrim(to_char(al, 'FM9999990.00'), '0'), '.') AS al_txt
      FROM d
  )
  SELECT CASE
    WHEN al IS NOT NULL AND nat IN ('TD18','TD19') THEN 'CE' || al_txt
    WHEN al IS NOT NULL AND nat = 'TD17'           THEN 'CS' || al_txt
    WHEN al IS NOT NULL AND nat LIKE 'N6%'         THEN al_txt || 'RE'
    WHEN nat LIKE 'N4%' THEN 'ES10'
    WHEN nat LIKE 'N1%' THEN 'EL15'
    WHEN nat LIKE 'N2%' THEN 'FCI'
    WHEN al IS NULL THEN NULL
    WHEN nat <> '' AND nat NOT LIKE 'TD%' THEN NULL
    WHEN lato <> 'vendite' AND p_detraibilita IS NOT NULL AND p_detraibilita <= 0 THEN 'ND' || al_txt
    ELSE al_txt
  END FROM f;
$function$;

-- ---------------------------------------------------------------------------
-- Insieme standard, idempotente: si lancia anche su un'azienda che ne ha già
-- qualcuno, e aggiunge solo quelli che mancano.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.iva_codici_precarica(p_company uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_inseriti integer;
BEGIN
  IF p_company IS NULL OR public.utente_bloccato() OR NOT public.contabilita_puo_scrivere(p_company) THEN
    RAISE EXCEPTION 'Non hai il permesso di gestire i codici IVA' USING ERRCODE = '42501';
  END IF;
  WITH standard(codice, descrizione, aliquota, lato, regime, detraibile, natura, registro) AS (
    VALUES
      ('4',    'IVA 4%',                                        4::numeric,   'entrambi', 'imponibile',     100::numeric, NULL,  NULL),
      ('10',   'IVA 10%',                                       10::numeric,  'entrambi', 'imponibile',     100::numeric, NULL,  NULL),
      ('22',   'IVA 22%',                                       22::numeric,  'entrambi', 'imponibile',     100::numeric, NULL,  NULL),
      ('4RE',  'Reverse charge edilizia art. 17 c. 6 — 4%',     4::numeric,   'entrambi', 'reverse_charge', 100::numeric, 'N6.7', 'reverse_charge'),
      ('10RE', 'Reverse charge edilizia art. 17 c. 6 — 10%',    10::numeric,  'entrambi', 'reverse_charge', 100::numeric, 'N6.7', 'reverse_charge'),
      ('22RE', 'Reverse charge edilizia art. 17 c. 6 — 22%',    22::numeric,  'entrambi', 'reverse_charge', 100::numeric, 'N6.7', 'reverse_charge'),
      ('CE22', 'Acquisto intra CEE di beni 22%',                22::numeric,  'entrambi', 'intra_beni',     100::numeric, NULL,  'autofatture'),
      ('CS22', 'Acquisto intra CEE di servizi 22%',             22::numeric,  'entrambi', 'intra_servizi',  100::numeric, NULL,  'autofatture'),
      ('ES10', 'Esente art. 10',                                NULL::numeric,'entrambi', 'esente',         100::numeric, 'N4',  NULL),
      ('EL15', 'Escluso art. 15',                               NULL::numeric,'entrambi', 'escluso',        100::numeric, 'N1',  NULL),
      ('FCI',  'Fuori campo IVA',                               NULL::numeric,'entrambi', 'fuori_campo',    100::numeric, 'N2.2', NULL),
      ('ND4',  'IVA 4% indetraibile 100%',                      4::numeric,   'acquisti', 'imponibile',     0::numeric,   NULL,  NULL),
      ('ND10', 'IVA 10% indetraibile 100%',                     10::numeric,  'acquisti', 'imponibile',     0::numeric,   NULL,  NULL),
      ('ND22', 'IVA 22% indetraibile 100%',                     22::numeric,  'acquisti', 'imponibile',     0::numeric,   NULL,  NULL)
  ), ins AS (
    INSERT INTO public.iva_codici (company_id, codice, descrizione, aliquota, lato, regime, detraibile_percentuale, natura_sdi, registro)
    SELECT p_company, codice, descrizione, aliquota, lato, regime, detraibile, natura, registro FROM standard
    ON CONFLICT (company_id, codice) DO NOTHING
    RETURNING 1
  )
  SELECT count(*)::int INTO v_inseriti FROM ins;
  RETURN v_inseriti;
END $function$;

-- ---------------------------------------------------------------------------
-- Creazione e modifica di un codice. `p_id` NULL = nuovo.
-- ---------------------------------------------------------------------------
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
  p_attivo boolean DEFAULT true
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
    INSERT INTO public.iva_codici (company_id, codice, descrizione, aliquota, lato, regime, detraibile_percentuale, natura_sdi, registro, attivo)
      VALUES (p_company, v_codice, btrim(p_descrizione), p_aliquota, coalesce(p_lato, 'entrambi'), p_regime,
              coalesce(p_detraibile, 100), nullif(btrim(coalesce(p_natura, '')), ''), nullif(btrim(coalesce(p_registro, '')), ''),
              coalesce(p_attivo, true))
      RETURNING id INTO v_id;
    RETURN v_id;
  END IF;
  -- L'azienda del codice comanda: un id di un'altra azienda non si modifica
  -- passando il proprio company_id.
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
    attivo = coalesce(p_attivo, true)
  WHERE id = p_id;
  RETURN p_id;
END $function$;

-- Disattivare non è cancellare: i documenti già registrati continuano a
-- riferirsi al codice, che semplicemente non si propone più.
CREATE OR REPLACE FUNCTION public.iva_codice_attiva(p_id uuid, p_attivo boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_azienda uuid;
BEGIN
  SELECT company_id INTO v_azienda FROM public.iva_codici WHERE id = p_id;
  IF v_azienda IS NULL OR public.utente_bloccato() OR NOT public.contabilita_puo_scrivere(v_azienda) THEN
    RAISE EXCEPTION 'Non hai il permesso di gestire i codici IVA' USING ERRCODE = '42501';
  END IF;
  UPDATE public.iva_codici SET attivo = coalesce(p_attivo, true) WHERE id = p_id;
  RETURN p_id;
END $function$;

REVOKE ALL ON FUNCTION
  public.iva_codice_deduci(numeric, text, numeric, text),
  public.iva_codici_precarica(uuid),
  public.iva_codice_salva(uuid, text, text, text, uuid, numeric, text, numeric, text, text, boolean),
  public.iva_codice_attiva(uuid, boolean)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.iva_codice_deduci(numeric, text, numeric, text),
  public.iva_codici_precarica(uuid),
  public.iva_codice_salva(uuid, text, text, text, uuid, numeric, text, numeric, text, text, boolean),
  public.iva_codice_attiva(uuid, boolean)
TO authenticated, service_role;
