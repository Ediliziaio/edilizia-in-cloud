-- Studio del commercialista: revisione del mese per controlli.
--
-- PROPOSTA, NON APPLICATA. Resta in docs/sql-proposte/: un file in supabase/migrations/ va in produzione
-- al primo push. Dipende da 20291216180000_area_studio_commercialista.sql (studio_chiusure e funzioni
-- private.studio_*) e da 20291217110000_studio_movimenti_da_riconciliare.sql (la regola della banca).
--
-- Per azienda e periodo, cinque controlli: documenti_ricevuti, prima_nota, banca, registri_iva, f24 (le
-- stesse chiavi delle spunte di studio_chiusure.controlli, che restano allineate: una spunta di prima vale
-- come «verificato» senza traccia). Ogni controllo ha uno stato, chi lo segue, una nota (obbligatoria per
-- «non applicabile») e, quando è verificato, chi, quando e su quali numeri (fonti).
--
-- È organizzazione dello studio, non chiusura contabile: l'azienda non vede queste righe e niente si
-- blocca nel suo gestionale.
--
-- Chi verifica: titolare o amministratore dello studio, oppure il collaboratore che segue il cliente
-- (studio_clienti.responsabile). Gli altri portano il controllo a «da verificare» e lo assegnano a lui.
-- Le fonti le fotografa il server, mai il browser: la pagina le confronta con i numeri di adesso e, se un
-- problema cresce o una fattura entra o esce, mostra il controllo riaperto con la causa.
-- Il perimetro dell'incarico: per ogni cliente lo studio può dire una volta sola che un controllo non
-- fa parte dell'incarico (niente banca, niente dipendenti), col motivo. Vale per tutti i periodi come
-- «non applicabile», finché qualcuno non lo rimette; una riga del periodo, se c'è, vince. Lo decidono
-- titolare e amministratori: è un accordo con il cliente, non una scelta di lavoro.
--
-- Le scadenze arretrate (F24) la pagina le mostra ma non le fotografa: vengono dallo scadenzario, che unisce
-- calendario fiscale e adempimenti dell'azienda nel browser.

