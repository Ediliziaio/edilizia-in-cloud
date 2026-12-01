-- Registro dei beni sotto sorveglianza e rettifica della detrazione (art. 19-bis2 DPR 633/72;
-- art. 59 del Testo unico IVA, D.Lgs. 19/01/2026 n. 10, applicabile dal 1° gennaio 2027).
--
-- Il testo dell'art. 59 è stato letto sulla Gazzetta Ufficiale (Suppl. ord. n. 4/L alla GU
-- n. 24 del 30/01/2026), che lo dichiara corrispondente all'art. 19-bis2. Da lì vengono i
-- numeri usati qui, e tre cose che l'analisi di conformità riportava diversamente:
--
--  1. La sorveglianza dei beni ammortizzabili decorre dall'anno di ENTRATA IN FUNZIONE
--     («nell'anno della loro entrata in funzione ovvero nei quattro anni successivi»), non
--     dall'anno di acquisto. Per i fabbricati sono dieci anni «decorrenti da quello di
--     acquisto o di ultimazione»; per le aree fabbricabili la decorrenza è l'ultimazione dei
--     fabbricati che vi insistono. Per questo le tre date stanno in tre colonne distinte.
--  2. Il quinto (o il decimo) si calcola sulla differenza fra la detrazione OPERATA e quella
--     corrispondente alla percentuale dell'anno: la base è l'IMPOSTA sull'acquisto, non
--     l'imposta detratta. Servono entrambe, quindi sono due colonne.
--  3. La soglia di costo unitario: il DPR 633/72 la scrive in lire (un milione = 516,46 €),
--     il Testo unico in euro (516,45 €). Un centesimo di differenza al confine. Qui si usa
--     516,46 e la differenza è dichiarata, non appianata.
--
-- Quello che questa migrazione NON fa: non scrive nulla da sola. Un bene entra nel registro
-- solo per scelta esplicita dell'utente. Un bene entrato per sbaglio produce rettifiche
-- sbagliate per dieci anni.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE TABLE IF NOT EXISTS public.iva_beni_sorvegliati (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  -- Il documento d'acquisto. Nullable: un bene può entrare per fusione, scissione o
  -- conferimento (art. 59 c. 6), e allora la fattura è di un altro soggetto.
  fattura_ricevuta_id uuid REFERENCES public.fatture_ricevute(id) ON DELETE SET NULL,
  documento_riferimento text CHECK (documento_riferimento IS NULL OR length(btrim(documento_riferimento)) BETWEEN 1 AND 200),
  descrizione text NOT NULL CHECK (length(btrim(descrizione)) BETWEEN 1 AND 300),
  -- 'ammortizzabile' e 'immateriale' → quinquennio; 'fabbricato' e 'area_fabbricabile' → decennio.
  natura text NOT NULL CHECK (natura IN ('ammortizzabile','immateriale','fabbricato','area_fabbricabile')),
  data_acquisto date NOT NULL,
  -- Fa decorrere il quinquennio dei beni ammortizzabili. Se manca, la sorveglianza non è
  -- ancora iniziata e il bene non produce rettifiche: non si presume l'entrata in funzione.
  data_entrata_funzione date,
  -- Fabbricati: dieci anni dall'acquisto o dall'ultimazione. Aree: dall'ultimazione.
  data_ultimazione date,
  costo_unitario numeric(14,2) NOT NULL CHECK (costo_unitario > 0),
  -- Base del quinto/decimo: l'imposta sull'acquisto, non quella detratta.
  imposta_acquisto numeric(14,2) NOT NULL CHECK (imposta_acquisto >= 0),
  imposta_detratta numeric(14,2) NOT NULL CHECK (imposta_detratta >= 0),
  percentuale_detrazione_origine numeric(5,2) NOT NULL CHECK (percentuale_detrazione_origine BETWEEN 0 AND 100),
  -- Serve alla soglia del 25%: oltre, il bene non è ammortizzabile ai fini dell'articolo.
  coefficiente_ammortamento numeric(5,2) CHECK (coefficiente_ammortamento IS NULL OR coefficiente_ammortamento BETWEEN 0 AND 100),
  -- §3.3 dell'analisi di conformità: quali acquisti sono promiscui e quali specificamente
  -- afferenti a operazioni imponibili è una valutazione, non un calcolo. Il valore
  -- predefinito «promiscuo» (true) è prudente, non è la risposta: la classificazione va
  -- concordata col commercialista. A false il bene non si rettifica per variazione del
  -- pro-rata (resta la rettifica per cambio di destinazione e per cessione).
  pro_rata_applicabile boolean NOT NULL DEFAULT true,
  -- Art. 59 c. 3, ultimo periodo: la rettifica si può fare anche sotto i dieci punti, a
  -- condizione di adottare lo stesso criterio per cinque anni consecutivi e di comunicarlo
  -- con la dichiarazione annuale. È un'opzione del contribuente, non un automatismo.
  opzione_sotto_soglia boolean NOT NULL DEFAULT false,
  anno_inizio_sorveglianza integer CHECK (anno_inizio_sorveglianza IS NULL OR anno_inizio_sorveglianza BETWEEN 1990 AND 2100),
  anni_sorveglianza integer NOT NULL CHECK (anni_sorveglianza IN (5,10)),
  anno_fine_sorveglianza integer CHECK (anno_fine_sorveglianza IS NULL OR anno_fine_sorveglianza BETWEEN 1990 AND 2110),
  stato text NOT NULL DEFAULT 'sorvegliato'
    CHECK (stato IN ('sorvegliato','ceduto','destinazione_mutata','dismesso','chiuso')),
  data_uscita date,
  motivo_uscita text CHECK (motivo_uscita IS NULL OR length(btrim(motivo_uscita)) BETWEEN 1 AND 500),
  note text CHECK (note IS NULL OR length(note) <= 2000),
  creato_da uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (anni_sorveglianza = CASE WHEN natura IN ('fabbricato','area_fabbricabile') THEN 10 ELSE 5 END),
  CHECK (anno_fine_sorveglianza IS NULL OR anno_inizio_sorveglianza IS NULL
         OR anno_fine_sorveglianza = anno_inizio_sorveglianza + anni_sorveglianza - 1),
  CHECK (imposta_detratta <= imposta_acquisto),
  CHECK ((stato = 'sorvegliato') = (data_uscita IS NULL)),
  UNIQUE (company_id, id)
);

-- Un bene già nel registro non vi rientra una seconda volta dalla stessa fattura con la
-- stessa descrizione. Una fattura può portare più beni, quindi la descrizione fa parte della
-- chiave.
CREATE UNIQUE INDEX IF NOT EXISTS iva_beni_sorvegliati_no_doppioni
  ON public.iva_beni_sorvegliati(company_id, fattura_ricevuta_id, btrim(lower(descrizione)))
  WHERE fattura_ricevuta_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS iva_beni_sorvegliati_azienda_periodo
  ON public.iva_beni_sorvegliati(company_id, anno_inizio_sorveglianza, anno_fine_sorveglianza);

ALTER TABLE public.iva_beni_sorvegliati ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS iva_beni_sorvegliati_leggi ON public.iva_beni_sorvegliati;
CREATE POLICY iva_beni_sorvegliati_leggi ON public.iva_beni_sorvegliati
  FOR SELECT TO authenticated USING ((SELECT public.contabilita_puo_leggere(company_id)));
REVOKE ALL ON public.iva_beni_sorvegliati FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.iva_beni_sorvegliati TO authenticated;

-- Decorrenza della sorveglianza. Pura: la stessa regola per le scritture dell'interfaccia e
-- per quelle del service role. NULL = la decorrenza non è ancora determinata (un bene non
-- entrato in funzione, un'area i cui fabbricati non sono ultimati): il bene sta nel registro
-- ma non produce rettifiche.
CREATE OR REPLACE FUNCTION public.iva_sorveglianza_inizio(
  p_natura text, p_acquisto date, p_entrata_funzione date, p_ultimazione date
) RETURNS integer LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $function$
  SELECT CASE p_natura
    -- Art. 59 c. 2: «nell'anno della loro entrata in funzione ovvero nei quattro anni successivi».
    WHEN 'ammortizzabile' THEN extract(year FROM p_entrata_funzione)::int
    WHEN 'immateriale'    THEN extract(year FROM p_entrata_funzione)::int
    -- Art. 59 c. 7: «dieci anni, decorrenti da quello di acquisto o di ultimazione».
    WHEN 'fabbricato'     THEN extract(year FROM coalesce(p_ultimazione, p_acquisto))::int
    -- Art. 59 c. 7: per le aree, «dalla data di ultimazione dei fabbricati insistenti».
    WHEN 'area_fabbricabile' THEN extract(year FROM p_ultimazione)::int
  END
$function$;
REVOKE ALL ON FUNCTION public.iva_sorveglianza_inizio(text,date,date,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.iva_sorveglianza_inizio(text,date,date,date) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.iva_beni_sorvegliati_periodo()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  NEW.anni_sorveglianza := CASE WHEN NEW.natura IN ('fabbricato','area_fabbricabile') THEN 10 ELSE 5 END;
  NEW.anno_inizio_sorveglianza := public.iva_sorveglianza_inizio(
    NEW.natura, NEW.data_acquisto, NEW.data_entrata_funzione, NEW.data_ultimazione);
  NEW.anno_fine_sorveglianza := CASE WHEN NEW.anno_inizio_sorveglianza IS NULL THEN NULL
    ELSE NEW.anno_inizio_sorveglianza + NEW.anni_sorveglianza - 1 END;
  NEW.updated_at := now();
  RETURN NEW;
END $function$;
-- Una funzione di trigger non ha bisogno di alcun EXECUTE: il privilegio non viene
-- controllato allo scatto. Quindi non si concede a nessuno.
REVOKE ALL ON FUNCTION public.iva_beni_sorvegliati_periodo() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS iva_beni_sorvegliati_periodo_tg ON public.iva_beni_sorvegliati;
CREATE TRIGGER iva_beni_sorvegliati_periodo_tg BEFORE INSERT OR UPDATE ON public.iva_beni_sorvegliati
  FOR EACH ROW EXECUTE FUNCTION public.iva_beni_sorvegliati_periodo();

-- Un bene entra nel registro solo da qui, e solo per scelta di chi ha il permesso di
-- scrivere in contabilità. Nessun trigger sulle fatture ricevute: niente ingressi automatici.
CREATE OR REPLACE FUNCTION public.iva_bene_sorvegliato_salva(
  p_company uuid,
  p_descrizione text,
  p_natura text,
  p_data_acquisto date,
  p_costo_unitario numeric,
  p_imposta_acquisto numeric,
  p_imposta_detratta numeric,
  p_percentuale_origine numeric,
  p_id uuid DEFAULT NULL,
  p_fattura_ricevuta_id uuid DEFAULT NULL,
  p_documento_riferimento text DEFAULT NULL,
  p_data_entrata_funzione date DEFAULT NULL,
  p_data_ultimazione date DEFAULT NULL,
  p_coefficiente numeric DEFAULT NULL,
  p_pro_rata_applicabile boolean DEFAULT true,
  p_opzione_sotto_soglia boolean DEFAULT false,
  p_note text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_id uuid;
BEGIN
  IF public.utente_bloccato() OR NOT public.contabilita_puo_scrivere(p_company) THEN
    RAISE EXCEPTION 'Non hai il permesso di gestire i beni sotto sorveglianza IVA' USING ERRCODE='42501';
  END IF;
  IF nullif(btrim(p_descrizione),'') IS NULL THEN
    RAISE EXCEPTION 'Indica che bene è' USING ERRCODE='22023';
  END IF;
  IF p_natura NOT IN ('ammortizzabile','immateriale','fabbricato','area_fabbricabile') THEN
    RAISE EXCEPTION 'Natura del bene non riconosciuta' USING ERRCODE='22023';
  END IF;
  IF p_imposta_detratta > p_imposta_acquisto THEN
    RAISE EXCEPTION 'L''imposta detratta non può superare l''imposta sull''acquisto' USING ERRCODE='22023';
  END IF;
  IF p_fattura_ricevuta_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.fatture_ricevute f
                     WHERE f.id = p_fattura_ricevuta_id AND f.company_id = p_company) THEN
    RAISE EXCEPTION 'La fattura d''acquisto non è di questa azienda' USING ERRCODE='22023';
  END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.iva_beni_sorvegliati(
      company_id, fattura_ricevuta_id, documento_riferimento, descrizione, natura,
      data_acquisto, data_entrata_funzione, data_ultimazione, costo_unitario,
      imposta_acquisto, imposta_detratta, percentuale_detrazione_origine,
      coefficiente_ammortamento, pro_rata_applicabile, opzione_sotto_soglia, note,
      anni_sorveglianza, creato_da)
    VALUES (
      p_company, p_fattura_ricevuta_id, nullif(btrim(p_documento_riferimento),''),
      btrim(p_descrizione), p_natura, p_data_acquisto, p_data_entrata_funzione,
      p_data_ultimazione, p_costo_unitario, p_imposta_acquisto, p_imposta_detratta,
      p_percentuale_origine, p_coefficiente, p_pro_rata_applicabile, p_opzione_sotto_soglia,
      nullif(btrim(p_note),''), 5, auth.uid())
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.iva_beni_sorvegliati SET
      fattura_ricevuta_id = p_fattura_ricevuta_id,
      documento_riferimento = nullif(btrim(p_documento_riferimento),''),
      descrizione = btrim(p_descrizione), natura = p_natura,
      data_acquisto = p_data_acquisto, data_entrata_funzione = p_data_entrata_funzione,
      data_ultimazione = p_data_ultimazione, costo_unitario = p_costo_unitario,
      imposta_acquisto = p_imposta_acquisto, imposta_detratta = p_imposta_detratta,
      percentuale_detrazione_origine = p_percentuale_origine,
      coefficiente_ammortamento = p_coefficiente,
      pro_rata_applicabile = p_pro_rata_applicabile,
      opzione_sotto_soglia = p_opzione_sotto_soglia, note = nullif(btrim(p_note),'')
    WHERE id = p_id AND company_id = p_company
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'Bene non trovato' USING ERRCODE='22023'; END IF;
  END IF;
  RETURN v_id;
END $function$;

-- Uscita dalla sorveglianza: cessione (art. 59 c. 5), mutamento di destinazione, dismissione.
-- Il calcolo della rettifica in unica soluzione resta al prospetto: qui si registra il fatto.
CREATE OR REPLACE FUNCTION public.iva_bene_sorvegliato_esci(
  p_id uuid, p_stato text, p_data_uscita date, p_motivo text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE b public.iva_beni_sorvegliati;
BEGIN
  SELECT * INTO b FROM public.iva_beni_sorvegliati WHERE id = p_id;
  IF NOT FOUND OR public.utente_bloccato() OR NOT public.contabilita_puo_scrivere(b.company_id) THEN
    RAISE EXCEPTION 'Non hai il permesso di modificare questo bene' USING ERRCODE='42501';
  END IF;
  IF p_stato NOT IN ('ceduto','destinazione_mutata','dismesso','chiuso') THEN
    RAISE EXCEPTION 'Motivo di uscita non riconosciuto' USING ERRCODE='22023';
  END IF;
  IF p_data_uscita IS NULL OR nullif(btrim(p_motivo),'') IS NULL THEN
    RAISE EXCEPTION 'Indica la data e il motivo dell''uscita dalla sorveglianza' USING ERRCODE='22023';
  END IF;
  UPDATE public.iva_beni_sorvegliati
     SET stato = p_stato, data_uscita = p_data_uscita, motivo_uscita = btrim(p_motivo)
   WHERE id = p_id;
  RETURN p_id;
END $function$;

CREATE OR REPLACE FUNCTION public.iva_bene_sorvegliato_riapri(p_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE b public.iva_beni_sorvegliati;
BEGIN
  SELECT * INTO b FROM public.iva_beni_sorvegliati WHERE id = p_id;
  IF NOT FOUND OR public.utente_bloccato() OR NOT public.contabilita_puo_scrivere(b.company_id) THEN
    RAISE EXCEPTION 'Non hai il permesso di modificare questo bene' USING ERRCODE='42501';
  END IF;
  UPDATE public.iva_beni_sorvegliati
     SET stato = 'sorvegliato', data_uscita = NULL, motivo_uscita = NULL WHERE id = p_id;
  RETURN p_id;
END $function$;

-- Il prospetto dell'anno. ATTENZIONE: la stessa formula sta anche in
-- src/lib/contabilita/rettificaDetrazione.ts, che è la versione provata dai test. Se cambia
-- una delle due deve cambiare l'altra. Questa esiste perché la rettifica si fa in sede di
-- dichiarazione annuale, e chi costruirà la dichiarazione ha bisogno del totale dal database.
--
-- Convenzione del segno: `variazione_detrazione` è la variazione della DETRAZIONE. Negativa
-- = detrazione da restituire (imposta annuale in aumento, a sfavore del contribuente).
CREATE OR REPLACE FUNCTION public.iva_rettifica_detrazione_anno(p_company uuid, p_anno integer)
RETURNS TABLE (
  bene_id uuid, descrizione text, natura text, anno_inizio integer, anno_fine integer,
  anni_sorveglianza integer, anni_residui integer, imposta_acquisto numeric,
  percentuale_origine numeric, percentuale_anno numeric, scostamento_punti numeric,
  variazione_detrazione numeric, dovuta boolean, tipo text, motivo text
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_percentuale numeric;
BEGIN
  IF NOT public.contabilita_puo_leggere(p_company) AND coalesce(auth.role(),'') <> 'service_role' THEN
    RAISE EXCEPTION 'Non hai il permesso di leggere la contabilità di questa azienda' USING ERRCODE='42501';
  END IF;
  SELECT i.pro_rata_percentuale INTO v_percentuale
    FROM public.fiscalita_impostazioni_iva i
   WHERE i.company_id = p_company AND i.anno = p_anno;
  RETURN QUERY
  SELECT b.id, b.descrizione, b.natura, b.anno_inizio_sorveglianza, b.anno_fine_sorveglianza,
         b.anni_sorveglianza,
         b.anno_fine_sorveglianza - p_anno + 1,
         b.imposta_acquisto, b.percentuale_detrazione_origine, v_percentuale,
         b.percentuale_detrazione_origine - v_percentuale,
         CASE
           WHEN v_percentuale IS NULL OR NOT b.pro_rata_applicabile THEN NULL
           -- Art. 59 c. 3: acquisto ed entrata in funzione in anni diversi → la prima
           -- rettifica è «per tutta l'imposta relativa al bene», non per un quinto, «anche se
           -- lo scostamento non è superiore a dieci punti».
           WHEN b.natura IN ('ammortizzabile','immateriale')
                AND b.data_entrata_funzione IS NOT NULL
                AND extract(year FROM b.data_entrata_funzione)::int = p_anno
                AND extract(year FROM b.data_acquisto)::int <> p_anno
             THEN round(-(b.imposta_acquisto * (b.percentuale_detrazione_origine - v_percentuale) / 100), 2)
           WHEN abs(b.percentuale_detrazione_origine - v_percentuale) > 10 OR b.opzione_sotto_soglia
             THEN round(-(b.imposta_acquisto * (b.percentuale_detrazione_origine - v_percentuale) / 100
                          / b.anni_sorveglianza), 2)
           ELSE 0
         END,
         CASE
           WHEN v_percentuale IS NULL OR NOT b.pro_rata_applicabile THEN false
           WHEN b.natura IN ('ammortizzabile','immateriale')
                AND b.data_entrata_funzione IS NOT NULL
                AND extract(year FROM b.data_entrata_funzione)::int = p_anno
                AND extract(year FROM b.data_acquisto)::int <> p_anno THEN true
           ELSE abs(b.percentuale_detrazione_origine - v_percentuale) > 10 OR b.opzione_sotto_soglia
         END,
         CASE
           WHEN b.natura IN ('ammortizzabile','immateriale')
                AND b.data_entrata_funzione IS NOT NULL
                AND extract(year FROM b.data_entrata_funzione)::int = p_anno
                AND extract(year FROM b.data_acquisto)::int <> p_anno THEN 'prima_rettifica_entrata_funzione'
           ELSE 'variazione_pro_rata'
         END,
         CASE
           WHEN v_percentuale IS NULL
             THEN 'Percentuale di detrazione dell''anno non impostata: la rettifica non si calcola'
           WHEN NOT b.pro_rata_applicabile
             THEN 'Bene con afferenza specifica: non si rettifica per variazione del pro-rata'
           WHEN b.natura IN ('ammortizzabile','immateriale')
                AND b.data_entrata_funzione IS NOT NULL
                AND extract(year FROM b.data_entrata_funzione)::int = p_anno
                AND extract(year FROM b.data_acquisto)::int <> p_anno
             THEN 'Primo anno di entrata in funzione: rettifica su tutta l''imposta, soglia dei dieci punti esclusa'
           WHEN abs(b.percentuale_detrazione_origine - v_percentuale) > 10
             THEN 'Variazione superiore a dieci punti'
           WHEN b.opzione_sotto_soglia
             THEN 'Variazione entro i dieci punti, rettificata per opzione quinquennale'
           ELSE 'Variazione entro i dieci punti: nessuna rettifica dovuta'
         END
    FROM public.iva_beni_sorvegliati b
   WHERE b.company_id = p_company
     AND b.anno_inizio_sorveglianza IS NOT NULL
     AND p_anno BETWEEN b.anno_inizio_sorveglianza AND b.anno_fine_sorveglianza
     AND (b.stato = 'sorvegliato' OR extract(year FROM b.data_uscita)::int >= p_anno)
   ORDER BY b.data_acquisto, b.descrizione;
END $function$;

-- Il totale dell'anno: il numero che va in dichiarazione annuale. Negativo = detrazione da
-- restituire. L'aggancio alla dichiarazione non è cablato da nessuna parte: vedi la relazione.
CREATE OR REPLACE FUNCTION public.iva_rettifica_detrazione_totale(p_company uuid, p_anno integer)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT coalesce(sum(r.variazione_detrazione), 0)
    FROM public.iva_rettifica_detrazione_anno(p_company, p_anno) r
   WHERE r.dovuta
$function$;

REVOKE ALL ON FUNCTION
  public.iva_bene_sorvegliato_salva(uuid,text,text,date,numeric,numeric,numeric,numeric,uuid,uuid,text,date,date,numeric,boolean,boolean,text),
  public.iva_bene_sorvegliato_esci(uuid,text,date,text),
  public.iva_bene_sorvegliato_riapri(uuid),
  public.iva_rettifica_detrazione_anno(uuid,integer),
  public.iva_rettifica_detrazione_totale(uuid,integer)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.iva_bene_sorvegliato_salva(uuid,text,text,date,numeric,numeric,numeric,numeric,uuid,uuid,text,date,date,numeric,boolean,boolean,text),
  public.iva_bene_sorvegliato_esci(uuid,text,date,text),
  public.iva_bene_sorvegliato_riapri(uuid),
  public.iva_rettifica_detrazione_anno(uuid,integer),
  public.iva_rettifica_detrazione_totale(uuid,integer)
  TO authenticated, service_role;

COMMENT ON TABLE public.iva_beni_sorvegliati IS
  'Beni sotto sorveglianza per la rettifica della detrazione (art. 19-bis2 DPR 633/72, art. 59 Testo unico IVA). Alimentata solo per scelta esplicita dell''utente.';
