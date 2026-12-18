-- Sicurezza delle regole dell'area studio (revisione indipendente del 18/12/2026). NON APPLICATO.
--
-- Da applicare DOPO, nell'ordine: 20291216180000, 20291216190000, 20291217120000, 20291217140000, 20291218100000,
-- 20291218110000 (ridefinisce funzioni che quelle creano). Fuori orario: tocca funzioni usate da 39 regole.
-- La versione 20291218120000 è già presa in produzione (mcp_preventivi_piu_liberi): questa è la 20291218140000.
--
-- 1. user_can_read_accountant_company accettava le deleghe 'invited' e 'suspended': una delega sospesa o solo
--    invitata leggeva ancora fatture, banca, prima nota, dipendenti e costi (39 regole la usano). Ora: delega attiva,
--    membro attivo, studio attivo. Al 18/12 in produzione c'è una sola delega ed è attiva: nessuno perde niente.
--    La posta degli inviti dello studio non passa da qui (studio_elenca_deleghe è SECURITY DEFINER).
-- 2. user_can_write_accountant_company e can_accountant_access_company (2 regole al 18/12): in più, lo studio attivo.
-- 3. accountant_firms: il REVOKE/GRANT per colonna della proposta 20291217100000 era solo in un commento (e citava
--    `address`, che non esiste, dimenticando `fiscal_code`). Una REVOKE per colonna romperebbe la pagina admin degli
--    studi, che cambia `status` dal browser come super admin con lo stesso ruolo `authenticated`: qui un trigger
--    rifiuta a chi non è super admin il cambio di status, contract_status, dpa_status, owner_user_id e id.
-- 4. private.studio_aziende_delegate (20291216190000) non guardava lo stato dello studio.
-- 5. studio_salva_controllo (20291217120000): «non applicabile» e la riapertura di un controllo concluso spettano a
--    chi segue il cliente o a un amministratore, come «verificato».
-- 6. Le esportazioni dello studio (registri IVA, XML) lasciano una riga in accountant_audit_log per azienda.
-- 7. Backup delle aziende: i dati di lavoro dello studio (sue attività, revisione, chiusure, report, prese in carico,
--    richieste) non sono dell'azienda e restano fuori dal suo backup. I messaggi con l'impresa invece entrano.
--
-- Già verificato e NON toccato: private.commercial_rls_rpc_1269385, «gemella» di studio_decidi_richiesta, esiste in
-- produzione ma non la chiama nessuno (studio_decidi_richiesta e commercial_guard_rpc_1269385 chiamano
-- commercial_raw_rpc_1269385, che la proposta 20291217100000 aggiorna). Le proposte in attesa di uno studio che perde
-- la delega le fa scadere il trigger di 20291218110000.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- 1-2. Lettura e scrittura dello studio ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.user_can_read_accountant_company(p_company_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_user_id uuid;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN RETURN false; END IF;
  RETURN EXISTS (
    SELECT 1
      FROM public.accountant_company_access aca
      JOIN public.accountant_firm_members fm ON fm.firm_id = aca.firm_id AND fm.user_id = v_user_id AND fm.status = 'active'
      JOIN public.accountant_firms f ON f.id = aca.firm_id AND f.status = 'active'
     WHERE aca.company_id = p_company_id
       AND aca.status = 'active'
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.user_can_write_accountant_company(p_company_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
      FROM public.accountant_company_access aca
      JOIN public.accountant_firm_members fm ON fm.firm_id = aca.firm_id AND fm.user_id = auth.uid() AND fm.status = 'active'
      JOIN public.accountant_firms f ON f.id = aca.firm_id AND f.status = 'active'
     WHERE aca.company_id = p_company_id
       AND aca.status = 'active'
       AND aca.access_mode = 'operational'
  );
$function$;

-- Corpo identico a produzione (letto il 18/12/2026), più lo studio attivo.
CREATE OR REPLACE FUNCTION public.can_accountant_access_company(p_company_id uuid, p_permission text DEFAULT NULL::text)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.accountant_company_access aca
    JOIN public.accountant_firm_members afm ON afm.firm_id = aca.firm_id
    JOIN public.accountant_firms f ON f.id = aca.firm_id AND f.status = 'active'
    WHERE aca.company_id = p_company_id
      AND aca.status = 'active'
      AND afm.user_id = auth.uid()
      AND afm.status = 'active'
      AND (
        p_permission IS NULL
        OR COALESCE((aca.permissions ->> p_permission)::boolean, false)
      )
  );
$function$;

-- 3. Lo stato dello studio non lo cambia lo studio ------------------------------------------------------------
-- Non SECURITY DEFINER apposta: current_user è chi scrive davvero (service_role, postgres o authenticated).
CREATE OR REPLACE FUNCTION private.accountant_firms_campi_protetti()
RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $function$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') OR public.is_super_admin() THEN RETURN NEW; END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.contract_status IS DISTINCT FROM OLD.contract_status OR NEW.dpa_status IS DISTINCT FROM OLD.dpa_status
     OR NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id THEN
    RAISE EXCEPTION 'Stato, contratto e titolare dello studio li cambia l''amministrazione della piattaforma.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.accountant_firms_campi_protetti() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS accountant_firms_campi_protetti ON public.accountant_firms;
CREATE TRIGGER accountant_firms_campi_protetti BEFORE UPDATE ON public.accountant_firms
  FOR EACH ROW EXECUTE FUNCTION private.accountant_firms_campi_protetti();

-- 4. Le aziende delegate: anche lo studio dev'essere attivo -------------------------------------------------
CREATE OR REPLACE FUNCTION private.studio_aziende_delegate(p_scrittura boolean)
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
  SELECT coalesce(array_agg(DISTINCT aca.company_id), '{}'::uuid[])
    FROM public.accountant_company_access aca
    JOIN public.accountant_firm_members fm ON fm.firm_id = aca.firm_id
    JOIN public.accountant_firms f ON f.id = aca.firm_id AND f.status = 'active'
   WHERE fm.user_id = auth.uid() AND fm.status = 'active' AND aca.status = 'active'
     AND (NOT coalesce(p_scrittura, true) OR aca.access_mode = 'operational')
     AND NOT public.utente_bloccato();
$f$;
-- Stessi permessi della 20291216190000: le regole la chiamano col ruolo di chi legge.
REVOKE ALL ON FUNCTION private.studio_aziende_delegate(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.studio_aziende_delegate(boolean) TO authenticated, service_role;

-- 5. Concludere e riaprire un controllo -------------------------------------------------------------------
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

  -- Concludere un controllo (verificato o non applicabile) e riaprirne uno concluso è di chi segue il cliente o di un
  -- amministratore: prima «non applicabile» e il ritorno a «da iniziare» di un controllo verificato da altri passavano.
  IF (p_stato IN ('verificato', 'non_applicabile') OR coalesce(v_ora.stato, '') IN ('verificato', 'non_applicabile'))
     AND v_ruolo NOT IN ('owner', 'admin') AND NOT private.studio_segue_cliente(p_studio, p_azienda, auth.uid()) THEN
    RAISE EXCEPTION 'Concludere o riaprire questo controllo spetta a chi segue il cliente o a un amministratore dello studio: assegnalo a loro come «da verificare».'
      USING ERRCODE = '42501';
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

-- 6. Le esportazioni lasciano traccia --------------------------------------------------------------------
-- Una riga per azienda esportata. La registra la pagina subito dopo aver preparato il file: i dati li legge già
-- attraverso le regole, e qui si scrive solo per le aziende che lo studio ha davvero in delega attiva.
CREATE OR REPLACE FUNCTION public.studio_registra_esportazione(p_studio uuid, p_aziende uuid[], p_dal date, p_al date, p_cosa text[])
RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_n integer;
BEGIN
  IF auth.uid() IS NULL OR public.utente_bloccato() OR NOT EXISTS (
       SELECT 1 FROM public.accountant_firm_members m JOIN public.accountant_firms f ON f.id = m.firm_id AND f.status = 'active'
        WHERE m.firm_id = p_studio AND m.user_id = auth.uid() AND m.status = 'active') THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  IF p_dal IS NULL OR p_al IS NULL OR p_dal > p_al OR coalesce(array_length(p_aziende, 1), 0) > 500
     OR coalesce(array_length(p_cosa, 1), 0) > 10 THEN
    RAISE EXCEPTION 'Dati dell''esportazione non validi' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.accountant_audit_log(firm_id, company_id, user_id, action, resource_type, metadata)
  SELECT p_studio, a.company_id, auth.uid(), 'studio.esportazione', 'esportazione',
         jsonb_build_object('dal', p_dal, 'al', p_al, 'cosa', to_jsonb(coalesce(p_cosa, '{}'::text[])))
    FROM public.accountant_company_access a
   WHERE a.firm_id = p_studio AND a.status = 'active' AND a.company_id = ANY (coalesce(p_aziende, '{}'::uuid[]));
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$function$;
REVOKE ALL ON FUNCTION public.studio_registra_esportazione(uuid, uuid[], date, date, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.studio_registra_esportazione(uuid, uuid[], date, date, text[]) TO authenticated;

-- 7. Il lavoro dello studio non entra nel backup dell'azienda -----------------------------------------------
-- Si aggiungono righe alla definizione viva invece di ricopiarla: se nel frattempo è cambiata, il resto resta com'è.
-- Ripetibile: se le righe ci sono già non fa niente; se la forma attesa non c'è più si ferma invece di indovinare.
DO $do$
DECLARE
  d text := pg_get_functiondef('public.admin_backup_esclusioni()'::regprocedure);
  righe constant text := $r$,
    -- Lavoro dello studio commercialista sull'azienda: è dello studio, non dell'azienda (note interne comprese).
    ('studio_clienti',                   'lavoro dello studio commercialista'),
    ('studio_attivita',                  'lavoro dello studio commercialista'),
    ('studio_chiusure',                  'lavoro dello studio commercialista'),
    ('studio_revisione_controlli',       'lavoro dello studio commercialista'),
    ('studio_cliente_controlli_esclusi', 'lavoro dello studio commercialista'),
    ('studio_report',                    'lavoro dello studio commercialista'),
    ('studio_prese_in_carico',           'lavoro dello studio commercialista'),
    ('studio_richieste_collegamento',    'lavoro dello studio commercialista')
  ) AS v(tabella, motivo)$r$;
BEGIN
  IF position('studio_revisione_controlli' in d) > 0 THEN RETURN; END IF;
  IF (length(d) - length(replace(d, ') AS v(tabella, motivo)', ''))) / length(') AS v(tabella, motivo)') <> 1 THEN
    RAISE EXCEPTION 'admin_backup_esclusioni ha cambiato forma: aggiungere a mano le righe dello studio';
  END IF;
  EXECUTE replace(d, ') AS v(tabella, motivo)', righe);
END;
$do$;

-- ─── Prova (a mano, tutto si annulla) ─────────────────────────────────────────────────────────────────────
-- begin;
-- set local request.jwt.claims = '{"sub":"<membro di uno studio>","role":"authenticated"}';
-- set local role authenticated;
-- select public.user_can_read_accountant_company('<azienda con delega sospesa>');   -- false
-- update public.accountant_firms set status = 'active' where id = '<studio>';       -- 42501
-- rollback;
-- select count(*) from public.admin_backup_tabelle_scoperte();                       -- 0, come prima