CREATE TABLE IF NOT EXISTS public.studio_revisione_controlli (
  firm_id uuid NOT NULL REFERENCES public.accountant_firms(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  dal date NOT NULL,
  al date NOT NULL,
  controllo text NOT NULL CHECK (controllo IN ('documenti_ricevuti', 'prima_nota', 'banca', 'registri_iva', 'f24')),
  stato text NOT NULL DEFAULT 'da_iniziare'
    CHECK (stato IN ('da_iniziare', 'in_lavorazione', 'attesa_impresa', 'da_verificare', 'verificato', 'non_applicabile')),
  assegnato_a uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  motivo text CHECK (length(motivo) <= 1000),
  verificato_da uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  verificato_il timestamptz,
  fonti jsonb,
  sollecitato_da uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  sollecitato_il timestamptz,
  revisione integer NOT NULL DEFAULT 1,
  aggiornato_da uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  aggiornato_il timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (firm_id, company_id, dal, al, controllo),
  CHECK (stato <> 'non_applicabile' OR length(btrim(coalesce(motivo, ''))) >= 5)
);
CREATE INDEX IF NOT EXISTS studio_revisione_controlli_company ON public.studio_revisione_controlli(company_id);
ALTER TABLE public.studio_revisione_controlli ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.studio_revisione_controlli FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.studio_cliente_controlli_esclusi (
  firm_id uuid NOT NULL REFERENCES public.accountant_firms(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  controllo text NOT NULL CHECK (controllo IN ('documenti_ricevuti', 'prima_nota', 'banca', 'registri_iva', 'f24')),
  motivo text NOT NULL CHECK (length(btrim(motivo)) BETWEEN 5 AND 1000),
  deciso_da uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  deciso_il timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (firm_id, company_id, controllo)
);
CREATE INDEX IF NOT EXISTS studio_cliente_controlli_esclusi_company ON public.studio_cliente_controlli_esclusi(company_id);
ALTER TABLE public.studio_cliente_controlli_esclusi ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.studio_cliente_controlli_esclusi FROM PUBLIC, anon, authenticated;

-- I controlli fuori incarico, per tutti i clienti con delega attiva: li legge chiunque sia nello studio.
CREATE OR REPLACE FUNCTION public.studio_perimetro_clienti(p_studio uuid)
RETURNS TABLE (company_id uuid, controllo text, motivo text, deciso_da text, deciso_il timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.studio_ruolo(p_studio);
  RETURN QUERY
  SELECT e.company_id, e.controllo, e.motivo, private.studio_nome(e.deciso_da), e.deciso_il
    FROM public.studio_cliente_controlli_esclusi e
   WHERE e.firm_id = p_studio AND e.company_id = ANY (private.studio_aziende(p_studio));
END;
$function$;

-- Togliere un controllo dall'incarico (p_escluso = true, col motivo) o rimetterlo (false: la riga sparisce).
CREATE OR REPLACE FUNCTION public.studio_perimetro_cliente(p_studio uuid, p_azienda uuid, p_controllo text, p_escluso boolean, p_motivo text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
BEGIN
  IF private.studio_ruolo(p_studio) NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'Cosa comprende l''incarico lo decidono il titolare e gli amministratori dello studio.' USING ERRCODE = '42501';
  END IF;
  PERFORM private.studio_verifica_azienda(p_studio, p_azienda);
  IF p_controllo IS NULL OR p_controllo NOT IN ('documenti_ricevuti', 'prima_nota', 'banca', 'registri_iva', 'f24') OR p_escluso IS NULL THEN
    RAISE EXCEPTION 'Dati del perimetro non validi' USING ERRCODE = '22023';
  END IF;
  IF NOT p_escluso THEN
    DELETE FROM public.studio_cliente_controlli_esclusi e
     WHERE e.firm_id = p_studio AND e.company_id = p_azienda AND e.controllo = p_controllo;
    RETURN;
  END IF;
  IF length(coalesce(v_motivo, '')) NOT BETWEEN 5 AND 1000 THEN
    RAISE EXCEPTION 'Scrivi perché il controllo non fa parte dell''incarico.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.studio_cliente_controlli_esclusi AS e (firm_id, company_id, controllo, motivo, deciso_da)
  VALUES (p_studio, p_azienda, p_controllo, v_motivo, auth.uid())
  ON CONFLICT (firm_id, company_id, controllo) DO UPDATE
    SET motivo = excluded.motivo, deciso_da = excluded.deciso_da, deciso_il = now();
END;
$function$;

-- I numeri di un controllo, adesso: gli stessi nomi di numeriControllo() in src/lib/commercialista/revisioneMese.ts.
CREATE OR REPLACE FUNCTION private.studio_numeri_controllo(p_azienda uuid, p_dal date, p_al date, p_controllo text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_k record; v jsonb;
BEGIN
  IF p_controllo IN ('documenti_ricevuti', 'prima_nota') THEN
    SELECT * INTO v_k FROM private.studio_controlli_periodo(ARRAY[p_azienda], p_dal, p_al);
    RETURN CASE p_controllo
      WHEN 'documenti_ricevuti' THEN jsonb_build_object('emesse', coalesce(v_k.emesse, 0), 'ricevute', coalesce(v_k.ricevute, 0),
        'scartate', coalesce(v_k.scartate, 0), 'bozze', coalesce(v_k.bozze, 0), 'senza_importi', coalesce(v_k.senza_importi, 0),
        'possibili_doppioni', coalesce(v_k.possibili_doppioni, 0))
      ELSE jsonb_build_object('da_contabilizzare', coalesce(v_k.da_contabilizzare, 0)) END;
  ELSIF p_controllo = 'banca' THEN
    -- Stessa regola di studio_movimenti_da_riconciliare, fino a fine periodo.
    SELECT jsonb_build_object('movimenti', count(*)) INTO v FROM public.bank_transactions t
     WHERE t.company_id = p_azienda AND t.status = 'booked'
       AND t.reconciliation_status IN ('pending', 'parziale', 'suggestion')
       AND t.chiuso_senza_documento IS NULL AND coalesce(t.booking_date, t.value_date) <= p_al;
    RETURN v;
  ELSIF p_controllo = 'registri_iva' THEN
    SELECT jsonb_build_object('lipe_confermate', count(*), 'lipe_inviate', count(*) FILTER (WHERE r.status IN ('submitted', 'accepted_ade')))
      INTO v FROM public.fiscal_reports r
     WHERE r.company_id = p_azienda AND r.report_type = 'lipe' AND r.status NOT IN ('draft', 'rejected_ade')
       AND r.period_start >= p_dal AND r.period_end <= p_al;
    RETURN v;
  END IF;
  RETURN '{}'::jsonb;
END;
$function$;

CREATE OR REPLACE FUNCTION public.studio_revisione_controlli(p_studio uuid, p_dal date, p_al date)
RETURNS TABLE (
  company_id uuid, controllo text, stato text, assegnato_a uuid, motivo text,
  verificato_da text, verificato_il timestamptz, fonti jsonb, sollecitato_il timestamptz,
  revisione integer, aggiornato_da text, aggiornato_il timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.studio_ruolo(p_studio);
  PERFORM private.studio_verifica_periodo(p_dal, p_al);
  RETURN QUERY
  SELECT r.company_id, r.controllo, r.stato, r.assegnato_a, r.motivo,
         private.studio_nome(r.verificato_da), r.verificato_il, r.fonti, r.sollecitato_il,
         r.revisione, private.studio_nome(r.aggiornato_da), r.aggiornato_il
    FROM public.studio_revisione_controlli r
   WHERE r.firm_id = p_studio AND r.dal = p_dal AND r.al = p_al
     AND r.company_id = ANY (private.studio_aziende(p_studio));
END;
$function$;

-- Chi segue il cliente: il responsabile. 20291217140000 la ridefinisce aggiungendo chi lo sostituisce.
CREATE OR REPLACE FUNCTION private.studio_segue_cliente(p_studio uuid, p_azienda uuid, p_utente uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT p_utente IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.studio_clienti c WHERE c.firm_id = p_studio AND c.company_id = p_azienda AND c.responsabile = p_utente);
$function$;
REVOKE ALL ON FUNCTION private.studio_segue_cliente(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.studio_salva_controllo(
  p_studio uuid, p_azienda uuid, p_dal date, p_al date, p_controllo text,
  p_stato text, p_assegnato uuid, p_motivo text, p_revisione integer
)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_ruolo text := private.studio_puo_scrivere(p_studio);
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_ora public.studio_revisione_controlli;
  v_numeri jsonb;
  v_aperti bigint;
  v_revisione integer;
BEGIN
  PERFORM private.studio_verifica_azienda(p_studio, p_azienda);
  PERFORM private.studio_verifica_periodo(p_dal, p_al);
  PERFORM private.studio_verifica_collega(p_studio, p_assegnato);
  IF p_controllo IS NULL OR p_controllo NOT IN ('documenti_ricevuti', 'prima_nota', 'banca', 'registri_iva', 'f24')
     OR p_stato IS NULL OR p_stato NOT IN ('da_iniziare', 'in_lavorazione', 'attesa_impresa', 'da_verificare', 'verificato', 'non_applicabile')
     OR p_revisione IS NULL OR length(coalesce(v_motivo, '')) > 1000 THEN
    RAISE EXCEPTION 'Dati del controllo non validi' USING ERRCODE = '22023';
  END IF;
  IF p_stato = 'non_applicabile' AND length(coalesce(v_motivo, '')) < 5 THEN
    RAISE EXCEPTION 'Scrivi perché il controllo non si applica.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('studio-chiusura:' || p_studio || p_azienda || p_dal || p_al, 0));
  IF EXISTS (SELECT 1 FROM public.studio_chiusure c
              WHERE c.firm_id = p_studio AND c.company_id = p_azienda AND c.dal = p_dal AND c.al = p_al AND c.stato = 'chiusa') THEN
    RAISE EXCEPTION 'La revisione di questo periodo è chiusa: riaprila prima di cambiare un controllo.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_ora FROM public.studio_revisione_controlli r
   WHERE r.firm_id = p_studio AND r.company_id = p_azienda AND r.dal = p_dal AND r.al = p_al AND r.controllo = p_controllo;
  IF coalesce(v_ora.revisione, 0) <> p_revisione THEN
    RAISE EXCEPTION 'Un collega ha appena aggiornato questo controllo: ricarica e riprova.' USING ERRCODE = '40001';
  END IF;

  IF p_stato = 'verificato' THEN
    IF v_ruolo NOT IN ('owner', 'admin') AND NOT private.studio_segue_cliente(p_studio, p_azienda, auth.uid()) THEN
      RAISE EXCEPTION 'Questo controllo lo verifica chi segue il cliente o un amministratore dello studio: assegnalo a loro come «da verificare».'
        USING ERRCODE = '42501';
    END IF;
    IF p_al >= (now() AT TIME ZONE 'Europe/Rome')::date THEN
      RAISE EXCEPTION 'Il periodo non è ancora finito: si verifica dopo il %.', to_char(p_al, 'DD/MM/YYYY') USING ERRCODE = '22023';
    END IF;
    v_numeri := private.studio_numeri_controllo(p_azienda, p_dal, p_al, p_controllo);
    SELECT coalesce(sum(value::bigint), 0) INTO v_aperti FROM jsonb_each_text(v_numeri)
     WHERE key IN ('scartate', 'bozze', 'senza_importi', 'possibili_doppioni', 'da_contabilizzare', 'movimenti');
    IF v_aperti > 0 AND length(coalesce(v_motivo, '')) < 5 THEN
      RAISE EXCEPTION 'Restano % cose aperte: scrivi nella nota perché lo verifichi lo stesso.', v_aperti USING ERRCODE = '22023';
    END IF;
  END IF;

  INSERT INTO public.studio_revisione_controlli AS r
    (firm_id, company_id, dal, al, controllo, stato, assegnato_a, motivo, verificato_da, verificato_il, fonti, aggiornato_da)
  VALUES (p_studio, p_azienda, p_dal, p_al, p_controllo, p_stato, p_assegnato, v_motivo,
          CASE WHEN p_stato = 'verificato' THEN auth.uid() END, CASE WHEN p_stato = 'verificato' THEN now() END,
          v_numeri, auth.uid())
  ON CONFLICT (firm_id, company_id, dal, al, controllo) DO UPDATE SET
    stato = excluded.stato, assegnato_a = excluded.assegnato_a, motivo = excluded.motivo,
    verificato_da = excluded.verificato_da, verificato_il = excluded.verificato_il, fonti = excluded.fonti,
    -- Il sollecito vale finché il controllo aspetta l'impresa.
    sollecitato_da = CASE WHEN excluded.stato = 'attesa_impresa' THEN r.sollecitato_da END,
    sollecitato_il = CASE WHEN excluded.stato = 'attesa_impresa' THEN r.sollecitato_il END,
    revisione = r.revisione + 1, aggiornato_da = excluded.aggiornato_da, aggiornato_il = now()
  RETURNING r.revisione INTO v_revisione;

  -- Le spunte della chiusura restano quelle dei controlli conclusi (verificati o non applicabili).
  INSERT INTO public.studio_chiusure AS c (firm_id, company_id, dal, al, controlli, aggiornata_da)
  SELECT p_studio, p_azienda, p_dal, p_al, coalesce(array_agg(r.controllo ORDER BY r.controllo), '{}'), auth.uid()
    FROM public.studio_revisione_controlli r
   WHERE r.firm_id = p_studio AND r.company_id = p_azienda AND r.dal = p_dal AND r.al = p_al
     AND r.stato IN ('verificato', 'non_applicabile')
  ON CONFLICT (firm_id, company_id, dal, al) DO UPDATE SET
    -- Le spunte di prima senza riga di revisione restano.
    controlli = ARRAY(SELECT DISTINCT x FROM unnest(
      excluded.controlli || ARRAY(SELECT k FROM unnest(c.controlli) k WHERE NOT EXISTS (
        SELECT 1 FROM public.studio_revisione_controlli r2
         WHERE r2.firm_id = p_studio AND r2.company_id = p_azienda AND r2.dal = p_dal AND r2.al = p_al AND r2.controllo = k))) x ORDER BY x),
    revisione = c.revisione + 1, aggiornata_da = excluded.aggiornata_da, aggiornata_il = now();

  RETURN v_revisione;
END;
$function$;

-- Un sollecito all'impresa raggruppa tutti i controlli che la aspettano: li segna sollecitati insieme.
-- Il testo lo prepara la pagina e lo manda lo studio coi suoi canali; qui resta solo chi e quando.
CREATE OR REPLACE FUNCTION public.studio_revisione_sollecitata(p_studio uuid, p_azienda uuid, p_dal date, p_al date)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_n integer;
BEGIN
  PERFORM private.studio_puo_scrivere(p_studio);
  PERFORM private.studio_verifica_azienda(p_studio, p_azienda);
  PERFORM private.studio_verifica_periodo(p_dal, p_al);
  UPDATE public.studio_revisione_controlli r SET sollecitato_da = auth.uid(), sollecitato_il = now()
   WHERE r.firm_id = p_studio AND r.company_id = p_azienda AND r.dal = p_dal AND r.al = p_al AND r.stato = 'attesa_impresa';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$function$;

-- Chiudere la revisione con controlli non conclusi chiede il motivo, come con le cose aperte.
-- Stesso corpo di 20291216180000, più il controllo sui controlli della revisione.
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
  v_non_conclusi integer;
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
    RAISE EXCEPTION 'Un collega ha appena aggiornato questa chiusura: ricarica e riprova.' USING ERRCODE = '40001';
  END IF;

  SELECT * INTO v_k FROM private.studio_controlli_periodo(ARRAY[p_azienda], p_dal, p_al);
  IF p_stato = 'chiusa' AND coalesce(v_ora.stato, 'aperta') <> 'chiusa' THEN
    IF p_al >= (now() AT TIME ZONE 'Europe/Rome')::date THEN
      RAISE EXCEPTION 'Il periodo non è ancora finito.' USING ERRCODE = '22023';
    END IF;
    -- Conclusi: con una riga verificata o non applicabile, fuori incarico, oppure spuntati prima della revisione.
    SELECT count(*) INTO v_non_conclusi
      FROM unnest(ARRAY['documenti_ricevuti', 'prima_nota', 'banca', 'registri_iva', 'f24']) k
     WHERE NOT EXISTS (SELECT 1 FROM public.studio_revisione_controlli r
                        WHERE r.firm_id = p_studio AND r.company_id = p_azienda AND r.dal = p_dal AND r.al = p_al
                          AND r.controllo = k AND r.stato IN ('verificato', 'non_applicabile'))
       -- Fuori incarico e senza una riga del periodo che dica altro.
       AND NOT (EXISTS (SELECT 1 FROM public.studio_cliente_controlli_esclusi e
                         WHERE e.firm_id = p_studio AND e.company_id = p_azienda AND e.controllo = k)
                AND NOT EXISTS (SELECT 1 FROM public.studio_revisione_controlli r
                                 WHERE r.firm_id = p_studio AND r.company_id = p_azienda AND r.dal = p_dal AND r.al = p_al AND r.controllo = k))
       AND NOT (k = ANY (coalesce(v_ora.controlli, '{}')) AND NOT EXISTS (
                 SELECT 1 FROM public.studio_revisione_controlli r
                  WHERE r.firm_id = p_studio AND r.company_id = p_azienda AND r.dal = p_dal AND r.al = p_al AND r.controllo = k));
    IF (v_k.bozze + v_k.scartate + v_k.da_contabilizzare + v_k.senza_importi + v_k.possibili_doppioni > 0 OR v_non_conclusi > 0)
       AND length(coalesce(v_nota, '')) < 5 THEN
      RAISE EXCEPTION 'Ci sono ancora cose aperte o controlli non verificati: scrivi nella nota perché chiudi lo stesso.' USING ERRCODE = '22023';
    END IF;
  END IF;

  INSERT INTO public.studio_chiusure AS c (firm_id, company_id, dal, al, stato, controlli, nota, fotografia, chiusa_da, chiusa_il, aggiornata_da)
  VALUES (p_studio, p_azienda, p_dal, p_al, p_stato, ARRAY(SELECT DISTINCT x FROM unnest(p_controlli) x ORDER BY x), v_nota,
          CASE WHEN p_stato = 'chiusa' THEN to_jsonb(v_k) - 'company_id' END,
          CASE WHEN p_stato = 'chiusa' THEN auth.uid() END, CASE WHEN p_stato = 'chiusa' THEN now() END, auth.uid())
  ON CONFLICT (firm_id, company_id, dal, al) DO UPDATE SET
    controlli = excluded.controlli, nota = excluded.nota,
    fotografia = CASE WHEN c.stato = 'chiusa' AND excluded.stato = 'chiusa' THEN c.fotografia ELSE excluded.fotografia END,
    chiusa_da = CASE WHEN c.stato = 'chiusa' AND excluded.stato = 'chiusa' THEN c.chiusa_da ELSE excluded.chiusa_da END,
    chiusa_il = CASE WHEN c.stato = 'chiusa' AND excluded.stato = 'chiusa' THEN c.chiusa_il ELSE excluded.chiusa_il END,
    stato = excluded.stato, revisione = c.revisione + 1, aggiornata_da = excluded.aggiornata_da, aggiornata_il = now()
  RETURNING c.revisione INTO v_revisione;
  RETURN v_revisione;
END;
$function$;

REVOKE ALL ON FUNCTION
  private.studio_numeri_controllo(uuid, date, date, text),
  public.studio_revisione_controlli(uuid, date, date),
  public.studio_salva_controllo(uuid, uuid, date, date, text, text, uuid, text, integer),
  public.studio_revisione_sollecitata(uuid, uuid, date, date),
  public.studio_perimetro_clienti(uuid),
  public.studio_perimetro_cliente(uuid, uuid, text, boolean, text),
  public.studio_salva_chiusura(uuid, uuid, date, date, text[], text, text, integer)
FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.studio_numeri_controllo(uuid, date, date, text) FROM authenticated;
GRANT EXECUTE ON FUNCTION
  public.studio_revisione_controlli(uuid, date, date),
  public.studio_salva_controllo(uuid, uuid, date, date, text, text, uuid, text, integer),
  public.studio_revisione_sollecitata(uuid, uuid, date, date),
  public.studio_perimetro_clienti(uuid),
  public.studio_perimetro_cliente(uuid, uuid, text, boolean, text),
  public.studio_salva_chiusura(uuid, uuid, date, date, text[], text, text, integer)
TO authenticated;

-- Prova, in transazione annullata (CLAUDE.md, «La riga appena creata non esiste ancora»):
--
-- begin;
-- set local request.jwt.claims = '{"sub":"<collaboratore che NON segue il cliente>","role":"authenticated"}';
-- set local role authenticated;
-- select public.studio_salva_controllo('<studio>', '<azienda>', '2026-11-01', '2026-11-30', 'banca', 'in_lavorazione', null, null, 0); -- 1
-- select public.studio_salva_controllo('<studio>', '<azienda>', '2026-11-01', '2026-11-30', 'banca', 'verificato', null, null, 1);   -- 42501
-- select public.studio_salva_controllo('<studio>', '<azienda>', '2026-11-01', '2026-11-30', 'f24', 'non_applicabile', null, 'no', 0); -- 22023
-- select * from public.studio_revisione_controlli('<studio>', '2026-11-01', '2026-11-30');
-- select public.studio_perimetro_cliente('<studio>', '<azienda>', 'banca', true, 'Nessun conto'); -- 42501 per un collaboratore
-- (da titolare) la stessa chiamata passa; poi una chiusura con banca fuori incarico non la conta fra i non conclusi
-- select controlli from public.studio_chiusure where firm_id = '<studio>' and company_id = '<azienda>'; -- (non leggibile da authenticated: provare da owner)
-- rollback;
