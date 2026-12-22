-- Contabilità generale: le scritture che chiede una persona (22/12/2026)
--
-- Ammortamenti, TFR, rimanenze, ratei e risconti, imposte, liquidazione IVA, cessione di un cespite,
-- apertura e chiusura non nascono da un documento: le chiede qualcuno con un pulsante. Il giornale le
-- trattava come le altre, e da lì nascevano vicoli ciechi:
--   1. eliminata una di queste scritture, l'identificativo finiva fra i «documenti tenuti fuori» e il
--      pulsante che la rifà rispondeva «registrata» senza scrivere niente;
--   2. l'eliminazione lasciava indietro la metà collegata: le quote nel registro dei cespiti, la
--      riapertura dei ratei al 1° gennaio, il bene ceduto ancora fuori servizio;
--   3. la liquidazione IVA registrata non seguiva più la LIPE: riaperta e riconfermata con altri importi,
--      rispondeva «già liquidato» e il giornale restava con quelli vecchi;
--   4. stornata a mano la scrittura di un documento, il giro automatico la riscriveva entro un quarto
--      d'ora: lo storno non serviva a niente;
--   5. l'esercizio non si chiudeva più quando una fattura di dicembre arriva a gennaio: la sua IVA si
--      detrae l'anno dopo, resta sul conto al 31/12 e la chiusura chiedeva di liquidarla per forza;
--   6. il giornale di un anno si poteva stampare in definitivo con l'anno prima ancora aperto: poi
--      l'apertura al 1° gennaio non entrava più, e l'anno prima non si chiudeva;
--   7. un risconto che dura più di un anno (assicurazione triennale, maxicanone) si rimandava una volta
--      sola: dal secondo anno tutto il residuo restava nei costi;
--   8. i saldi iniziali di chi parte adesso si potevano scrivere solo come scrittura qualunque, e
--      finivano contati fra gli incassi;
--   9. nei partitari i pagamenti fatti dalla banca e quelli passati da un costo non trovavano il loro
--      fornitore: la fattura pagata restava aperta. Chi ha solo la Prima nota vedeva senza nome anche altre
--      righe, e dopo la prima chiusura crediti e debiti di prima diventavano una riga sola.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- ───────────────────────────────────────────────────────────────────────────────
-- 1. Quali scritture chiede una persona
-- ───────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION private.contabilita_origine_comandata(p_origine text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT coalesce(p_origine, '') IN ('ammortamenti', 'tfr', 'rimanenze', 'ratei_risconti', 'riapertura_ratei_risconti',
    'imposte', 'liquidazione_iva', 'cessione_cespite', 'apertura', 'chiusura')
$function$;
REVOKE ALL ON FUNCTION private.contabilita_origine_comandata(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.contabilita_origine_comandata(text) TO service_role;

-- Quelle che il giro automatico riscrive da un documento.
CREATE OR REPLACE FUNCTION private.contabilita_origine_automatica(p_origine text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT coalesce(p_origine, '') IN ('fattura_emessa', 'fattura_ricevuta', 'pagamento', 'incasso', 'prima_nota',
    'pagamento_banca', 'incasso_documento', 'incasso_fattura', 'ritenuta_subita', 'f24', 'cedolini')
$function$;
REVOKE ALL ON FUNCTION private.contabilita_origine_automatica(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.contabilita_origine_automatica(text) TO service_role;

-- ───────────────────────────────────────────────────────────────────────────────
-- 2. L'inserimento: quello che chiede una persona non resta fuori, e l'anno si controlla
-- ───────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.contabilita_inserisci_scrittura(p_company uuid, p_data date, p_causale text, p_descrizione text, p_documento_numero text, p_documento_data date, p_righe jsonb, p_origine text, p_origine_id uuid, p_storno_di uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET lock_timeout TO '3s'
AS $function$
DECLARE v_id uuid; v_num integer; v_es integer; r jsonb; i integer := 0; v_dare numeric; v_avere numeric;
BEGIN
  IF p_data IS NULL OR btrim(coalesce(p_causale, '')) = '' THEN
    RAISE EXCEPTION 'Data e causale sono obbligatorie' USING ERRCODE = '22023';
  END IF;
  v_es := extract(year FROM p_data)::int;
  -- Una data come 2062 o 0026 apre un esercizio che nessuno guarda. Lo storno segue la sua scrittura.
  IF v_es NOT BETWEEN 2000 AND extract(year FROM current_date)::int + 1
     AND NOT (p_storno_di IS NOT NULL AND EXISTS (SELECT 1 FROM public.contabilita_scritture o WHERE o.id = p_storno_di AND o.esercizio = v_es)) THEN
    RAISE EXCEPTION 'La data % non è plausibile: controlla l''anno', to_char(p_data, 'DD/MM/YYYY') USING ERRCODE = '22023';
  END IF;
  IF coalesce(p_origine, 'manuale') <> 'manuale' AND p_origine_id IS NOT NULL AND p_storno_di IS NULL THEN
    -- Chiesta da una persona (fine anno, IVA, prima nota paghe): vince su un'eliminazione di prima.
    IF private.contabilita_origine_comandata(p_origine) OR (p_origine = 'cedolini' AND p_causale = 'Prima nota paghe') THEN
      DELETE FROM public.contabilita_escluse x
       WHERE x.company_id = p_company AND x.origine = p_origine AND x.origine_id = p_origine_id;
    ELSIF EXISTS (SELECT 1 FROM public.contabilita_escluse x
                   WHERE x.company_id = p_company AND x.origine = p_origine AND x.origine_id = p_origine_id) THEN
      RETURN NULL;
    END IF;
  END IF;
  IF jsonb_typeof(p_righe) <> 'array' OR jsonb_array_length(p_righe) < 2 THEN
    RAISE EXCEPTION 'Servono almeno due righe' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('contabilita-numero:' || p_company || ':' || v_es, 0));
  SELECT coalesce(max(numero), 0) + 1 INTO v_num FROM public.contabilita_scritture WHERE company_id = p_company AND esercizio = v_es;
  INSERT INTO public.contabilita_scritture (company_id, esercizio, numero, data_registrazione, causale, descrizione,
                                            documento_numero, documento_data, origine, origine_id, storno_di, created_by)
  VALUES (p_company, v_es, v_num, p_data, btrim(p_causale), nullif(btrim(coalesce(p_descrizione, '')), ''),
          nullif(btrim(coalesce(p_documento_numero, '')), ''), p_documento_data,
          coalesce(p_origine, 'manuale'), p_origine_id, p_storno_di, auth.uid())
  RETURNING id INTO v_id;
  FOR r IN SELECT value FROM jsonb_array_elements(p_righe) LOOP
    i := i + 1;
    v_dare := round(coalesce((r->>'dare')::numeric, 0), 2);
    v_avere := round(coalesce((r->>'avere')::numeric, 0), 2);
    IF NOT EXISTS (SELECT 1 FROM public.contabilita_conti WHERE id = (r->>'conto_id')::uuid AND company_id = p_company AND movimentabile AND attivo) THEN
      RAISE EXCEPTION 'Riga %: conto non valido (va scelto un conto, non un mastro)', i USING ERRCODE = '22023';
    END IF;
    IF (v_dare > 0) = (v_avere > 0) THEN
      RAISE EXCEPTION 'Riga %: indica un importo in dare oppure in avere', i USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.contabilita_righe (scrittura_id, company_id, riga, conto_id, dare, avere, descrizione)
    VALUES (v_id, p_company, i, (r->>'conto_id')::uuid, v_dare, v_avere, nullif(btrim(coalesce(r->>'descrizione', '')), ''));
  END LOOP;
  SELECT sum(dare), sum(avere) INTO v_dare, v_avere FROM public.contabilita_righe WHERE scrittura_id = v_id;
  IF v_dare <> v_avere THEN
    RAISE EXCEPTION 'La scrittura non quadra: dare % e avere %', v_dare, v_avere USING ERRCODE = '23514';
  END IF;
  RETURN v_id;
END $function$;

-- ───────────────────────────────────────────────────────────────────────────────
-- 3. Eliminare e stornare: con la metà collegata, o con la strada giusta
-- ───────────────────────────────────────────────────────────────────────────────

-- Le scritture che si annullano solo dalla loro schermata.
CREATE OR REPLACE FUNCTION private.contabilita_verifica_annullabile(p_origine text)
 RETURNS void
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
BEGIN
  IF p_origine = 'cessione_cespite' THEN
    RAISE EXCEPTION 'La cessione si annulla dal registro dei cespiti, con «Annulla cessione»: così anche il bene torna in servizio' USING ERRCODE = '22023';
  END IF;
  IF p_origine = 'riapertura_ratei_risconti' THEN
    RAISE EXCEPTION 'Questa scrittura riapre i ratei e risconti dell''anno prima: annulla quella del 31/12 e questa la segue' USING ERRCODE = '22023';
  END IF;
END $function$;
REVOKE ALL ON FUNCTION private.contabilita_verifica_annullabile(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.contabilita_verifica_annullabile(text) TO service_role;

-- La riapertura al 1° gennaio dei ratei e risconti dell'anno indicato, se è viva.
CREATE OR REPLACE FUNCTION private.contabilita_riapertura_ratei(p_company uuid, p_anno integer)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT s.id FROM public.contabilita_scritture s
   WHERE s.company_id = p_company AND s.origine = 'riapertura_ratei_risconti'
     AND s.origine_id = md5('riapertura_ratei_risconti:' || p_company || ':' || p_anno)::uuid
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
   ORDER BY s.created_at DESC LIMIT 1
$function$;
REVOKE ALL ON FUNCTION private.contabilita_riapertura_ratei(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.contabilita_riapertura_ratei(uuid, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.contabilita_elimina_scrittura(p_scrittura uuid, p_revisione integer, p_motivo text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE s public.contabilita_scritture; g public.contabilita_scritture; v_context text; v_gemella uuid; v_id uuid;
BEGIN
  IF p_revisione IS NULL THEN RAISE EXCEPTION 'Ricarica la scrittura prima di eliminarla' USING ERRCODE='PT409'; END IF;
  s := public.contabilita_verifica_provvisoria(p_scrittura,p_revisione);
  IF nullif(btrim(p_motivo),'') IS NULL THEN RAISE EXCEPTION 'Indica il motivo dell’eliminazione' USING ERRCODE = '22023'; END IF;
  IF s.origine = 'storno' THEN RAISE EXCEPTION 'Uno storno non si elimina' USING ERRCODE = '22023'; END IF;
  PERFORM private.contabilita_verifica_annullabile(s.origine);
  -- I ratei e risconti sono due scritture: il 31/12 e la riapertura del 1° gennaio. Se ne vanno insieme.
  IF s.origine = 'ratei_risconti' THEN
    v_gemella := private.contabilita_riapertura_ratei(s.company_id, s.esercizio);
    IF v_gemella IS NOT NULL THEN g := public.contabilita_verifica_provvisoria(v_gemella, NULL); END IF;
  END IF;
  v_context := current_setting('app.contabilita_provvisoria',true);
  FOREACH v_id IN ARRAY array_remove(ARRAY[s.id, v_gemella], NULL) LOOP
    INSERT INTO public.contabilita_revisioni(company_id,scrittura_id,operazione,motivo,prima,autore)
      SELECT x.company_id, x.id, 'eliminazione', btrim(p_motivo), to_jsonb(x) || jsonb_build_object('righe',
        (SELECT jsonb_agg(to_jsonb(y) ORDER BY y.riga) FROM public.contabilita_righe y WHERE y.scrittura_id=x.id)), auth.uid()
        FROM public.contabilita_scritture x WHERE x.id = v_id;
    PERFORM set_config('app.contabilita_provvisoria',v_id::text,true);
    DELETE FROM public.contabilita_righe WHERE scrittura_id=v_id;
    DELETE FROM public.contabilita_scritture WHERE id=v_id;
  END LOOP;
  PERFORM set_config('app.contabilita_provvisoria',coalesce(v_context,''),true);
  IF s.origine = 'ammortamenti' THEN
    -- Il registro dei cespiti segue il giornale: senza la scrittura non ci sono le quote dell'anno.
    DELETE FROM public.contabilita_cespiti_quote
     WHERE company_id = s.company_id AND esercizio = s.esercizio AND origine = 'ammortamenti';
  END IF;
  -- Un documento resta fuori finché non lo si riprende. Quello che chiede una persona si rifà col suo pulsante.
  IF s.origine <> 'manuale' AND s.origine_id IS NOT NULL AND NOT private.contabilita_origine_comandata(s.origine) THEN
    INSERT INTO public.contabilita_escluse(company_id,origine,origine_id,esercizio,documento_numero,descrizione,motivo,autore)
      VALUES(s.company_id,s.origine,s.origine_id,s.esercizio,s.documento_numero,s.descrizione,btrim(p_motivo),auth.uid())
      ON CONFLICT (company_id,origine,origine_id) DO UPDATE
        SET motivo = excluded.motivo, autore = excluded.autore, created_at = now();
  END IF;
  RETURN s.id;
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_storna_scrittura(p_scrittura uuid, p_data date, p_motivo text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE s public.contabilita_scritture; g public.contabilita_scritture; v_righe jsonb; v_data date; v_storno uuid;
BEGIN
  SELECT * INTO s FROM public.contabilita_scritture WHERE id = p_scrittura;
  IF NOT FOUND OR NOT public.contabilita_puo_scrivere(s.company_id) THEN RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501'; END IF;
  -- Una registrazione alla volta per azienda: due storni insieme della stessa scrittura non passano.
  PERFORM pg_advisory_xact_lock(hashtextextended('contabilita-genera:' || s.company_id, 0));
  IF s.storno_di IS NOT NULL THEN RAISE EXCEPTION 'Uno storno non si storna: registra di nuovo la scrittura giusta' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM public.contabilita_scritture WHERE storno_di = p_scrittura) THEN
    RAISE EXCEPTION 'Scrittura già stornata' USING ERRCODE = '22023';
  END IF;
  -- apertura_chiusura_protette
  IF s.origine IN ('apertura', 'chiusura') AND EXISTS (
    SELECT 1 FROM public.contabilita_esercizi e WHERE e.company_id = s.company_id AND e.chiuso_il IS NOT NULL
       AND e.anno = s.esercizio - CASE WHEN s.origine = 'apertura' THEN 1 ELSE 0 END) THEN
    RAISE EXCEPTION 'Questa scrittura nasce dalla chiusura: per correggerla riapri l''esercizio' USING ERRCODE = '22023';
  END IF;
  PERFORM private.contabilita_verifica_annullabile(s.origine);
  IF btrim(coalesce(p_motivo, '')) = '' THEN RAISE EXCEPTION 'Serve il motivo dello storno' USING ERRCODE = '22023'; END IF;
  v_data := coalesce(p_data, greatest(current_date, s.data_registrazione));
  IF v_data < s.data_registrazione THEN
    RAISE EXCEPTION 'Lo storno non può avere una data precedente alla scrittura (%)', to_char(s.data_registrazione, 'DD/MM/YYYY') USING ERRCODE = '22023';
  END IF;
  SELECT jsonb_agg(jsonb_build_object('conto_id', conto_id, 'dare', avere, 'avere', dare, 'descrizione', descrizione) ORDER BY riga)
    INTO v_righe FROM public.contabilita_righe WHERE scrittura_id = p_scrittura;
  v_storno := public.contabilita_inserisci_scrittura(s.company_id, v_data,
    'Storno n. ' || s.numero || '/' || s.esercizio, btrim(p_motivo), s.documento_numero, s.documento_data,
    v_righe, 'storno', s.id, s.id);
  IF s.origine = 'ratei_risconti' THEN
    SELECT * INTO g FROM public.contabilita_scritture WHERE id = private.contabilita_riapertura_ratei(s.company_id, s.esercizio);
    IF g.id IS NOT NULL THEN
      PERFORM public.contabilita_inserisci_scrittura(g.company_id, greatest(v_data, public.contabilita_data_utile(g.company_id, g.data_registrazione)),
        'Storno n. ' || g.numero || '/' || g.esercizio, btrim(p_motivo), g.documento_numero, g.documento_data,
        (SELECT jsonb_agg(jsonb_build_object('conto_id', conto_id, 'dare', avere, 'avere', dare, 'descrizione', descrizione) ORDER BY riga)
           FROM public.contabilita_righe WHERE scrittura_id = g.id), 'storno', g.id, g.id);
    END IF;
  ELSIF s.origine = 'ammortamenti' THEN
    DELETE FROM public.contabilita_cespiti_quote
     WHERE company_id = s.company_id AND esercizio = s.esercizio AND origine = 'ammortamenti';
  ELSIF private.contabilita_origine_automatica(s.origine) AND s.origine_id IS NOT NULL THEN
    -- Stornata da una persona, resta stornata: senza questo il giro automatico la riscrive da capo.
    INSERT INTO public.contabilita_escluse(company_id,origine,origine_id,esercizio,documento_numero,descrizione,motivo,autore)
      VALUES(s.company_id,s.origine,s.origine_id,s.esercizio,s.documento_numero,s.descrizione,btrim(p_motivo),auth.uid())
      ON CONFLICT (company_id,origine,origine_id) DO UPDATE
        SET motivo = excluded.motivo, autore = excluded.autore, created_at = now();
  END IF;
  RETURN v_storno;
END $function$;

-- ───────────────────────────────────────────────────────────────────────────────
-- 4. La liquidazione IVA segue la LIPE
-- ───────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.contabilita_liquida_iva(p_company uuid, p_dal date, p_al date, p_anteprima boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  k jsonb; v_id uuid; v_vendite numeric; v_acquisti numeric; v_saldo numeric; v_credito_prec numeric := 0;
  v_compensato numeric := 0; v_conto_credito text; v_righe jsonb := '[]'::jsonb; v_scrittura uuid; v_interessi numeric := 0; v_trimestrale boolean;
  v_anno int := extract(year FROM p_al)::int;
  v_soglia numeric := CASE WHEN extract(year FROM p_al) < 2024 THEN 25.82 ELSE 100 END;
  v_ultimo boolean := p_al = make_date(extract(year FROM p_al)::int, 12, 31);
  v_lipe jsonb; v_lipe_stato text; v_sc_vendite numeric; v_sc_acquisti numeric;
  v_reg_id uuid; v_reg_a_mano boolean; v_reg_vendite numeric; v_reg_acquisti numeric; v_sotto boolean; v_da_aggiornare boolean := false;
BEGIN
  IF NOT (CASE WHEN p_anteprima THEN public.contabilita_puo_leggere(p_company) ELSE public.contabilita_puo_scrivere(p_company) END)
     AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  IF p_dal IS NULL OR p_al IS NULL OR p_al < p_dal OR extract(year FROM p_dal) <> extract(year FROM p_al) THEN
    RAISE EXCEPTION 'Periodo non valido' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('contabilita-genera:' || p_company, 0));
  SELECT coalesce(jsonb_object_agg(chiave, id), '{}'::jsonb) INTO k FROM (
    SELECT DISTINCT ON (chiave) chiave, id FROM (
      SELECT coalesce(codice_standard, codice) AS chiave, id, codice_standard IS NOT NULL AS esplicito, codice
        FROM public.contabilita_conti WHERE company_id = p_company AND movimentabile AND attivo
    ) x ORDER BY chiave, esplicito DESC, codice
  ) y;
  IF NOT (k ? '13.10' AND k ? '05.10' AND k ? '13.11') THEN
    RAISE EXCEPTION 'Mancano i conti IVA su vendite, IVA su acquisti ed Erario c/IVA (13.10, 05.10, 13.11)' USING ERRCODE = '22023';
  END IF;
  v_conto_credito := CASE WHEN k ? '05.11' THEN '05.11' ELSE '13.11' END;
  v_id := md5('liquidazione-iva:' || p_company || ':' || p_dal || ':' || p_al)::uuid;

  -- I saldi delle scritture a fine periodo, liquidazioni comprese: l'IVA registrata e non ancora girata.
  SELECT coalesce(sum(r.avere - r.dare) FILTER (WHERE r.conto_id = (k->>'13.10')::uuid), 0),
         coalesce(sum(r.dare - r.avere) FILTER (WHERE r.conto_id = (k->>'05.10')::uuid), 0)
    INTO v_sc_vendite, v_sc_acquisti
    FROM public.contabilita_righe r JOIN public.contabilita_scritture s ON s.id = r.scrittura_id
   WHERE s.company_id = p_company AND s.data_registrazione <= p_al
     AND s.esercizio = v_anno;

  -- La LIPE confermata dello stesso periodo (stessi estremi), se c'è.
  SELECT f.data_summary, f.status INTO v_lipe, v_lipe_stato
    FROM public.fiscal_reports f
   WHERE f.company_id = p_company AND f.report_type = 'lipe'
     AND f.period_start = p_dal AND f.period_end = p_al
     AND f.status IN ('reviewed_commercialista', 'submitted', 'accepted_ade')
     AND jsonb_typeof(f.data_summary -> 'righi') = 'object'
   ORDER BY f.updated_at DESC NULLS LAST
   LIMIT 1;

  IF v_lipe IS NOT NULL THEN
    v_vendite := round(coalesce((v_lipe #>> '{righi,vp4}')::numeric, 0), 2);
    v_acquisti := round(coalesce((v_lipe #>> '{righi,vp5}')::numeric, 0), 2);
  ELSE
    v_vendite := v_sc_vendite;
    v_acquisti := v_sc_acquisti;
  END IF;

  -- Credito delle liquidazioni prima di questa: saldo dare del conto del credito a fine periodo, senza la
  -- liquidazione di questo stesso periodo né i suoi storni (rifatta una volta, il credito non si raddoppia).
  SELECT coalesce(sum(r.dare - r.avere), 0) INTO v_credito_prec
    FROM public.contabilita_righe r JOIN public.contabilita_scritture s ON s.id = r.scrittura_id
   WHERE s.company_id = p_company AND r.conto_id = (k->>v_conto_credito)::uuid AND s.data_registrazione <= p_al
     AND s.origine_id IS DISTINCT FROM v_id
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture o
                      WHERE o.id = s.storno_di AND o.origine = 'liquidazione_iva' AND o.origine_id = v_id)
     -- Dopo una chiusura il credito è già nell'apertura dell'anno: gli anni prima non si sommano di nuovo.
     AND (s.esercizio = v_anno OR NOT EXISTS (
           SELECT 1 FROM public.contabilita_scritture a WHERE a.company_id = p_company AND a.esercizio = v_anno
              AND a.origine = 'apertura' AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = a.id)));
  v_credito_prec := greatest(v_credito_prec, 0);
  v_saldo := v_vendite - v_acquisti;
  IF v_saldo > 0 THEN v_compensato := least(v_credito_prec, v_saldo); END IF;

  IF v_lipe IS NOT NULL THEN
    -- Gli interessi li ha già calcolati la LIPE (VP12: solo trimestrali, solo i primi tre trimestri).
    v_interessi := round(coalesce((v_lipe #>> '{righi,vp12}')::numeric, 0), 2);
    v_sotto := coalesce((v_lipe #>> '{righi,vp14_debito}')::numeric, 0) BETWEEN 0.01 AND v_soglia AND NOT v_ultimo;
  ELSE
    -- Trimestrale per opzione: 1% di interessi sul dovuto, non nel quarto trimestre (si versa con la dichiarazione).
    v_trimestrale := p_al - p_dal > 40 AND extract(month FROM p_al) < 12 AND EXISTS (SELECT 1 FROM public.fiscalita_impostazioni_iva i
      WHERE i.company_id = p_company AND i.anno = v_anno AND i.periodicita = 'trimestrale');
    IF v_trimestrale AND v_saldo - v_compensato > v_soglia THEN v_interessi := round((v_saldo - v_compensato) * 0.01, 2); END IF;
    v_sotto := v_saldo - v_compensato > 0 AND v_saldo - v_compensato <= v_soglia AND NOT v_ultimo;
  END IF;

  -- La scrittura che la LIPE di oggi chiede.
  IF v_lipe IS NOT NULL THEN
    v_righe := public.contabilita_riga(k->>'13.10', 'dare', v_vendite, 'IVA su vendite del periodo (VP4)')
            || public.contabilita_riga(k->>'05.10', 'avere', v_acquisti, 'IVA detratta del periodo (VP5)')
            || public.contabilita_riga(k->>v_conto_credito, 'avere', v_compensato, 'credito dei periodi precedenti');
    IF v_saldo > 0 THEN
      v_righe := v_righe || public.contabilita_riga(k->>'13.11', 'avere', v_saldo - v_compensato,
        CASE WHEN v_sotto THEN 'IVA da versare (sotto la soglia: col periodo successivo)' ELSE 'IVA da versare' END);
    ELSE
      v_righe := v_righe || public.contabilita_riga(k->>v_conto_credito, 'dare', -v_saldo, 'IVA a credito');
    END IF;
    IF v_interessi > 0 THEN
      v_righe := v_righe || public.contabilita_riga(k->>(CASE WHEN k ? '40.02' THEN '40.02' WHEN k ? '30.40' THEN '30.40' ELSE '30.01' END), 'dare', v_interessi, 'interessi 1% liquidazione trimestrale (VP12)')
                         || public.contabilita_riga(k->>'13.11', 'avere', v_interessi, 'interessi 1% liquidazione trimestrale (VP12)');
    END IF;
  END IF;

  -- Il periodo già registrato: gli importi della scrittura viva, per confrontarli con la LIPE.
  SELECT s.id, s.a_mano INTO v_reg_id, v_reg_a_mano FROM public.contabilita_scritture s
   WHERE s.company_id = p_company AND s.origine = 'liquidazione_iva' AND s.origine_id = v_id AND s.storno_di IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
   ORDER BY s.created_at DESC LIMIT 1;
  IF v_reg_id IS NOT NULL THEN
    SELECT coalesce(sum(r.dare - r.avere) FILTER (WHERE r.conto_id = (k->>'13.10')::uuid), 0),
           coalesce(sum(r.avere - r.dare) FILTER (WHERE r.conto_id = (k->>'05.10')::uuid), 0)
      INTO v_reg_vendite, v_reg_acquisti
      FROM public.contabilita_righe r WHERE r.scrittura_id = v_reg_id;
    -- La LIPE riconfermata con altri importi, o il credito di prima cambiato: la scrittura va rifatta.
    -- Corretta a mano (un altro conto, una riga divisa) resta com'è, finché l'IVA è quella della LIPE.
    v_da_aggiornare := v_lipe IS NOT NULL AND CASE WHEN coalesce(v_reg_a_mano, false)
      THEN v_reg_vendite <> v_vendite OR v_reg_acquisti <> v_acquisti
      ELSE NOT public.contabilita_righe_uguali(v_reg_id, v_righe) END;
  END IF;

  IF NOT p_anteprima THEN
    IF v_lipe IS NULL THEN
      RAISE EXCEPTION 'Conferma prima la liquidazione periodica (LIPE) di questo periodo: la contabilità registra quella'
        USING ERRCODE = '22023';
    END IF;
    IF v_reg_id IS NOT NULL AND NOT v_da_aggiornare THEN
      RAISE EXCEPTION 'Questo periodo è già liquidato con gli importi della LIPE confermata' USING ERRCODE = '23505';
    END IF;
    IF v_reg_id IS NULL AND jsonb_array_length(v_righe) = 0 THEN
      RAISE EXCEPTION 'Nessuna IVA da liquidare nel periodo' USING ERRCODE = '22023';
    END IF;
    IF v_reg_id IS NOT NULL THEN
      PERFORM public.contabilita_storna_viva(p_company, 'liquidazione_iva', v_id, 'Liquidazione IVA rifatta: la LIPE confermata è cambiata');
      v_reg_id := NULL; v_reg_vendite := NULL; v_reg_acquisti := NULL;
    END IF;
    IF jsonb_array_length(v_righe) > 0 THEN
      v_scrittura := public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, p_al), 'Liquidazione IVA',
        'Liquidazione IVA dal ' || to_char(p_dal, 'DD/MM/YYYY') || ' al ' || to_char(p_al, 'DD/MM/YYYY') || ' (LIPE confermata)',
        NULL, NULL, v_righe, 'liquidazione_iva', v_id, NULL);
      v_reg_id := v_scrittura; v_reg_vendite := v_vendite; v_reg_acquisti := v_acquisti;
    END IF;
    v_da_aggiornare := false;
  END IF;
  RETURN jsonb_build_object('iva_vendite', v_vendite, 'iva_acquisti', v_acquisti, 'saldo', v_saldo,
    'credito_precedente', v_credito_prec, 'compensato', v_compensato,
    'da_versare', greatest(v_saldo - v_compensato, 0),
    'sotto_minimo', v_sotto, 'soglia', v_soglia, 'a_credito', greatest(-v_saldo, 0),
    'gia_liquidato', v_reg_id IS NOT NULL, 'da_aggiornare', v_da_aggiornare,
    -- Registrata, ma la LIPE è stata riaperta e non ancora riconfermata.
    'lipe_da_riconfermare', v_reg_id IS NOT NULL AND v_lipe IS NULL,
    'interessi', v_interessi, 'scrittura_id', v_scrittura,
    'fonte', CASE WHEN v_lipe IS NOT NULL THEN 'lipe' ELSE 'scritture' END,
    'lipe_stato', v_lipe_stato,
    'lipe_da_versare', (v_lipe #>> '{righi,vp14_debito}')::numeric,
    'lipe_a_credito', (v_lipe #>> '{righi,vp14_credito}')::numeric,
    'scritture_iva_vendite', v_sc_vendite, 'scritture_iva_acquisti', v_sc_acquisti,
    'registrata_iva_vendite', v_reg_vendite, 'registrata_iva_acquisti', v_reg_acquisti);
END $function$;

-- ───────────────────────────────────────────────────────────────────────────────
-- 5. La stampa definitiva non anticipa la chiusura dell'anno prima
-- ───────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.contabilita_stampa_definitiva(p_company uuid, p_anno integer, p_al date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE e public.contabilita_esercizi; v_dal date; v_n int; v_aperto int;
BEGIN
  IF NOT public.contabilita_puo_scrivere(p_company) AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  IF p_al IS NULL OR extract(year FROM p_al) <> p_anno OR p_al > current_date THEN
    RAISE EXCEPTION 'Data non valida: dev''essere nell''esercizio e non nel futuro' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO e FROM public.contabilita_esercizi WHERE company_id = p_company AND anno = p_anno FOR UPDATE;
  -- La chiusura dell'anno prima scrive l'apertura al 1° gennaio: in un giornale già stampato non entrerebbe
  -- più, e l'anno prima non si chiuderebbe. Con l'apertura già nel giornale non c'è niente da aspettare.
  SELECT min(s.esercizio) INTO v_aperto FROM public.contabilita_scritture s
   WHERE s.company_id = p_company AND s.esercizio < p_anno
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_esercizi c WHERE c.company_id = p_company AND c.anno = s.esercizio AND c.chiuso_il IS NOT NULL);
  IF v_aperto IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.contabilita_scritture a WHERE a.company_id = p_company AND a.esercizio = p_anno AND a.origine = 'apertura'
          AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = a.id)) THEN
    RAISE EXCEPTION 'Chiudi prima l''esercizio %: la chiusura scrive l''apertura al 01/01/%, che in un giornale già stampato non entrerebbe più', v_aperto, v_aperto + 1 USING ERRCODE = '22023';
  END IF;
  -- Ammortamenti, rimanenze, ratei, TFR e chiusura stanno al 31/12: stampato quel giorno, l'anno non
  -- si chiuderebbe più.
  IF p_al = make_date(p_anno, 12, 31) AND e.chiuso_il IS NULL THEN
    RAISE EXCEPTION 'Il 31/12 si stampa dopo la chiusura dell''esercizio: le scritture di fine anno vanno a quella data. Stampa fino al 30/12, o chiudi prima' USING ERRCODE = '22023';
  END IF;
  IF e.stampato_fino_al IS NOT NULL AND p_al <= e.stampato_fino_al THEN
    RAISE EXCEPTION 'Il giornale è già stampato in definitivo fino al %', to_char(e.stampato_fino_al, 'DD/MM/YYYY') USING ERRCODE = '22023';
  END IF;
  v_dal := coalesce(e.stampato_fino_al + 1, make_date(p_anno, 1, 1));
  SELECT count(*) INTO v_n FROM public.contabilita_scritture
   WHERE company_id = p_company AND esercizio = p_anno AND data_registrazione BETWEEN v_dal AND p_al;
  INSERT INTO public.contabilita_esercizi (company_id, anno, stampato_fino_al, stampe, aggiornato_il)
  VALUES (p_company, p_anno, p_al, jsonb_build_array(jsonb_build_object('dal', v_dal, 'al', p_al, 'scritture', v_n, 'il', now(), 'da', auth.uid())), now())
  ON CONFLICT (company_id, anno) DO UPDATE SET stampato_fino_al = p_al, aggiornato_il = now(),
    stampe = public.contabilita_esercizi.stampe || jsonb_build_array(jsonb_build_object('dal', v_dal, 'al', p_al, 'scritture', v_n, 'il', now(), 'da', auth.uid()));
  RETURN jsonb_build_object('dal', v_dal, 'al', p_al, 'scritture', v_n);
END $function$;

-- ───────────────────────────────────────────────────────────────────────────────
-- 6. La chiusura porta all'anno dopo l'IVA che si detrae l'anno dopo
-- ───────────────────────────────────────────────────────────────────────────────

-- Vero quando l'IVA dell'anno è tutta liquidata: l'ultimo periodo è nel giornale e nessuna LIPE confermata
-- dell'anno manca. Quello che resta sui conti (fatture arrivate a gennaio, IVA differita, centesimi) è dell'anno dopo.
CREATE OR REPLACE FUNCTION private.contabilita_iva_anno_liquidata(p_company uuid, p_anno integer)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT (public.contabilita_documento_registrato(p_company, 'liquidazione_iva',
            md5('liquidazione-iva:' || p_company || ':' || make_date(p_anno, 12, 1) || ':' || make_date(p_anno, 12, 31))::uuid)
       OR public.contabilita_documento_registrato(p_company, 'liquidazione_iva',
            md5('liquidazione-iva:' || p_company || ':' || make_date(p_anno, 10, 1) || ':' || make_date(p_anno, 12, 31))::uuid))
     AND NOT EXISTS (
       SELECT 1 FROM public.fiscal_reports f
        WHERE f.company_id = p_company AND f.report_type = 'lipe' AND extract(year FROM f.period_end) = p_anno
          AND f.status IN ('reviewed_commercialista', 'submitted', 'accepted_ade')
          AND jsonb_typeof(f.data_summary -> 'righi') = 'object'
          AND (coalesce((f.data_summary #>> '{righi,vp4}')::numeric, 0) <> 0 OR coalesce((f.data_summary #>> '{righi,vp5}')::numeric, 0) <> 0)
          AND NOT public.contabilita_documento_registrato(p_company, 'liquidazione_iva',
                md5('liquidazione-iva:' || p_company || ':' || f.period_start || ':' || f.period_end)::uuid))
$function$;
REVOKE ALL ON FUNCTION private.contabilita_iva_anno_liquidata(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.contabilita_iva_anno_liquidata(uuid, integer) TO service_role;

-- La chiusura vive dietro l'involucro commerciale: il corpo è la copia «raw» (il numero cambia da un
-- database all'altro). Si cambiano due righe del suo testo, e se non ci sono la migrazione si ferma.
DO $chiudi$
DECLARE v_nome text; v_oid oid; v_testo text; v_nuovo text;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_testo FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'contabilita_chiudi_esercizio';
  v_nome := substring(v_testo from 'private\.commercial_r(?:ls|aw)_rpc_([0-9]+)\(');
  IF v_nome IS NULL THEN
    SELECT p.oid INTO v_oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'contabilita_chiudi_esercizio';
  ELSE
    SELECT p.oid INTO v_oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'private' AND p.proname = 'commercial_raw_rpc_' || v_nome;
  END IF;
  IF v_oid IS NULL THEN RAISE EXCEPTION 'Chiusura dell''esercizio: corpo non trovato'; END IF;
  v_testo := pg_get_functiondef(v_oid);
  IF position('contabilita_iva_anno_liquidata' in v_testo) > 0 THEN RETURN; END IF;
  v_nuovo := replace(v_testo, $a$'iva_non_liquidata', v_iva,$a$,
    $b$'iva_non_liquidata', CASE WHEN private.contabilita_iva_anno_liquidata(p_company, p_anno) THEN 0 ELSE v_iva END,
      -- Già liquidato tutto: quello che resta è di fatture che si detraggono l'anno dopo, e passa nell'apertura.
      'iva_a_nuovo', CASE WHEN private.contabilita_iva_anno_liquidata(p_company, p_anno) THEN v_iva ELSE 0 END,$b$);
  v_nuovo := replace(v_nuovo, 'IF v_iva <> 0 THEN', 'IF v_iva <> 0 AND NOT private.contabilita_iva_anno_liquidata(p_company, p_anno) THEN');
  IF (length(v_nuovo) - length(replace(v_nuovo, 'contabilita_iva_anno_liquidata', ''))) / length('contabilita_iva_anno_liquidata') <> 3 THEN
    RAISE EXCEPTION 'Chiusura dell''esercizio: il testo da correggere non è quello atteso';
  END IF;
  EXECUTE v_nuovo;
END $chiudi$;

-- ───────────────────────────────────────────────────────────────────────────────
-- 7. Ratei e risconti che durano più anni
-- ───────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.contabilita_ratei_risconti_registra(p_company uuid, p_anno integer, p_anteprima boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  k jsonb := public.contabilita_conti_per_ruolo(p_company);
  v_id uuid := md5('ratei_risconti:' || p_company || ':' || p_anno)::uuid;
  v_id_storno uuid := md5('riapertura_ratei_risconti:' || p_company || ':' || p_anno)::uuid;
  x record; v_q numeric; v_righe jsonb := '[]'::jsonb; v_elenco jsonb := '[]'::jsonb; v_mancano text[] := '{}';
  v_ruolo text; v_vecchia record; v_vecchia_ap record; v_registrata boolean; v_da_aggiornare boolean := false; v_tot numeric := 0;
  v_prima_registrata boolean; v_sospese int := 0;
BEGIN
  IF NOT (CASE WHEN p_anteprima THEN public.contabilita_puo_leggere(p_company) ELSE public.contabilita_puo_scrivere(p_company) END)
     AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  -- Una registrazione alla volta per azienda: con il giro automatico e un'altra scheda aperta non nascono doppioni.
  IF NOT p_anteprima THEN PERFORM pg_advisory_xact_lock(hashtextextended('contabilita-genera:' || p_company, 0)); END IF;
  v_prima_registrata := private.contabilita_riapertura_ratei(p_company, p_anno - 1) IS NOT NULL;
  FOR x IN SELECT r.*, c.codice, c.descrizione AS conto_descrizione FROM public.contabilita_ratei_risconti r
             JOIN public.contabilita_conti c ON c.id = r.conto_id
            WHERE r.company_id = p_company AND (r.esercizio = p_anno
              -- Inserita in un anno prima e ancora in corso: la riapertura del 1° gennaio ha rimesso sul conto
              -- tutto il residuo, e la parte oltre il 31/12 va rimandata di nuovo. Se qualcuno l'ha riscritta
              -- a mano in un anno dopo, conta quella.
              OR (r.esercizio < p_anno AND r.tipo NOT LIKE 'fattura%' AND r.al > make_date(p_anno, 12, 31)
                  AND NOT EXISTS (SELECT 1 FROM public.contabilita_ratei_risconti n
                                   WHERE n.company_id = r.company_id AND n.esercizio > r.esercizio AND n.esercizio <= p_anno
                                     AND n.tipo = r.tipo AND n.conto_id = r.conto_id AND n.dal = r.dal AND n.al = r.al AND n.importo = r.importo)))
            ORDER BY r.tipo, r.created_at LOOP
    -- L'anno prima non registrato: sul conto non è tornato niente, e non c'è niente da rimandare.
    IF x.esercizio < p_anno AND NOT v_prima_registrata THEN v_sospese := v_sospese + 1; CONTINUE; END IF;
    v_q := public.contabilita_quota_rateo_risconto(x.tipo, x.importo, x.dal, x.al, p_anno);
    v_ruolo := CASE x.tipo WHEN 'risconto_attivo' THEN '07.02' WHEN 'rateo_attivo' THEN '07.01' WHEN 'risconto_passivo' THEN '14.02'
      WHEN 'fattura_da_ricevere' THEN '13.05' WHEN 'fattura_da_emettere' THEN '05.02' ELSE '14.01' END;
    IF NOT k ? v_ruolo AND NOT v_ruolo = ANY (v_mancano) THEN v_mancano := array_append(v_mancano, v_ruolo); END IF;
    v_elenco := v_elenco || jsonb_build_array(jsonb_build_object('id', x.id, 'tipo', x.tipo, 'descrizione', x.descrizione,
      'conto', x.codice || ' ' || x.conto_descrizione, 'importo', x.importo, 'dal', x.dal, 'al', x.al, 'quota', v_q,
      'esercizio', x.esercizio, 'da_anni_prima', x.esercizio < p_anno));
    -- Senza il conto del ruolo la riga non si scrive: l'anteprima lo segnala, la registrazione si ferma.
    IF v_q > 0 AND k ? v_ruolo THEN
      v_tot := v_tot + v_q;
      -- Attivi: in dare il conto di rateo/risconto; passivi: in avere. Il costo/ricavo dall'altra parte.
      IF x.tipo IN ('risconto_attivo', 'rateo_attivo', 'fattura_da_emettere') THEN
        v_righe := v_righe || public.contabilita_riga(k->>v_ruolo, 'dare', v_q, x.descrizione) || public.contabilita_riga(x.conto_id::text, 'avere', v_q, x.descrizione);
      ELSE
        v_righe := v_righe || public.contabilita_riga(x.conto_id::text, 'dare', v_q, x.descrizione) || public.contabilita_riga(k->>v_ruolo, 'avere', v_q, x.descrizione);
      END IF;
    END IF;
  END LOOP;

  SELECT * INTO v_vecchia FROM public.contabilita_scritture s
   WHERE s.company_id = p_company AND s.origine = 'ratei_risconti' AND s.origine_id = v_id
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
   ORDER BY s.created_at DESC LIMIT 1;
  v_registrata := v_vecchia.id IS NOT NULL;
  -- Registrati, ma l'elenco di oggi non è più quello: vanno rifatti.
  v_da_aggiornare := v_registrata AND cardinality(v_mancano) = 0 AND NOT public.contabilita_righe_uguali(v_vecchia.id, v_righe);

  IF NOT p_anteprima THEN
    IF cardinality(v_mancano) > 0 THEN
      RAISE EXCEPTION 'Manca il conto per: % (indicalo in Fine anno, nel riquadro dei conti da usare)', array_to_string(v_mancano, ', ') USING ERRCODE = '22023';
    END IF;
    IF NOT v_registrata OR v_da_aggiornare THEN
      -- Via le due di prima (31/12 e la sua riapertura all'01/01), poi le nuove.
      IF v_registrata THEN
        PERFORM public.contabilita_inserisci_scrittura(p_company, v_vecchia.data_registrazione, 'Storno n. ' || v_vecchia.numero || '/' || v_vecchia.esercizio,
          'Ratei e risconti cambiati', NULL, NULL,
          (SELECT jsonb_agg(jsonb_build_object('conto_id', conto_id, 'dare', avere, 'avere', dare, 'descrizione', descrizione) ORDER BY riga)
             FROM public.contabilita_righe WHERE scrittura_id = v_vecchia.id), 'storno', v_vecchia.id, v_vecchia.id);
        SELECT * INTO v_vecchia_ap FROM public.contabilita_scritture s
         WHERE s.company_id = p_company AND s.origine = 'riapertura_ratei_risconti' AND s.origine_id = v_id_storno
           AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
         ORDER BY s.created_at DESC LIMIT 1;
        IF v_vecchia_ap.id IS NOT NULL THEN
          PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, v_vecchia_ap.data_registrazione), 'Storno n. ' || v_vecchia_ap.numero || '/' || v_vecchia_ap.esercizio,
            'Ratei e risconti cambiati', NULL, NULL,
            (SELECT jsonb_agg(jsonb_build_object('conto_id', conto_id, 'dare', avere, 'avere', dare, 'descrizione', descrizione) ORDER BY riga)
               FROM public.contabilita_righe WHERE scrittura_id = v_vecchia_ap.id), 'storno', v_vecchia_ap.id, v_vecchia_ap.id);
        END IF;
      END IF;
      IF jsonb_array_length(v_righe) > 0 THEN
        PERFORM public.contabilita_inserisci_scrittura(p_company, make_date(p_anno, 12, 31), 'Ratei e risconti',
          'Ratei e risconti al 31/12/' || p_anno, NULL, NULL, v_righe, 'ratei_risconti', v_id, NULL);
        -- All'01/01 dell'anno dopo la stessa scrittura al contrario: la competenza torna sui costi e ricavi.
        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, make_date(p_anno + 1, 1, 1)), 'Riapertura ratei e risconti',
          'Storno dei ratei e risconti del ' || p_anno, NULL, NULL,
          (SELECT jsonb_agg(jsonb_build_object('conto_id', y->>'conto_id', 'dare', coalesce((y->>'avere')::numeric, 0), 'avere', coalesce((y->>'dare')::numeric, 0), 'descrizione', y->>'descrizione'))
             FROM jsonb_array_elements(v_righe) y),
          'riapertura_ratei_risconti', v_id_storno, NULL);
      END IF;
      v_registrata := jsonb_array_length(v_righe) > 0;
      v_da_aggiornare := false;
    END IF;
  END IF;
  RETURN jsonb_build_object('voci', v_elenco, 'totale', v_tot, 'registrata', v_registrata, 'da_aggiornare', v_da_aggiornare,
    'conti_mancanti', to_jsonb(v_mancano),
    -- Voci di anni prima ancora in corso, che aspettano la registrazione dell'anno prima.
    'da_anni_prima_sospese', v_sospese);
END $function$;

-- ───────────────────────────────────────────────────────────────────────────────
-- 8. Cespiti: il conto giusto da proporre
-- ───────────────────────────────────────────────────────────────────────────────

-- «Macchine d'ufficio» finiva fra gli impianti, «automobile» fra i mobili, e un bene senza parole note
-- andava su «Attrezzature» col fondo di «altri beni»: il fondo è sempre quello del suo conto. Il tipo
-- scelto conta prima della descrizione («Attrezzature» + «kit per autocarro» finiva fra gli automezzi).
-- Le partecipazioni non sono beni materiali e non si ammortizzano.
CREATE OR REPLACE FUNCTION public.contabilita_cespite_ruoli(p_categoria text, p_sottocategoria text, p_descrizione text)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN lower(coalesce(p_categoria, '')) LIKE 'immater%' THEN
      -- Le immateriali si ammortizzano in diretta: il fondo è il conto del bene.
      jsonb_build_object('bene', x.b, 'fondo', x.b, 'ammortamento', '30.20')
    WHEN lower(coalesce(p_categoria, '')) LIKE 'finanz%' THEN
      jsonb_build_object('bene', '03.01', 'fondo', '03.01', 'ammortamento', '30.21')
    ELSE jsonb_build_object('ammortamento', '30.21', 'bene', y.m,
      'fondo', CASE y.m WHEN '02.01' THEN '02.90' WHEN '02.02' THEN '02.91' WHEN '02.03' THEN '02.92' ELSE '02.93' END) END
  FROM (SELECT CASE WHEN lower(coalesce(p_sottocategoria, '') || ' ' || coalesce(p_descrizione, '')) ~ '(software|licenz)' THEN '01.01' ELSE '01.02' END AS b) x
  CROSS JOIN LATERAL (SELECT coalesce((
    SELECT c.m FROM unnest(ARRAY[lower(coalesce(p_sottocategoria, '')), lower(coalesce(p_descrizione, ''))]) WITH ORDINALITY u(t, n)
     CROSS JOIN LATERAL (SELECT CASE
       WHEN u.t ~ '(fabbricat|immobil|capannon|terren)' THEN '02.01'
       WHEN u.t ~ '(automezz|autocarr|autovett|automobil|motocarr|furgon|veicol|rimorchi|\mauto\M|\mcamion\M)' THEN '02.04'
       WHEN u.t ~ 'impiant' THEN '02.02'
       WHEN u.t ~ '(ufficio|computer|notebook|\mpc\M|stampant|arred|macchin\w* elettronic)' THEN '02.05'
       WHEN u.t ~ '(macchin|\mgru\M|escavat|\mpala\M|betonier|gruppo elettrogen)' THEN '02.02'
       WHEN u.t ~ '(attrezz|ponteggi|utensil|cassefor)' THEN '02.03'
       WHEN u.t ~ 'mobil' THEN '02.05' END AS m) c
     WHERE c.m IS NOT NULL ORDER BY u.n LIMIT 1), '02.03') AS m) y;
$function$;

-- Una partecipazione caricata con un'aliquota (il modulo proponeva 20%) entrava negli ammortamenti.
CREATE OR REPLACE FUNCTION public.contabilita_cespite_aliquota(c public.cespiti)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT CASE WHEN lower(coalesce(c.categoria, '')) LIKE 'finanz%' THEN NULL
    ELSE coalesce(nullif(c.aliquota_amm, 0), CASE WHEN c.vita_utile_mesi > 0 THEN round(1200.0 / c.vita_utile_mesi, 4) END) END;
$function$;

-- ───────────────────────────────────────────────────────────────────────────────
-- 9. I saldi iniziali di chi parte adesso
-- ───────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.contabilita_registra_apertura(p_company uuid, p_anno integer, p_righe jsonb, p_descrizione text DEFAULT NULL)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_conto text; v_num int;
BEGIN
  IF NOT public.contabilita_puo_scrivere(p_company) THEN RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('contabilita-genera:' || p_company, 0));
  SELECT s.numero INTO v_num FROM public.contabilita_scritture s
   WHERE s.company_id = p_company AND s.esercizio = p_anno AND s.origine = 'apertura'
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id) LIMIT 1;
  IF v_num IS NOT NULL THEN
    RAISE EXCEPTION 'Il % ha già i suoi saldi iniziali (scrittura n. %): aprila dall''elenco per correggerla', p_anno, v_num USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_righe) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Servono almeno due righe' USING ERRCODE = '22023'; END IF;
  -- Costi e ricavi partono da zero ogni anno: nei saldi iniziali non ci stanno.
  SELECT c.codice || ' ' || c.descrizione INTO v_conto
    FROM jsonb_array_elements(p_righe) y JOIN public.contabilita_conti c ON c.id = (y->>'conto_id')::uuid AND c.company_id = p_company
   WHERE c.natura::text NOT IN ('attivo', 'passivo') LIMIT 1;
  IF v_conto IS NOT NULL THEN
    RAISE EXCEPTION 'Nei saldi iniziali vanno solo conti del patrimonio: «%» è un costo o un ricavo', v_conto USING ERRCODE = '22023';
  END IF;
  -- Un identificativo suo, diverso da quello della chiusura: riaprire l'anno prima non la tocca.
  RETURN public.contabilita_inserisci_scrittura(p_company, make_date(p_anno, 1, 1), 'Apertura conti',
    coalesce(nullif(btrim(coalesce(p_descrizione, '')), ''), 'Saldi iniziali al 01/01/' || p_anno), NULL, NULL,
    p_righe, 'apertura', md5('apertura-iniziale:' || p_company || ':' || p_anno)::uuid, NULL);
END $function$;
REVOKE ALL ON FUNCTION public.contabilita_registra_apertura(uuid, integer, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contabilita_registra_apertura(uuid, integer, jsonb, text) TO authenticated, service_role;

-- ───────────────────────────────────────────────────────────────────────────────
-- 10. Partitari: di chi è ogni riga di crediti e debiti
-- ───────────────────────────────────────────────────────────────────────────────

-- La partita IVA o il codice fiscale scritti sempre nello stesso modo («IT 0123…» e «0123…» sono la stessa).
CREATE OR REPLACE FUNCTION private.contabilita_codice_fiscale_pulito(VARIADIC p_codici text[])
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT regexp_replace(c, '^IT(?=[0-9]{11}$)', '') FROM (
    SELECT nullif(regexp_replace(upper(coalesce(x, '')), '[^A-Z0-9]', '', 'g'), '') AS c, n
      FROM unnest(p_codici) WITH ORDINALITY u(x, n)) y
   WHERE c IS NOT NULL ORDER BY n LIMIT 1
$function$;
REVOKE ALL ON FUNCTION private.contabilita_codice_fiscale_pulito(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.contabilita_codice_fiscale_pulito(text[]) TO authenticated, service_role;

-- `soggetto_id`: identità certa (partita IVA, codice fiscale o scheda). `soggetto_nome_id`: solo il nome scritto
-- sul documento; tiene insieme le fatture senza partita IVA, ma non prova che sia la stessa impresa.
CREATE OR REPLACE VIEW public.contabilita_identita_partite WITH (security_invoker=true) AS
SELECT s.company_id, s.esercizio, s.id,
  md5(s.company_id::text || ':' || k.identita) AS soggetto_id,
  CASE WHEN k.identita IS NULL THEN md5(s.company_id::text || ':nome:' || nullif(btrim(regexp_replace(upper(k.nome), '[^[:alnum:]]+', ' ', 'g')), '')) END AS soggetto_nome_id,
  k.nome AS soggetto_nome
FROM public.contabilita_scritture s
LEFT JOIN public.contabilita_scritture o ON o.company_id = s.company_id AND o.id = s.storno_di
CROSS JOIN LATERAL (SELECT coalesce(o.origine, s.origine) AS tipo, coalesce(o.origine_id, s.origine_id) AS rif) x
LEFT JOIN public.prima_nota_entries pn ON pn.company_id = s.company_id AND pn.id = x.rif AND x.tipo IN ('prima_nota', 'incasso_documento')
LEFT JOIN public.invoice_payments ip ON ip.company_id = s.company_id AND ip.id = x.rif AND x.tipo = 'incasso'
LEFT JOIN public.invoices i ON i.company_id = s.company_id AND i.id = CASE
  WHEN x.tipo IN ('fattura_emessa', 'incasso_fattura') THEN x.rif ELSE coalesce(ip.invoice_id, pn.invoice_id) END
LEFT JOIN public.documenti_fiscali d ON d.company_id = s.company_id AND d.id = CASE
  WHEN x.tipo IN ('fattura_emessa', 'ritenuta_subita') THEN x.rif ELSE pn.documento_fiscale_id END
-- Il pagamento registrato dalla banca porta alla sua riconciliazione, e quella alla fattura.
LEFT JOIN public.bank_reconciliations br ON br.company_id = s.company_id AND br.id = x.rif AND x.tipo = 'pagamento_banca'
-- Il movimento di prima nota che paga un costo porta alla fattura di quel costo.
LEFT JOIN LATERAL (SELECT g.id FROM public.fatture_ricevute g
   WHERE g.company_id = s.company_id AND g.company_cost_id = pn.cost_id ORDER BY g.data_fattura, g.id LIMIT 1) fc ON pn.cost_id IS NOT NULL
LEFT JOIN public.fatture_ricevute f ON f.company_id = s.company_id AND f.id = CASE
  WHEN x.tipo IN ('fattura_ricevuta', 'pagamento') THEN x.rif ELSE coalesce(br.fattura_ricevuta_id, fc.id) END
LEFT JOIN public.company_costs kc ON kc.company_id = s.company_id AND kc.id = coalesce(f.company_cost_id, pn.cost_id)
LEFT JOIN public.suppliers fo ON fo.company_id = s.company_id AND fo.id = coalesce(f.fornitore_id, kc.supplier_id, pn.supplier_id)
CROSS JOIN LATERAL (
  SELECT coalesce(
    'passiva:' || private.contabilita_codice_fiscale_pulito(f.cedente_piva, f.cedente_cf, fo.vat_number, fo.fiscal_code),
    'fornitore:' || coalesce(f.fornitore_id, kc.supplier_id, pn.supplier_id)::text,
    'attiva:' || private.contabilita_codice_fiscale_pulito(i.client_vat_number, d.cliente_snapshot->>'partita_iva', i.client_fiscal_code, d.cliente_snapshot->>'codice_fiscale'),
    'cliente:' || i.client_id::text) AS identita,
    coalesce(nullif(btrim(f.cedente_ragione_sociale), ''), nullif(btrim(fo.name), ''), nullif(btrim(i.client_company_name), ''),
      nullif(btrim(d.cliente_snapshot->>'ragione_sociale'), '')) AS nome
) k;
REVOKE ALL ON public.contabilita_identita_partite FROM PUBLIC, anon;
GRANT SELECT ON public.contabilita_identita_partite TO authenticated, service_role;

-- I partitari di un anno in una lettura sola, uguali per chiunque possa leggere la contabilità: la vista segue
-- i permessi sulle fatture, e a chi ha solo la Prima nota lasciava metà delle righe senza nome.
--   scritture  la partita di ogni scrittura che tocca clienti o fornitori («id:…» certa, «nome:…» solo per nome)
--   soggetti   il nome in anagrafica di ogni partita
--   riporto    crediti e debiti che l'anno porta con sé dagli anni prima, uno per soggetto: l'apertura li scrive
--              in una riga sola per conto, e il secondo anno non diceva più chi deve quanto
CREATE OR REPLACE FUNCTION public.contabilita_partite_soggetti(p_company uuid, p_anno integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_conti uuid[]; v_scritture jsonb; v_soggetti jsonb; v_riporto jsonb;
BEGIN
  IF NOT public.contabilita_puo_leggere(p_company) AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  -- Gli stessi conti che la pagina divide per soggetto: clienti e fornitori, per ruolo o per nome.
  SELECT array_agg(c.id) INTO v_conti FROM public.contabilita_conti c
   WHERE c.company_id = p_company
     AND (coalesce(c.codice_standard, c.codice) IN ('05.01', '13.04') OR c.descrizione ~* '\m(clienti|fornitori)\M');

  WITH p AS MATERIALIZED (
    SELECT i.id, coalesce('id:' || i.soggetto_id, 'nome:' || i.soggetto_nome_id) AS chiave, i.soggetto_nome AS nome
      FROM public.contabilita_identita_partite i
     WHERE i.company_id = p_company AND i.esercizio = p_anno
       AND EXISTS (SELECT 1 FROM public.contabilita_righe r WHERE r.scrittura_id = i.id AND r.conto_id = ANY (v_conti))
  )
  SELECT (SELECT jsonb_object_agg(p.id, p.chiave) FROM p WHERE p.chiave IS NOT NULL),
         (SELECT jsonb_object_agg(n.chiave, n.nome) FROM (
            SELECT p.chiave, mode() WITHIN GROUP (ORDER BY p.nome) AS nome FROM p
             WHERE p.chiave IS NOT NULL AND p.nome IS NOT NULL GROUP BY p.chiave) n)
    INTO v_scritture, v_soggetti;

  -- Senza l'apertura della chiusura l'anno parte da zero, o dai saldi scritti a mano: niente da dividere.
  IF EXISTS (SELECT 1 FROM public.contabilita_scritture a WHERE a.company_id = p_company AND a.esercizio = p_anno
                AND a.origine = 'apertura' AND a.origine_id = md5('apertura:' || p_company || ':' || p_anno)::uuid
                AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = a.id)) THEN
    SELECT jsonb_agg(jsonb_build_object('conto_id', z.conto_id, 'chiave', z.chiave, 'nome', z.nome, 'saldo', z.saldo) ORDER BY z.nome)
      INTO v_riporto
      FROM (
        SELECT m.conto_id, m.chiave, mode() WITHIN GROUP (ORDER BY m.nome) AS nome, sum(m.importo) AS saldo
          FROM (
            SELECT r.conto_id, r.dare - r.avere AS importo,
                   -- Senza anagrafica si divide per quello che c'è scritto sulla riga, e resta da verificare.
                   coalesce('id:' || i.soggetto_id, 'nome:' || i.soggetto_nome_id, 'testo:' || md5(coalesce(r.descrizione, s.descrizione, ''))) AS chiave,
                   coalesce(i.soggetto_nome, r.descrizione, s.descrizione) AS nome
              FROM public.contabilita_scritture s
              JOIN public.contabilita_righe r ON r.scrittura_id = s.id AND r.conto_id = ANY (v_conti)
              LEFT JOIN public.contabilita_scritture o ON o.id = s.storno_di
              LEFT JOIN public.contabilita_identita_partite i ON i.id = s.id AND i.company_id = p_company
             WHERE s.company_id = p_company AND s.esercizio < p_anno
               -- Le aperture nate da una chiusura ripetono i saldi degli anni prima; quella scritta a mano no.
               AND NOT (coalesce(o.origine, s.origine) = 'apertura'
                        AND coalesce(o.origine_id, s.origine_id) = md5('apertura:' || p_company || ':' || coalesce(o.esercizio, s.esercizio))::uuid)
          ) m
         GROUP BY m.conto_id, m.chiave HAVING sum(m.importo) <> 0) z;
  END IF;
  RETURN jsonb_build_object('scritture', coalesce(v_scritture, '{}'::jsonb), 'soggetti', coalesce(v_soggetti, '{}'::jsonb),
    'riporto', coalesce(v_riporto, '[]'::jsonb));
END $function$;
REVOKE ALL ON FUNCTION public.contabilita_partite_soggetti(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contabilita_partite_soggetti(uuid, integer) TO authenticated, service_role;
