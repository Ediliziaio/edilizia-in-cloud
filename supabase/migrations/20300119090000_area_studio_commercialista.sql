-- Non dipende da 20291216170000_quadro_studio_e_agenzia.sql: si applicano in qualsiasi ordine.
--
-- Area dello studio: di chi è ogni cliente, scadenze con stato e incaricato, chiusura dei periodi.
-- Sono dati DELLO STUDIO: l'azienda non li vede e chiudere un periodo qui non blocca niente
-- nel suo gestionale (per quello c'è fiscalita_periodi). Tre tabelle chiuse a tutti, si passa
-- solo dalle funzioni: ogni volta il server ricontrolla appartenenza e delega ATTIVA.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE TABLE IF NOT EXISTS public.studio_clienti (
  firm_id uuid NOT NULL REFERENCES public.accountant_firms(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  responsabile uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  nota text CHECK (length(nota) <= 2000),
  aggiornato_da uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  aggiornato_il timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (firm_id, company_id)
);
CREATE INDEX IF NOT EXISTS studio_clienti_company ON public.studio_clienti(company_id);

-- `chiave` lega la riga a una scadenza calcolata o letta dall'azienda («iva:2026-12-16»);
-- senza chiave è un'attività scritta dallo studio.
CREATE TABLE IF NOT EXISTS public.studio_attivita (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id uuid NOT NULL REFERENCES public.accountant_firms(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  chiave text CHECK (chiave ~ '^(iva|lipe|adempimento|f24):[0-9a-z:-]{1,60}$'),
  titolo text NOT NULL CHECK (length(btrim(titolo)) BETWEEN 2 AND 200),
  scadenza date NOT NULL,
  stato text NOT NULL DEFAULT 'da_fare' CHECK (stato IN ('da_fare', 'in_corso', 'fatto', 'non_dovuto')),
  assegnata_a uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  nota text CHECK (length(nota) <= 2000),
  chiusa_da uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  chiusa_il timestamptz,
  creata_da uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  creata_il timestamptz NOT NULL DEFAULT now(),
  aggiornata_il timestamptz NOT NULL DEFAULT now(),
  UNIQUE (firm_id, company_id, chiave)
);
CREATE INDEX IF NOT EXISTS studio_attivita_scadenza ON public.studio_attivita(firm_id, scadenza);
CREATE INDEX IF NOT EXISTS studio_attivita_company ON public.studio_attivita(company_id);

CREATE TABLE IF NOT EXISTS public.studio_chiusure (
  firm_id uuid NOT NULL REFERENCES public.accountant_firms(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  dal date NOT NULL,
  al date NOT NULL,
  stato text NOT NULL DEFAULT 'aperta' CHECK (stato IN ('aperta', 'chiusa')),
  controlli text[] NOT NULL DEFAULT '{}'
    CHECK (controlli <@ ARRAY['documenti_ricevuti', 'banca', 'registri_iva', 'prima_nota', 'f24']),
  nota text CHECK (length(nota) <= 2000),
  -- I conteggi al momento della chiusura: se dopo cambiano, la pagina lo dice.
  fotografia jsonb,
  chiusa_da uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  chiusa_il timestamptz,
  revisione integer NOT NULL DEFAULT 1,
  aggiornata_da uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  aggiornata_il timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (firm_id, company_id, dal, al)
);
CREATE INDEX IF NOT EXISTS studio_chiusure_company ON public.studio_chiusure(company_id);

ALTER TABLE public.studio_clienti ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studio_attivita ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studio_chiusure ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.studio_clienti, public.studio_attivita, public.studio_chiusure FROM PUBLIC, anon, authenticated;

-- ─── Chi chiama, e su quali aziende ────────────────────────────────────────
-- Il ruolo nello studio; errore se non ne fa parte, è bloccato o lo studio è fermo.
CREATE OR REPLACE FUNCTION private.studio_ruolo(p_studio uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_ruolo text;
BEGIN
  IF auth.uid() IS NULL OR public.utente_bloccato() THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  SELECT m.role INTO v_ruolo
    FROM public.accountant_firm_members m JOIN public.accountant_firms f ON f.id = m.firm_id
   WHERE m.firm_id = p_studio AND m.user_id = auth.uid() AND m.status = 'active'
     AND f.status NOT IN ('suspended', 'archived');
  IF v_ruolo IS NULL THEN RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501'; END IF;
  RETURN v_ruolo;
END;
$function$;

CREATE OR REPLACE FUNCTION private.studio_puo_scrivere(p_studio uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_ruolo text := private.studio_ruolo(p_studio);
BEGIN
  IF v_ruolo NOT IN ('owner', 'admin', 'collaborator') THEN
    RAISE EXCEPTION 'Con il ruolo di lettore puoi solo consultare.' USING ERRCODE = '42501';
  END IF;
  RETURN v_ruolo;
END;
$function$;

-- Solo le deleghe attive: un invito non accettato o una delega sospesa non danno accesso.
CREATE OR REPLACE FUNCTION private.studio_aziende(p_studio uuid)
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT coalesce(array_agg(DISTINCT a.company_id), '{}') FROM public.accountant_company_access a
   WHERE a.firm_id = p_studio AND a.status = 'active';
$function$;

CREATE OR REPLACE FUNCTION private.studio_verifica_azienda(p_studio uuid, p_azienda uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF p_azienda IS NULL OR NOT (p_azienda = ANY (private.studio_aziende(p_studio))) THEN
    RAISE EXCEPTION 'Delega non attiva per questa azienda' USING ERRCODE = '42501';
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION private.studio_verifica_collega(p_studio uuid, p_utente uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF p_utente IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.accountant_firm_members m
     WHERE m.firm_id = p_studio AND m.user_id = p_utente AND m.status = 'active' AND m.role <> 'viewer') THEN
    RAISE EXCEPTION 'Questa persona non lavora più nello studio.' USING ERRCODE = '22023';
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION private.studio_nome(p_utente uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT coalesce(nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), p.email)
    FROM public.profiles p WHERE p.id = p_utente;
$function$;

-- ─── Colleghi e assegnazione dei clienti ───────────────────────────────────
-- La 20300119101000 ne cambia le colonne: senza il DROP questa non si potrebbe riapplicare.
DROP FUNCTION IF EXISTS public.studio_colleghi(uuid);
CREATE FUNCTION public.studio_colleghi(p_studio uuid)
RETURNS TABLE (user_id uuid, nome text, ruolo text, sono_io boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.studio_ruolo(p_studio);
  RETURN QUERY
  SELECT m.user_id, coalesce(private.studio_nome(m.user_id), 'Collega'), m.role, m.user_id = auth.uid()
    FROM public.accountant_firm_members m
   WHERE m.firm_id = p_studio AND m.status = 'active'
   ORDER BY lower(coalesce(private.studio_nome(m.user_id), 'Collega')), m.user_id;
END;
$function$;

-- Ogni cliente con delega attiva: chi lo segue, la nota interna e il regime IVA da cui nascono le scadenze.
CREATE OR REPLACE FUNCTION public.studio_elenco_clienti(p_studio uuid)
RETURNS TABLE (company_id uuid, responsabile uuid, nota text, iva_periodicita text, iva_regime text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.studio_ruolo(p_studio);
  RETURN QUERY
  SELECT a.cid, m.user_id, c.nota, reg.periodicita, reg.regime
    FROM (SELECT unnest(private.studio_aziende(p_studio)) AS cid) a
    LEFT JOIN public.studio_clienti c ON c.firm_id = p_studio AND c.company_id = a.cid
    -- Chi ha lasciato lo studio non resta responsabile di nessuno.
    LEFT JOIN public.accountant_firm_members m ON m.firm_id = p_studio AND m.user_id = c.responsabile AND m.status = 'active'
    LEFT JOIN LATERAL (
      SELECT i.periodicita, i.regime FROM public.fiscalita_impostazioni_iva i
       WHERE i.company_id = a.cid AND i.anno <= extract(year FROM (now() AT TIME ZONE 'Europe/Rome')) ORDER BY i.anno DESC LIMIT 1) reg ON true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.studio_assegna_clienti(p_studio uuid, p_aziende uuid[], p_responsabile uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_n integer;
BEGIN
  IF private.studio_ruolo(p_studio) NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'I clienti li assegna il titolare o un amministratore dello studio.' USING ERRCODE = '42501';
  END IF;
  IF coalesce(cardinality(p_aziende), 0) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Scegli almeno un cliente.' USING ERRCODE = '22023';
  END IF;
  IF NOT (p_aziende <@ private.studio_aziende(p_studio)) THEN
    RAISE EXCEPTION 'Delega non attiva per una delle aziende scelte' USING ERRCODE = '42501';
  END IF;
  PERFORM private.studio_verifica_collega(p_studio, p_responsabile);
  INSERT INTO public.studio_clienti AS c (firm_id, company_id, responsabile, aggiornato_da)
  SELECT DISTINCT p_studio, a, p_responsabile, auth.uid() FROM unnest(p_aziende) a
  ON CONFLICT (firm_id, company_id) DO UPDATE
    SET responsabile = excluded.responsabile, aggiornato_da = excluded.aggiornato_da, aggiornato_il = now();
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$function$;

CREATE OR REPLACE FUNCTION public.studio_nota_cliente(p_studio uuid, p_azienda uuid, p_nota text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.studio_puo_scrivere(p_studio);
  PERFORM private.studio_verifica_azienda(p_studio, p_azienda);
  INSERT INTO public.studio_clienti AS c (firm_id, company_id, nota, aggiornato_da)
  VALUES (p_studio, p_azienda, nullif(btrim(coalesce(p_nota, '')), ''), auth.uid())
  ON CONFLICT (firm_id, company_id) DO UPDATE
    SET nota = excluded.nota, aggiornato_da = excluded.aggiornato_da, aggiornato_il = now();
END;
$function$;

-- ─── Scadenzario ───────────────────────────────────────────────────────────
-- 'studio'  quello che lo studio ha scritto o segnato (stato, incaricato, nota)
-- 'azienda' adempimenti e F24 registrati nel gestionale del cliente, in sola lettura
-- Le date di IVA e LIPE le calcola la pagina dalla periodicità: qui non si inventa niente.
CREATE OR REPLACE FUNCTION public.studio_scadenze(p_studio uuid, p_dal date, p_al date)
RETURNS TABLE (
  origine text, id uuid, company_id uuid, chiave text, titolo text, scadenza date, stato text,
  assegnata_a uuid, nota text, importo numeric, chiusa_da text, chiusa_il timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_aziende uuid[];
BEGIN
  PERFORM private.studio_ruolo(p_studio);
  IF p_dal IS NULL OR p_al IS NULL OR p_al < p_dal OR p_al - p_dal > 800 THEN
    RAISE EXCEPTION 'Periodo non valido' USING ERRCODE = '22023';
  END IF;
  v_aziende := private.studio_aziende(p_studio);
  RETURN QUERY
  SELECT 'studio'::text, s.id, s.company_id, s.chiave, s.titolo, s.scadenza, s.stato,
         s.assegnata_a, s.nota, NULL::numeric, private.studio_nome(s.chiusa_da), s.chiusa_il
    FROM public.studio_attivita s
   WHERE s.firm_id = p_studio AND s.company_id = ANY (v_aziende) AND s.scadenza BETWEEN p_dal AND p_al
  UNION ALL
  SELECT 'azienda', a.id, a.company_id, 'adempimento:' || a.id, a.titolo, a.scadenza,
         CASE a.stato WHEN 'pagato' THEN 'fatto' WHEN 'non_dovuto' THEN 'non_dovuto' ELSE 'da_fare' END,
         NULL, NULL, a.importo_stimato, NULL, NULL
    FROM public.adempimenti_fiscali a
   WHERE a.company_id = ANY (v_aziende) AND a.scadenza BETWEEN p_dal AND p_al
  UNION ALL
  -- I tributi dello stesso F24 sono un impegno solo.
  SELECT 'azienda', NULL, f.company_id, 'f24:' || f.data_scadenza,
         'F24: ' || left(string_agg(DISTINCT f.tributo_descrizione, ', '), 160), f.data_scadenza,
         CASE WHEN bool_and(f.stato = 'pagato') THEN 'fatto' ELSE 'da_fare' END,
         NULL, NULL, sum(f.importo), NULL, NULL
    FROM public.f24_entries f
   WHERE f.company_id = ANY (v_aziende) AND f.data_scadenza BETWEEN p_dal AND p_al AND f.stato <> 'annullato'
   GROUP BY f.company_id, f.data_scadenza;
END;
$function$;

-- Segna una o più scadenze. `p_voci`: [{"id"}] per quelle già scritte, oppure
-- [{"azienda","chiave","titolo","scadenza"}] per quelle calcolate. `p_cambi` porta solo
-- ciò che cambia: {"stato"}, {"assegnata_a"} (null toglie l'incarico), {"nota"}.
CREATE OR REPLACE FUNCTION public.studio_segna_scadenze(p_studio uuid, p_voci jsonb, p_cambi jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v jsonb; v_id uuid; v_azienda uuid; v_n integer := 0;
  v_aziende uuid[];
  v_stato text := p_cambi ->> 'stato';
  v_collega uuid := (p_cambi ->> 'assegnata_a')::uuid;
BEGIN
  PERFORM private.studio_puo_scrivere(p_studio);
  IF jsonb_typeof(p_voci) IS DISTINCT FROM 'array' OR jsonb_array_length(p_voci) NOT BETWEEN 1 AND 500
     OR jsonb_typeof(p_cambi) IS DISTINCT FROM 'object' OR NOT (p_cambi ?| ARRAY['stato', 'assegnata_a', 'nota'])
     OR (p_cambi ? 'stato' AND (v_stato IS NULL OR v_stato NOT IN ('da_fare', 'in_corso', 'fatto', 'non_dovuto'))) THEN
    RAISE EXCEPTION 'Modifica non valida' USING ERRCODE = '22023';
  END IF;
  PERFORM private.studio_verifica_collega(p_studio, v_collega);
  v_aziende := private.studio_aziende(p_studio);

  FOR v IN SELECT value FROM jsonb_array_elements(p_voci) LOOP
    IF v ? 'id' AND v ->> 'id' IS NOT NULL THEN
      SELECT s.id INTO v_id FROM public.studio_attivita s
       WHERE s.id = (v ->> 'id')::uuid AND s.firm_id = p_studio AND s.company_id = ANY (v_aziende);
      IF v_id IS NULL THEN RAISE EXCEPTION 'Scadenza non disponibile' USING ERRCODE = '42501'; END IF;
    ELSE
      v_azienda := (v ->> 'azienda')::uuid;
      IF v_azienda IS NULL OR NOT (v_azienda = ANY (v_aziende)) THEN
        RAISE EXCEPTION 'Delega non attiva per questa azienda' USING ERRCODE = '42501';
      END IF;
      IF v ->> 'chiave' IS NULL THEN RAISE EXCEPTION 'Scadenza non valida' USING ERRCODE = '22023'; END IF;
      INSERT INTO public.studio_attivita AS s (firm_id, company_id, chiave, titolo, scadenza, creata_da)
      VALUES (p_studio, v_azienda, v ->> 'chiave', v ->> 'titolo', (v ->> 'scadenza')::date, auth.uid())
      ON CONFLICT (firm_id, company_id, chiave) DO UPDATE SET titolo = excluded.titolo, scadenza = excluded.scadenza
      RETURNING s.id INTO v_id;
    END IF;
    UPDATE public.studio_attivita s SET
      stato = CASE WHEN p_cambi ? 'stato' THEN v_stato ELSE s.stato END,
      chiusa_da = CASE WHEN NOT p_cambi ? 'stato' OR s.stato = v_stato THEN s.chiusa_da
                       WHEN v_stato IN ('fatto', 'non_dovuto') THEN auth.uid() END,
      chiusa_il = CASE WHEN NOT p_cambi ? 'stato' OR s.stato = v_stato THEN s.chiusa_il
                       WHEN v_stato IN ('fatto', 'non_dovuto') THEN now() END,
      assegnata_a = CASE WHEN p_cambi ? 'assegnata_a' THEN v_collega ELSE s.assegnata_a END,
      nota = CASE WHEN p_cambi ? 'nota' THEN nullif(btrim(coalesce(p_cambi ->> 'nota', '')), '') ELSE s.nota END,
      aggiornata_il = now()
     WHERE s.id = v_id;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$function$;

-- Un'attività nuova, per uno o più clienti, anche ripetuta.
CREATE OR REPLACE FUNCTION public.studio_crea_attivita(
  p_studio uuid, p_aziende uuid[], p_titolo text, p_scadenza date,
  p_assegnata_a uuid, p_nota text, p_ogni_mesi integer, p_volte integer
)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_n integer;
BEGIN
  PERFORM private.studio_puo_scrivere(p_studio);
  IF coalesce(cardinality(p_aziende), 0) NOT BETWEEN 1 AND 500 OR length(btrim(coalesce(p_titolo, ''))) NOT BETWEEN 2 AND 200
     OR p_scadenza IS NULL OR p_scadenza NOT BETWEEN '2000-01-01' AND '2100-12-31'
     OR coalesce(p_volte, 1) NOT BETWEEN 1 AND 12 OR coalesce(p_ogni_mesi, 1) NOT IN (1, 2, 3, 6, 12) THEN
    RAISE EXCEPTION 'Controlla titolo, data e clienti.' USING ERRCODE = '22023';
  END IF;
  IF NOT (p_aziende <@ private.studio_aziende(p_studio)) THEN
    RAISE EXCEPTION 'Delega non attiva per una delle aziende scelte' USING ERRCODE = '42501';
  END IF;
  PERFORM private.studio_verifica_collega(p_studio, p_assegnata_a);
  INSERT INTO public.studio_attivita (firm_id, company_id, titolo, scadenza, assegnata_a, nota, creata_da)
  SELECT p_studio, a.az, btrim(p_titolo), (p_scadenza + make_interval(months => g * coalesce(p_ogni_mesi, 1)))::date,
         p_assegnata_a, nullif(btrim(coalesce(p_nota, '')), ''), auth.uid()
    FROM (SELECT DISTINCT unnest(p_aziende) AS az) a CROSS JOIN generate_series(0, coalesce(p_volte, 1) - 1) g;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$function$;

-- Si cancellano solo le attività scritte a mano: quelle calcolate si segnano «non dovuta».
CREATE OR REPLACE FUNCTION public.studio_elimina_attivita(p_studio uuid, p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.studio_puo_scrivere(p_studio);
  DELETE FROM public.studio_attivita s
   WHERE s.id = p_id AND s.firm_id = p_studio AND s.chiave IS NULL AND s.company_id = ANY (private.studio_aziende(p_studio));
  IF NOT FOUND THEN RAISE EXCEPTION 'Attività non disponibile' USING ERRCODE = 'P0002'; END IF;
END;
$function$;

-- ─── Chiusura del periodo ──────────────────────────────────────────────────
-- Cosa c'è e cosa manca in un periodo, azienda per azienda. Chi chiama ha già i controlli fatti.
CREATE OR REPLACE FUNCTION private.studio_controlli_periodo(p_aziende uuid[], p_dal date, p_al date)
RETURNS TABLE (
  company_id uuid, emesse bigint, ricevute bigint, bozze bigint, scartate bigint,
  da_contabilizzare bigint, senza_importi bigint, possibili_doppioni bigint
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  WITH ven AS (
    SELECT f.company_id AS cid, count(*) AS n,
           count(*) FILTER (WHERE f.imponibile_totale IS NULL OR f.iva_totale IS NULL) AS vuote
      FROM private.cg_fatture_vendite_iva_fonti f
     WHERE f.company_id = ANY (p_aziende) AND f.deleted_at IS NULL AND f.data_emissione BETWEEN p_dal AND p_al
       AND f.tipo IN ('fattura', 'fattura_pa', 'fattura_riepilogativa', 'nota_credito', 'nota_debito')
       AND coalesce(f.stato, '') NOT IN ('bozza', 'draft', 'annullata', 'annullato', 'rifiutata', 'in_invio', 'errore')
     GROUP BY f.company_id
  ), nat AS (
    SELECT d.company_id AS cid, count(*) FILTER (WHERE d.stato = 'bozza') AS bozze,
           count(*) FILTER (WHERE upper(btrim(coalesce(d.sdi_stato, ''))) = 'NS' OR d.stato = 'rifiutata') AS scartate
      FROM public.documenti_fiscali d
     WHERE d.company_id = ANY (p_aziende) AND d.deleted_at IS NULL AND d.data_emissione BETWEEN p_dal AND p_al
       AND d.tipo IN ('fattura', 'fattura_pa', 'fattura_riepilogativa', 'nota_credito', 'nota_debito')
     GROUP BY d.company_id
  ), acq AS (
    SELECT f.company_id AS cid, count(*) AS n,
           count(*) FILTER (WHERE f.stato IN ('non_letta', 'letta')) AS da_fare,
           count(*) FILTER (WHERE f.imponibile_totale IS NULL OR f.iva_totale IS NULL) AS vuote
      FROM public.fatture_ricevute f
     WHERE f.company_id = ANY (p_aziende) AND f.data_fattura BETWEEN p_dal AND p_al AND coalesce(f.stato, '') <> 'rifiutata'
       AND coalesce(f.tipo_documento, '') NOT IN ('TD16', 'TD17', 'TD18', 'TD19', 'self_invoice')
     GROUP BY f.company_id
  ), dop AS (
    -- Le segnalazioni non hanno una data: contano tutte, perché fermano i registri IVA.
    SELECT p.company_id AS cid, count(*) AS n FROM private.fattura_collisioni_pendenti p
     WHERE p.company_id = ANY (p_aziende) GROUP BY p.company_id
  )
  SELECT c.cid, coalesce(ven.n, 0), coalesce(acq.n, 0), coalesce(nat.bozze, 0), coalesce(nat.scartate, 0),
         coalesce(acq.da_fare, 0), coalesce(ven.vuote, 0) + coalesce(acq.vuote, 0), coalesce(dop.n, 0)
    FROM (SELECT unnest(p_aziende) AS cid) c
    LEFT JOIN ven ON ven.cid = c.cid LEFT JOIN nat ON nat.cid = c.cid
    LEFT JOIN acq ON acq.cid = c.cid LEFT JOIN dop ON dop.cid = c.cid;
$function$;

-- Un mese intero o un trimestre solare intero, niente altro.
CREATE OR REPLACE FUNCTION private.studio_verifica_periodo(p_dal date, p_al date)
RETURNS void LANGUAGE plpgsql IMMUTABLE SET search_path TO ''
AS $function$
BEGIN
  IF p_dal IS NULL OR p_al IS NULL OR extract(day FROM p_dal) <> 1 OR p_dal < '2000-01-01' OR p_dal > '2100-12-31'
     OR NOT (p_al = (p_dal + interval '1 month - 1 day')::date
          OR (p_al = (p_dal + interval '3 months - 1 day')::date AND extract(month FROM p_dal) IN (1, 4, 7, 10))) THEN
    RAISE EXCEPTION 'Scegli un mese o un trimestre' USING ERRCODE = '22023';
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.studio_chiusura_periodo(p_studio uuid, p_dal date, p_al date)
RETURNS TABLE (
  company_id uuid, emesse bigint, ricevute bigint, bozze bigint, scartate bigint,
  da_contabilizzare bigint, senza_importi bigint, possibili_doppioni bigint,
  iva_periodicita text, iva_regime text, lipe_confermate bigint, lipe_inviate bigint, mesi_chiusi_azienda bigint,
  stato text, controlli text[], nota text, fotografia jsonb, chiusa_da text, chiusa_il timestamptz, revisione integer
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_aziende uuid[];
BEGIN
  PERFORM private.studio_ruolo(p_studio);
  PERFORM private.studio_verifica_periodo(p_dal, p_al);
  v_aziende := private.studio_aziende(p_studio);
  RETURN QUERY
  SELECT p.company_id, p.emesse, p.ricevute, p.bozze, p.scartate, p.da_contabilizzare, p.senza_importi, p.possibili_doppioni,
         reg.periodicita, reg.regime, coalesce(lip.confermate, 0), coalesce(lip.inviate, 0), coalesce(per.n, 0),
         coalesce(c.stato, 'aperta'), coalesce(c.controlli, '{}'), c.nota, c.fotografia,
         private.studio_nome(c.chiusa_da), c.chiusa_il, coalesce(c.revisione, 0)
    FROM private.studio_controlli_periodo(v_aziende, p_dal, p_al) p
    LEFT JOIN LATERAL (
      SELECT i.periodicita, i.regime FROM public.fiscalita_impostazioni_iva i
       WHERE i.company_id = p.company_id AND i.anno <= extract(year FROM p_dal) ORDER BY i.anno DESC LIMIT 1) reg ON true
    LEFT JOIN LATERAL (
      SELECT count(*) AS confermate, count(*) FILTER (WHERE r.status IN ('submitted', 'accepted_ade')) AS inviate
        FROM public.fiscal_reports r
       WHERE r.company_id = p.company_id AND r.report_type = 'lipe' AND r.status NOT IN ('draft', 'rejected_ade')
         AND r.period_start >= p_dal AND r.period_end <= p_al) lip ON true
    LEFT JOIN LATERAL (
      SELECT count(*) AS n FROM public.fiscalita_periodi f
       WHERE f.company_id = p.company_id AND f.mese BETWEEN p_dal AND p_al AND f.stato = 'chiuso') per ON true
    LEFT JOIN public.studio_chiusure c
      ON c.firm_id = p_studio AND c.company_id = p.company_id AND c.dal = p_dal AND c.al = p_al;
END;
$function$;

CREATE OR REPLACE FUNCTION public.studio_salva_chiusura(
  p_studio uuid, p_azienda uuid, p_dal date, p_al date,
  p_controlli text[], p_nota text, p_stato text, p_revisione integer
)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_nota text := nullif(btrim(coalesce(p_nota, '')), '');
  v_ora public.studio_chiusure;
  v_k record;
  v_revisione integer;
BEGIN
  PERFORM private.studio_puo_scrivere(p_studio);
  PERFORM private.studio_verifica_azienda(p_studio, p_azienda);
  PERFORM private.studio_verifica_periodo(p_dal, p_al);
  IF p_stato IS NULL OR p_stato NOT IN ('aperta', 'chiusa') OR p_controlli IS NULL OR p_revisione IS NULL THEN
    RAISE EXCEPTION 'Dati della chiusura non validi' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('studio-chiusura:' || p_studio || p_azienda || p_dal || p_al, 0));
  SELECT * INTO v_ora FROM public.studio_chiusure c
   WHERE c.firm_id = p_studio AND c.company_id = p_azienda AND c.dal = p_dal AND c.al = p_al;
  IF coalesce(v_ora.revisione, 0) <> p_revisione THEN
    RAISE EXCEPTION 'Un collega ha appena aggiornato questa chiusura: ricarica e riprova.' USING ERRCODE = 'PT409';
  END IF;

  SELECT * INTO v_k FROM private.studio_controlli_periodo(ARRAY[p_azienda], p_dal, p_al);
  IF p_stato = 'chiusa' AND coalesce(v_ora.stato, 'aperta') <> 'chiusa' THEN
    IF p_al >= (now() AT TIME ZONE 'Europe/Rome')::date THEN
      RAISE EXCEPTION 'Il periodo non è ancora finito.' USING ERRCODE = '22023';
    END IF;
    IF v_k.bozze + v_k.scartate + v_k.da_contabilizzare + v_k.senza_importi + v_k.possibili_doppioni > 0
       AND length(coalesce(v_nota, '')) < 5 THEN
      RAISE EXCEPTION 'Ci sono ancora cose aperte: scrivi nella nota perché chiudi lo stesso.' USING ERRCODE = '22023';
    END IF;
  END IF;

  INSERT INTO public.studio_chiusure AS c (firm_id, company_id, dal, al, stato, controlli, nota, fotografia, chiusa_da, chiusa_il, aggiornata_da)
  VALUES (p_studio, p_azienda, p_dal, p_al, p_stato, ARRAY(SELECT DISTINCT x FROM unnest(p_controlli) x ORDER BY x), v_nota,
          CASE WHEN p_stato = 'chiusa' THEN to_jsonb(v_k) - 'company_id' END,
          CASE WHEN p_stato = 'chiusa' THEN auth.uid() END, CASE WHEN p_stato = 'chiusa' THEN now() END, auth.uid())
  ON CONFLICT (firm_id, company_id, dal, al) DO UPDATE SET
    controlli = excluded.controlli, nota = excluded.nota,
    -- Cambiare la nota di una chiusura già fatta non ne rifà la fotografia.
    fotografia = CASE WHEN c.stato = 'chiusa' AND excluded.stato = 'chiusa' THEN c.fotografia ELSE excluded.fotografia END,
    chiusa_da = CASE WHEN c.stato = 'chiusa' AND excluded.stato = 'chiusa' THEN c.chiusa_da ELSE excluded.chiusa_da END,
    chiusa_il = CASE WHEN c.stato = 'chiusa' AND excluded.stato = 'chiusa' THEN c.chiusa_il ELSE excluded.chiusa_il END,
    stato = excluded.stato, revisione = c.revisione + 1, aggiornata_da = excluded.aggiornata_da, aggiornata_il = now()
  RETURNING c.revisione INTO v_revisione;
  RETURN v_revisione;
END;
$function$;

-- ─── Scheda del cliente ────────────────────────────────────────────────────
-- Dodici mesi dell'anno scelto e i dodici prima, con le stesse regole del quadro clienti.
CREATE OR REPLACE FUNCTION public.studio_cliente_andamento(p_studio uuid, p_azienda uuid, p_anno integer)
RETURNS TABLE (
  mese date, emesse bigint, emesse_imponibile numeric, emesse_iva numeric,
  ricevute bigint, ricevute_imponibile numeric, ricevute_iva numeric, da_contabilizzare bigint, chiuso boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_dal date; v_al date;
BEGIN
  PERFORM private.studio_ruolo(p_studio);
  PERFORM private.studio_verifica_azienda(p_studio, p_azienda);
  IF p_anno IS NULL OR p_anno NOT BETWEEN 2001 AND 2100 THEN
    RAISE EXCEPTION 'Anno non valido' USING ERRCODE = '22023';
  END IF;
  v_dal := make_date(p_anno - 1, 1, 1); v_al := make_date(p_anno, 12, 31);
  RETURN QUERY
  WITH ven AS (
    SELECT date_trunc('month', f.data_emissione)::date AS m, count(*) AS n,
           sum(CASE WHEN f.tipo = 'nota_credito' THEN -1 ELSE 1 END * abs(coalesce(f.imponibile_totale, 0))) AS imp,
           sum(CASE WHEN f.tipo = 'nota_credito' THEN -1 ELSE 1 END * abs(coalesce(f.iva_totale, 0))) AS iva
      FROM private.cg_fatture_vendite_iva_fonti f
     WHERE f.company_id = p_azienda AND f.deleted_at IS NULL AND f.data_emissione BETWEEN v_dal AND v_al
       AND f.tipo IN ('fattura', 'fattura_pa', 'fattura_riepilogativa', 'nota_credito', 'nota_debito')
       AND coalesce(f.stato, '') NOT IN ('bozza', 'draft', 'annullata', 'annullato', 'rifiutata', 'in_invio', 'errore')
     GROUP BY 1
  ), acq AS (
    SELECT date_trunc('month', f.data_fattura)::date AS m, count(*) AS n,
           sum(CASE WHEN f.tipo_documento IN ('TD04', 'TD08', 'passive_credit_note') THEN -abs(coalesce(f.imponibile_totale, 0)) ELSE coalesce(f.imponibile_totale, 0) END) AS imp,
           sum(CASE WHEN f.tipo_documento IN ('TD04', 'TD08', 'passive_credit_note') THEN -abs(coalesce(f.iva_totale, 0)) ELSE coalesce(f.iva_totale, 0) END) AS iva,
           count(*) FILTER (WHERE f.stato IN ('non_letta', 'letta')) AS da_fare
      FROM public.fatture_ricevute f
     WHERE f.company_id = p_azienda AND f.data_fattura BETWEEN v_dal AND v_al AND coalesce(f.stato, '') <> 'rifiutata'
       AND coalesce(f.tipo_documento, '') NOT IN ('TD16', 'TD17', 'TD18', 'TD19', 'self_invoice')
     GROUP BY 1
  )
  SELECT g.m, coalesce(ven.n, 0), coalesce(ven.imp, 0), coalesce(ven.iva, 0),
         coalesce(acq.n, 0), coalesce(acq.imp, 0), coalesce(acq.iva, 0), coalesce(acq.da_fare, 0),
         EXISTS (SELECT 1 FROM public.studio_chiusure c
                  WHERE c.firm_id = p_studio AND c.company_id = p_azienda AND c.stato = 'chiusa' AND g.m BETWEEN c.dal AND c.al)
    FROM (SELECT generate_series(v_dal, v_al, interval '1 month')::date AS m) g
    LEFT JOIN ven ON ven.m = g.m LEFT JOIN acq ON acq.m = g.m
   ORDER BY g.m;
END;
$function$;

-- Le cinquanta scadenze scadute più vecchie per verso, col totale vero accanto.
CREATE OR REPLACE FUNCTION public.studio_cliente_scaduti(p_studio uuid, p_azienda uuid)
RETURNS TABLE (id uuid, verso text, descrizione text, scadenza date, residuo numeric, quante bigint, totale numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_oggi date := (now() AT TIME ZONE 'Europe/Rome')::date;
BEGIN
  PERFORM private.studio_ruolo(p_studio);
  PERFORM private.studio_verifica_azienda(p_studio, p_azienda);
  RETURN QUERY
  SELECT x.id, x.direction, x.description, x.due_date, x.res, x.n, x.tot FROM (
    SELECT s.id, s.direction, s.description, s.due_date, r.res,
           count(*) OVER w AS n, sum(r.res) OVER w AS tot,
           row_number() OVER (PARTITION BY s.direction ORDER BY s.due_date, s.id) AS ordine
      FROM public.scadenze s
      CROSS JOIN LATERAL (SELECT greatest(coalesce(s.amount, 0) - coalesce(s.paid_amount, 0), 0) AS res) r
     WHERE s.company_id = p_azienda AND s.status IN ('da_pagare', 'parziale') AND s.due_date < v_oggi
       AND s.direction IN ('entrata', 'uscita') AND NOT coalesce(s.is_previsionale, false) AND r.res > 0
    WINDOW w AS (PARTITION BY s.direction)) x
   WHERE x.ordine <= 50 ORDER BY x.direction, x.ordine;
END;
$function$;

-- ─── Permessi ──────────────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION
  private.studio_ruolo(uuid), private.studio_puo_scrivere(uuid), private.studio_aziende(uuid),
  private.studio_verifica_azienda(uuid, uuid), private.studio_verifica_collega(uuid, uuid), private.studio_nome(uuid),
  private.studio_controlli_periodo(uuid[], date, date), private.studio_verifica_periodo(date, date)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION
  public.studio_colleghi(uuid), public.studio_elenco_clienti(uuid), public.studio_assegna_clienti(uuid, uuid[], uuid),
  public.studio_nota_cliente(uuid, uuid, text), public.studio_scadenze(uuid, date, date),
  public.studio_segna_scadenze(uuid, jsonb, jsonb),
  public.studio_crea_attivita(uuid, uuid[], text, date, uuid, text, integer, integer),
  public.studio_elimina_attivita(uuid, uuid), public.studio_chiusura_periodo(uuid, date, date),
  public.studio_salva_chiusura(uuid, uuid, date, date, text[], text, text, integer),
  public.studio_cliente_andamento(uuid, uuid, integer), public.studio_cliente_scaduti(uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.studio_colleghi(uuid), public.studio_elenco_clienti(uuid), public.studio_assegna_clienti(uuid, uuid[], uuid),
  public.studio_nota_cliente(uuid, uuid, text), public.studio_scadenze(uuid, date, date),
  public.studio_segna_scadenze(uuid, jsonb, jsonb),
  public.studio_crea_attivita(uuid, uuid[], text, date, uuid, text, integer, integer),
  public.studio_elimina_attivita(uuid, uuid), public.studio_chiusura_periodo(uuid, date, date),
  public.studio_salva_chiusura(uuid, uuid, date, date, text[], text, text, integer),
  public.studio_cliente_andamento(uuid, uuid, integer), public.studio_cliente_scaduti(uuid, uuid)
  TO authenticated;
