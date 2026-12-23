-- 20300115091000_contabilita_studio_esterno.sql
--
-- Il commercialista esterno (studio con delega «operational») apre la contabilità dell'azienda ma non
-- la può far girare: «Aggiorna adesso», chiusura, registrazione di un documento, conti delle righe di una
-- fattura, liquidazione IVA e cespiti rispondono 42501, e la scheda IVA non si apre.
--
-- Tre cause, tre correzioni.
--
-- 1. LA STRADA RISTRETTA. Chi non è dell'azienda passa sempre dalla copia «invoker» della funzione
--    (private.commercial_rls_rpc_*), che chiama aiuti chiusi e legge tabelle nascoste. 20290823151000 aveva
--    già mandato al corpo ufficiale le funzioni che non toccano la parte vendite, cercando le parole
--    «calendar», «opportunit»… Queste erano rimaste fuori per un COMMENTO: «anche i numeri seguono il
--    calendario» nella generazione, «calendario» nel calcolo della Pasqua per i versamenti. Nessuna legge
--    un dato di vendita. I permessi li controlla il corpo ufficiale (contabilita_puo_scrivere,
--    liquidazioni_iva_anno, user_can_write_accountant_company), con l'utente vero.
--    Si toglie anche la pretesa «current_user = authenticated»: proteggeva la copia invoker; con il corpo
--    ufficiale impediva solo alle funzioni della contabilità di chiamarsi fra loro (la chiusura genera).
--    MAI dare alla copia invoker i permessi che le mancano: vedrebbe meno documenti e stornerebbe il resto.
-- 2. IL VETO DEI COMMERCIALI. commercial_ancestor_access è la condizione restrittiva di fatture, righe,
--    incassi, costi, prima nota, scadenze… e risponde no a chi non è membro dell'azienda. Lo studio non lo è
--    mai: le regole scritte apposta per lui (invoices_accountant_select e le altre) non valevano più.
--    Ora la funzione non mette il veto allo studio: che cosa vede lo decidono, come prima, le regole
--    permissive di ogni tabella. Il testo di quelle dello Scadenzario e dei costi NON cambia:
--    scadenze_saldi_policy_contract e ricevute_reader_policy_contract lo confrontano carattere per carattere e
--    fermerebbero lo Scadenzario. Restano chiuse allo studio tre cose che la contabilità non usa (vedi il punto 2 sotto):
--    scrivere sui documenti di cantiere, scrivere le righe di una fattura emessa, leggere sconti e venditori dei preventivi.
-- 3. CESPITI E IMPOSTAZIONI IVA non avevano nessuna regola per lo studio.
--
-- E tre porte che dicevano il contrario di quello che promettono:
-- 4. LE DELEGHE. «Sola lettura» trovava il giornale vuoto; una delega sospesa, o solo invitata, continuava a
--    leggere fatture e documenti fiscali. Ora legge ogni delega attiva e nessun'altra; scrive solo l'operativa.
-- 5. L'IVA DEL PERIODO (totali e fornitori) rispondeva a chiunque avesse accesso all'azienda, operai compresi:
--    ora a chi vede le fatture o la prima nota, e allo studio.
--    Le liquidazioni confermate, al contrario, erano chiuse a chi vede l'IVA: la pagina diceva «0 confermate».
-- 6. L'F24 DELLA LIQUIDAZIONE lo può creare chi può confermare la liquidazione, studio operativo compreso.
--
-- In più: la generazione aveva un tempo massimo suo (120 s), perso quando è nato l'involucro. Restano gli 8 s
-- di ogni richiesta, e su un'azienda con qualche migliaio di scritture non bastano. Il browser aspetta 25 s.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- 1. Le funzioni della contabilità usano il corpo ufficiale anche per chi è ristretto.
DO $strada$
DECLARE v_firma text; v_def text; v_nuova text; v_n text; v_argomenti text;
BEGIN
  FOREACH v_firma IN ARRAY ARRAY[
    'contabilita_genera_da_documenti(uuid,integer,uuid)', 'contabilita_riregistra_documento(uuid,uuid,text)',
    'contabilita_chiudi_esercizio(uuid,integer,boolean)', 'contabilita_fine_anno(uuid,integer,boolean)',
    'contabilita_rimanenze(uuid,integer,boolean,numeric,numeric)',
    'contabilita_cespite_da_fattura(uuid,text,text,text,text,numeric,uuid)',
    'contabilita_cespite_imposta(uuid,uuid,uuid,uuid,numeric,integer)',
    'liquidazione_iva_periodo(uuid,text,integer,integer,integer)', 'liquidazione_iva_righi(uuid,integer,integer,jsonb)',
    'liquidazione_iva_conferma(uuid,integer,integer,jsonb)', 'liquidazione_iva_riapri(uuid)', 'liquidazione_iva_crea_f24(uuid)',
    'previsionale_liquidazioni_iva(uuid,date)', 'iva_riepilogo_registri(uuid,integer,integer)',
    'iva_pro_rata_conguaglio(uuid,integer)', 'iva_assegna_protocollo(uuid,uuid,date,integer)'] LOOP
    IF to_regprocedure('public.' || v_firma) IS NULL THEN RAISE EXCEPTION 'Non c''è la funzione %', v_firma; END IF;
    v_def := pg_get_functiondef(('public.' || v_firma)::regprocedure);
    -- Il numero delle copie interne cambia da un database all'altro: si legge dalla funzione pubblica.
    v_n := substring(v_def from 'private\.commercial_r(?:ls|aw)_rpc_([0-9]+)\(');
    CONTINUE WHEN v_n IS NULL; -- senza involucro non c'è niente da cambiare
    v_argomenti := substring(v_firma from '\(.*$');
    IF to_regprocedure(format('private.commercial_raw_rpc_%s%s', v_n, v_argomenti)) IS NULL THEN
      RAISE EXCEPTION 'Manca il corpo ufficiale di %', v_firma;
    END IF;
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.commercial_raw_rpc_%s%s TO authenticated', v_n, v_argomenti);
    v_nuova := replace(replace(v_def, format('private.commercial_rls_rpc_%s(', v_n), format('private.commercial_raw_rpc_%s(', v_n)),
                       ' OR current_user<>''authenticated''', '');
    IF v_nuova <> v_def THEN EXECUTE v_nuova; END IF;
  END LOOP;
END $strada$;

ALTER FUNCTION public.contabilita_genera_da_documenti(uuid, integer, uuid) SET statement_timeout TO '24s';
ALTER FUNCTION public.contabilita_chiudi_esercizio(uuid, integer, boolean) SET statement_timeout TO '24s';

-- CHI LEGGE CON UNA DELEGA. Due promesse del portale che il database non manteneva:
-- - delega «Solo lettura» («guarda i dati e non cambia niente»): la Contabilità generale si apriva vuota, perché
--   per leggerla serviva la delega operativa;
-- - delega sospesa («l'azienda ha sospeso il tuo accesso»): fatture ricevute, banca e dipendenti si leggevano ancora.
--   Lo stesso con un invito non ancora accettato. L'elenco delle deleghe passa da studio_elenca_deleghe e non cambia.
CREATE OR REPLACE FUNCTION public.contabilita_puo_leggere(p_company uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $f$
  SELECT auth.uid() IS NOT NULL AND public.user_can_access_company(p_company) IS TRUE
     AND (public.e_amministratore_di(p_company) OR public.has_role(auth.uid(), 'super_admin')
          OR public.can_accountant_access_company(p_company, NULL)
          OR p_company = ANY (public.aziende_con_permesso('can_view_prima_nota')));
$f$;

CREATE OR REPLACE FUNCTION public.user_can_read_accountant_company(p_company_id uuid)
 RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $f$
DECLARE
  v_user_id uuid;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.accountant_company_access aca
    JOIN public.accountant_firm_members fm
      ON fm.firm_id = aca.firm_id
     AND fm.user_id = v_user_id
     AND fm.status = 'active'
    WHERE aca.company_id = p_company_id
      AND aca.status = 'active'
  );
END;
$f$;

-- L'IVA DEL PERIODO LA LEGGE CHI VEDE LE FATTURE. liquidazione_iva_periodo gira da proprietario e chiedeva solo di
-- essere dell'azienda: un operaio con l'accesso all'app poteva chiederle acquisti, vendite e fornitori di ogni mese.
-- Il permesso è quello delle due pagine che la usano: Registro IVA (fatturazione) e Contabilità generale (prima nota).
CREATE OR REPLACE FUNCTION private.iva_puo_leggere(p_company uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
  SELECT coalesce(public.user_can_access_company(p_company), false)
     AND (coalesce(auth.role(), '') = 'service_role'
          OR public.contabilita_puo_leggere(p_company)
          OR p_company = ANY (public.aziende_con_permesso('can_view_billing')))
$f$;
REVOKE ALL ON FUNCTION private.iva_puo_leggere(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.iva_puo_leggere(uuid) TO service_role;

DO $iva$
DECLARE v_n text := substring(pg_get_functiondef('public.liquidazione_iva_periodo(uuid,text,integer,integer,integer)'::regprocedure)
                              from 'private\.commercial_r(?:ls|aw)_rpc_([0-9]+)\(');
  v_prima constant text := 'IF public.user_can_access_company(p_company_id) IS NOT TRUE THEN';
  v_dopo constant text := 'IF private.iva_puo_leggere(p_company_id) IS NOT TRUE THEN';
  v_firma text; v_def text;
BEGIN
  FOREACH v_firma IN ARRAY CASE WHEN v_n IS NULL THEN ARRAY['public.liquidazione_iva_periodo(uuid,text,integer,integer,integer)']
      ELSE ARRAY[format('private.commercial_raw_rpc_%s(uuid,text,integer,integer,integer)', v_n),
                 format('private.commercial_rls_rpc_%s(uuid,text,integer,integer,integer)', v_n)] END LOOP
    CONTINUE WHEN to_regprocedure(v_firma) IS NULL;
    v_def := pg_get_functiondef(v_firma::regprocedure);
    CONTINUE WHEN strpos(v_def, v_dopo) > 0;
    IF strpos(v_def, v_prima) = 0 THEN RAISE EXCEPTION '% è cambiata: rileggere prima di stringere chi la legge', v_firma; END IF;
    EXECUTE replace(v_def, v_prima, v_dopo);
  END LOOP;
  IF to_regclass('private.commercial_rpc_versions') IS NOT NULL THEN
    UPDATE private.commercial_rpc_versions SET original_definition = replace(original_definition, v_prima, v_dopo)
     WHERE signature LIKE '%liquidazione_iva_periodo(%' AND strpos(original_definition, v_prima) > 0;
  END IF;
END $iva$;

-- CHI VEDE L'IVA VEDE ANCHE LE LIQUIDAZIONI CONFERMATE. La tabella le fa già leggere a chi vede la finanza, ma la
-- pagina passa da due funzioni aperte solo a chi amministra: l'amministrativo che vede le fatture e lo studio in sola
-- lettura leggevano «0 periodi confermati» con le LIPE confermate.
-- ATTENZIONE ALL'ORDINE. Conferma, riapertura, F24 e protocollo non avevano un controllo loro: usavano quella lettura
-- come serratura. Prima il permesso di scrivere va dentro di loro (le stesse persone di oggi, fisco_puo_scrivere), poi
-- si apre la lettura. In fondo la migrazione si ferma se una funzione che scrive si appoggia ancora alla sola lettura.
DO $liquidazioni$
DECLARE
  v_nome text; v_prima text; v_dopo text; v_n text; v_argomenti text; v_firma text; v_def text; v_scoperte text;
  v_gate constant text := E'IF auth.uid() IS NULL OR public.user_can_access_company(p_company) IS NOT TRUE\n'
    || E'     OR NOT (public.e_amministratore_di(p_company) OR public.has_role(auth.uid(), ''super_admin'')\n'
    || '             OR public.user_can_write_accountant_company(p_company)) THEN';
  v_legge constant text := 'IF auth.uid() IS NULL OR private.iva_puo_leggere(p_company) IS NOT TRUE THEN';
  v_scrive constant text := 'IF private.fisco_puo_scrivere(%1$s) IS NOT TRUE THEN RAISE EXCEPTION ''Accesso negato'' USING ERRCODE = ''42501''; END IF;'
    || E'\n  IF public.utente_sola_lettura(%1$s) THEN';
BEGIN
  FOR v_nome, v_prima, v_dopo IN
    SELECT x.nome, x.prima, x.dopo FROM (VALUES
      (1, 'liquidazione_iva_conferma(uuid,integer,integer,jsonb)', 'IF public.utente_sola_lettura(p_company) THEN', format(v_scrive, 'p_company')),
      (2, 'liquidazione_iva_riapri(uuid)', 'IF public.utente_sola_lettura(f.company_id) THEN', format(v_scrive, 'f.company_id')),
      (3, 'liquidazione_iva_crea_f24(uuid)', 'IF public.utente_sola_lettura(f.company_id) THEN', format(v_scrive, 'f.company_id')),
      (4, 'liquidazione_iva_segna_inviata(uuid,date,date,text)', 'IF public.utente_sola_lettura(p_company) THEN', format(v_scrive, 'p_company')),
      (5, 'liquidazioni_iva_anno(uuid,integer)', v_gate, v_legge),
      (6, 'liquidazione_iva_righi(uuid,integer,integer,jsonb)', v_gate, v_legge)
    ) AS x(ordine, nome, prima, dopo) ORDER BY x.ordine
  LOOP
    v_argomenti := substring(v_nome from '\(.*$');
    v_n := substring(pg_get_functiondef(('public.' || v_nome)::regprocedure) from 'private\.commercial_r(?:ls|aw)_rpc_([0-9]+)\(');
    FOREACH v_firma IN ARRAY CASE WHEN v_n IS NULL THEN ARRAY['public.' || v_nome]
        ELSE ARRAY[format('private.commercial_raw_rpc_%s%s', v_n, v_argomenti), format('private.commercial_rls_rpc_%s%s', v_n, v_argomenti)] END LOOP
      CONTINUE WHEN to_regprocedure(v_firma) IS NULL;
      v_def := pg_get_functiondef(v_firma::regprocedure);
      CONTINUE WHEN strpos(v_def, v_dopo) > 0;
      IF length(v_def) - length(replace(v_def, v_prima, '')) <> length(v_prima) THEN
        RAISE EXCEPTION '% è cambiata: rileggere prima di toccare chi legge e chi scrive le liquidazioni', v_firma;
      END IF;
      EXECUTE replace(v_def, v_prima, v_dopo);
    END LOOP;
    IF to_regclass('private.commercial_rpc_versions') IS NOT NULL THEN
      UPDATE private.commercial_rpc_versions SET original_definition = replace(original_definition, v_prima, v_dopo)
       WHERE signature LIKE '%' || split_part(v_nome, '(', 1) || '(%' AND strpos(original_definition, v_dopo) = 0;
    END IF;
  END LOOP;

  SELECT string_agg(p.oid::regprocedure::text, ', ') INTO v_scoperte FROM pg_proc p
   WHERE p.pronamespace IN ('public'::regnamespace, 'private'::regnamespace) AND p.prokind = 'f' AND p.provolatile = 'v'
     AND p.prosrc ~ 'liquidazion(i_iva_anno|e_iva_righi)\(' AND p.prosrc !~ 'fisco_puo_scrivere\(';
  IF v_scoperte IS NOT NULL THEN
    RAISE EXCEPTION 'Scrivono appoggiandosi alla sola lettura delle liquidazioni: %', v_scoperte;
  END IF;
END $liquidazioni$;

-- 2. Lo studio con una delega ATTIVA: legge con ogni tipo di delega, scrive solo con quella «operational».
-- Un invito non ancora accettato e una delega sospesa non tolgono il veto.
CREATE OR REPLACE FUNCTION private.commercial_studio_esterno(p_company uuid, p_action text)
 RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $f$
DECLARE v_chiave text; v_nota text; v_ok boolean;
BEGIN
  IF p_company IS NULL OR auth.uid() IS NULL THEN RETURN false; END IF;
  -- La stessa risposta per ogni riga della stessa azienda: si calcola una volta per richiesta, come commercial_member.
  v_chiave := 'commercial.s' || CASE WHEN p_action = 'view' THEN 'l' ELSE 's' END || replace(auth.uid()::text, '-', '') || replace(p_company::text, '-', '');
  v_nota := current_setting(v_chiave, true);
  IF v_nota = 't' THEN RETURN true; ELSIF v_nota = 'f' THEN RETURN false; END IF;
  v_ok := coalesce(CASE WHEN p_action = 'view' THEN public.can_accountant_access_company(p_company, NULL)
                        ELSE public.user_can_write_accountant_company(p_company) END, false);
  PERFORM set_config(v_chiave, CASE WHEN v_ok THEN 't' ELSE 'f' END, true);
  RETURN v_ok;
END
$f$;
REVOKE ALL ON FUNCTION private.commercial_studio_esterno(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.commercial_studio_esterno(uuid, text) TO service_role;

DO $veto$
DECLARE v_def text := pg_get_functiondef('public.commercial_ancestor_access(uuid,jsonb,text)'::regprocedure); x record;
BEGIN
  IF strpos(v_def, 'commercial_studio_esterno') > 0 THEN RETURN; END IF;
  FOR x IN SELECT * FROM (VALUES
    ('RETURN private.commercial_member(auth.uid(),comp);',
     'RETURN private.commercial_member(auth.uid(),comp) OR private.commercial_studio_esterno(comp,p_action);', 2),
    ('RETURN private.commercial_ancestor_allowed(auth.uid(),p_company_id,p_row,p_action);',
     'RETURN private.commercial_ancestor_allowed(auth.uid(),p_company_id,p_row,p_action)'
       || E'\n  -- Lo studio esterno non è un membro: qui non gli si mette il veto, decidono le regole di ogni tabella.'
       || E'\n  OR private.commercial_studio_esterno(coalesce(p_company_id,private.commercial_azienda_della_riga(p_row)),p_action);', 1)
  ) t(prima, dopo, volte) LOOP
    IF (length(v_def) - length(replace(v_def, x.prima, ''))) / length(x.prima) <> x.volte THEN
      RAISE EXCEPTION 'commercial_ancestor_access è cambiata: rileggere prima di togliere il veto allo studio';
    END IF;
    v_def := replace(v_def, x.prima, x.dopo);
  END LOOP;
  EXECUTE v_def;
END $veto$;

-- CHE COSA NON SI RIAPRE. Senza il veto decidono le regole di ogni tabella: provate tutte con l'utente di uno studio,
-- in delega operativa e in sola lettura, prima e dopo. Tornano fatture, incassi, costi, prima nota, scadenze, ordini
-- d'acquisto (la testata: la fattura ricevuta rimanda al suo ordine), subappalti, magazzino, ticket e documenti di
-- cantiere. Tre cose no: la contabilità non le usa e l'app non le promette. Oggi sono chiuse, restano chiuse.
-- a) Giornale dei lavori, foto e segnalazioni di cantiere: lo studio le legge, non le scrive e non le cancella.
DO $cantiere$
DECLARE t text; a text;
BEGIN
  FOREACH t IN ARRAY ARRAY['giornale_lavori', 'foto_cantiere', 'cantiere_segnalazioni'] LOOP
    FOREACH a IN ARRAY ARRAY['insert', 'update', 'delete'] LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_accountant_' || a, t);
    END LOOP;
  END LOOP;
END $cantiere$;

-- b) Le righe di una fattura emessa: la testata lo studio non la cambia, e cambiare solo le righe la farebbe non
--    tornare. Resta la regola di 20280920120000 per chi in azienda gestisce i pagamenti.
DROP POLICY IF EXISTS invoice_lines_scrittura ON public.invoice_lines;
CREATE POLICY invoice_lines_scrittura ON public.invoice_lines FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.invoices i WHERE i.id = invoice_lines.invoice_id
    AND i.company_id = (SELECT public.get_my_company_id())
    AND (SELECT public.has_permission((SELECT auth.uid()), 'can_manage_payments'))))
  WITH CHECK (EXISTS (SELECT 1 FROM public.invoices i WHERE i.id = invoice_lines.invoice_id
    AND i.company_id = (SELECT public.get_my_company_id())
    AND (SELECT public.has_permission((SELECT auth.uid()), 'can_manage_payments'))));

-- c) Sconti chiesti e approvati, venditori di un preventivo: dati di vendita. La loro regola dice «chi ha accesso
--    all'azienda», studio compreso: qui serve essere dell'azienda, come ha preteso finora il veto.
DROP POLICY IF EXISTS vendita_solo_azienda ON public.quote_approvals;
CREATE POLICY vendita_solo_azienda ON public.quote_approvals AS RESTRICTIVE FOR ALL TO authenticated
  USING (private.commercial_member((SELECT auth.uid()), company_id))
  WITH CHECK (private.commercial_member((SELECT auth.uid()), company_id));
DROP POLICY IF EXISTS vendita_solo_azienda ON public.quote_salespeople;
CREATE POLICY vendita_solo_azienda ON public.quote_salespeople AS RESTRICTIVE FOR ALL TO authenticated
  USING (private.commercial_member((SELECT auth.uid()), company_id))
  WITH CHECK (private.commercial_member((SELECT auth.uid()), company_id));

-- 3. Cespiti e impostazioni IVA: li legge chi legge la contabilità; le impostazioni le scrive chi la può scrivere.
DROP POLICY IF EXISTS cespiti_lettura_contabilita ON public.cespiti;
CREATE POLICY cespiti_lettura_contabilita ON public.cespiti FOR SELECT TO authenticated
  USING (company_id = ANY ((SELECT public.contabilita_aziende_leggibili())::uuid[]));

DO $finanza$
DECLARE r record; v_studio constant text := 'company_id = ANY ((SELECT public.contabilita_aziende_leggibili())::uuid[])';
BEGIN
  SELECT pg_get_expr(polqual, polrelid) AS u, pg_get_expr(polwithcheck, polrelid) AS w INTO r
    FROM pg_policy WHERE polrelid = 'public.cespiti'::regclass AND polname = 'permessi_finanza' AND NOT polpermissive;
  IF r.u IS NULL OR strpos(r.u, 'contabilita_aziende_leggibili') > 0 THEN RETURN; END IF;
  EXECUTE format('ALTER POLICY permessi_finanza ON public.cespiti USING ((%s) OR %s)', r.u, v_studio)
    || CASE WHEN r.w IS NULL THEN '' ELSE format(' WITH CHECK ((%s) OR %s)', r.w, v_studio) END;
END $finanza$;

DROP POLICY IF EXISTS fiscalita_impostazioni_iva_contabilita_legge ON public.fiscalita_impostazioni_iva;
CREATE POLICY fiscalita_impostazioni_iva_contabilita_legge ON public.fiscalita_impostazioni_iva FOR SELECT TO authenticated
  USING (company_id = ANY ((SELECT public.contabilita_aziende_leggibili())::uuid[]));
DROP POLICY IF EXISTS fiscalita_impostazioni_iva_contabilita_crea ON public.fiscalita_impostazioni_iva;
CREATE POLICY fiscalita_impostazioni_iva_contabilita_crea ON public.fiscalita_impostazioni_iva FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.contabilita_puo_scrivere(company_id)));
DROP POLICY IF EXISTS fiscalita_impostazioni_iva_contabilita_modifica ON public.fiscalita_impostazioni_iva;
CREATE POLICY fiscalita_impostazioni_iva_contabilita_modifica ON public.fiscalita_impostazioni_iva FOR UPDATE TO authenticated
  USING ((SELECT public.contabilita_puo_scrivere(company_id))) WITH CHECK ((SELECT public.contabilita_puo_scrivere(company_id)));

-- IL REGISTRO F24. Lo studio con la delega operativa conferma la liquidazione IVA, ma «Crea F24» gli rispondeva
-- «Operazione fiscale non autorizzata»: la guardia ammetteva solo gli amministratori. Ora vale chi può scrivere il
-- fisco dell'azienda (la stessa regola delle liquidazioni), e vale per tutto il registro: chi crea un F24 lo corregge,
-- lo annulla e lo segna pagato. La tabella non gli faceva trovare la riga («non è più da pagare: aggiorna la pagina»).
DO $guardia$
DECLARE v_def text := pg_get_functiondef('private.fiscalita_guard()'::regprocedure);
  v_prima constant text := '  perform public.fiscalita_verifica_scrittura(c);';
  v_dopo constant text := '  if tg_table_name <> ''f24_entries'' or private.fisco_puo_scrivere(c) is not true or public.utente_bloccato() or public.utente_sola_lettura(c)'
    || E'\n   then perform public.fiscalita_verifica_scrittura(c); end if;';
BEGIN
  IF strpos(v_def, 'private.fisco_puo_scrivere(c)') > 0 THEN RETURN; END IF;
  IF (length(v_def) - length(replace(v_def, v_prima, ''))) / length(v_prima) <> 1 THEN
    RAISE EXCEPTION 'fiscalita_guard è cambiata: rileggere prima di ammettere lo studio';
  END IF;
  EXECUTE replace(v_def, v_prima, v_dopo);
END $guardia$;

-- Chi legge la contabilità legge anche gli F24 che la muovono (il dettaglio di una scrittura li cita). La regola
-- restrittiva f24_solo_finanza resta e lascia fuori chi non ha permessi di finanza.
DROP POLICY IF EXISTS f24_lettura_contabilita ON public.f24_entries;
CREATE POLICY f24_lettura_contabilita ON public.f24_entries FOR SELECT TO authenticated
  USING (company_id = ANY ((SELECT public.contabilita_aziende_leggibili())::uuid[]));

DROP POLICY IF EXISTS f24_scrittura_fisco_crea ON public.f24_entries;
CREATE POLICY f24_scrittura_fisco_crea ON public.f24_entries FOR INSERT TO authenticated
  WITH CHECK (private.fisco_puo_scrivere(company_id));
DROP POLICY IF EXISTS f24_scrittura_fisco_modifica ON public.f24_entries;
CREATE POLICY f24_scrittura_fisco_modifica ON public.f24_entries FOR UPDATE TO authenticated
  USING (private.fisco_puo_scrivere(company_id)) WITH CHECK (private.fisco_puo_scrivere(company_id));

-- «Nuovo F24»: l'anteprima del mese e la conferma chiedevano anche loro l'amministratore.
DO $registro$
DECLARE f text; v_def text; v_prima constant text := 'perform public.fiscalita_verifica_scrittura(p_company);';
BEGIN
  FOREACH f IN ARRAY ARRAY['public.fiscalita_f24_anteprima(uuid,integer,integer)', 'public.fiscalita_f24_conferma(uuid,integer,integer,text,jsonb,text)'] LOOP
    v_def := pg_get_functiondef(f::regprocedure);
    CONTINUE WHEN strpos(v_def, 'private.fisco_puo_scrivere(p_company)') > 0;
    IF (length(v_def) - length(replace(v_def, v_prima, ''))) / length(v_prima) <> 1 THEN
      RAISE EXCEPTION '% è cambiata: rileggere prima di ammettere lo studio', f;
    END IF;
    EXECUTE replace(v_def, v_prima, 'if private.fisco_puo_scrivere(p_company) is not true or public.utente_bloccato() or public.utente_sola_lettura(p_company)'
      || E'\n   then ' || v_prima || ' end if;');
  END LOOP;
END $registro$;

-- I conti delle righe di una fattura: chi scrive la contabilità li sceglie. Prima bloccava la riga coi permessi di
-- chi chiama, e lo studio (che la fattura la vede ma non la modifica) leggeva «non è più disponibile: ricarica».
CREATE OR REPLACE FUNCTION public.contabilita_salva_conti_fattura(p_fattura uuid, p_conti jsonb, p_precedenti jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' -- come prima: i trigger della fattura lo ereditano
AS $function$
DECLARE f public.fatture_ricevute; r record; v_esito jsonb;
BEGIN
  SELECT * INTO f FROM public.fatture_ricevute WHERE id = p_fattura;
  -- La stessa risposta per una fattura che non c'è e per una di un'altra azienda.
  IF f.id IS NULL OR NOT public.contabilita_puo_scrivere(f.company_id) THEN
    RAISE EXCEPTION 'Non puoi scegliere i conti di questa fattura: serve chi tiene la contabilità dell''azienda' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('contabilita-genera:' || f.company_id, 0));
  SELECT * INTO f FROM public.fatture_ricevute WHERE id = p_fattura FOR UPDATE;
  IF f.id IS NULL THEN RAISE EXCEPTION 'La fattura non è più disponibile: ricarica' USING ERRCODE = 'PT409'; END IF;
  IF jsonb_typeof(p_conti) IS DISTINCT FROM 'object' OR p_precedenti IS NULL THEN
    RAISE EXCEPTION 'Conti delle righe non validi' USING ERRCODE = '22023';
  END IF;
  IF f.conti_righe IS DISTINCT FROM p_precedenti THEN
    RAISE EXCEPTION 'I conti della fattura sono cambiati in un’altra sessione: ricarica prima di salvare' USING ERRCODE = 'PT409';
  END IF;
  FOR r IN SELECT key, value FROM jsonb_each(p_conti) LOOP
    IF jsonb_typeof(r.value) <> 'string' THEN RAISE EXCEPTION 'Conto di riga non valido' USING ERRCODE = '22023'; END IF;
    IF (r.value #>> '{}') LIKE 'conto:%' AND NOT EXISTS (SELECT 1 FROM public.contabilita_conti c
      WHERE c.id = substring(r.value #>> '{}' FROM 7)::uuid AND c.company_id = f.company_id AND c.movimentabile AND c.attivo AND c.natura = 'costo') THEN
      RAISE EXCEPTION 'Conto di costo non disponibile per questa azienda' USING ERRCODE = '22023';
    END IF;
  END LOOP;
  IF p_conti = f.conti_righe THEN RETURN jsonb_build_object('aggiornate', 0, 'stornate', 0); END IF;
  UPDATE public.fatture_ricevute SET conti_righe = p_conti WHERE id = f.id AND company_id = f.company_id;
  v_esito := public.contabilita_riregistra_documento(f.company_id, f.id, 'Conti di costo della fattura aggiornati');
  RETURN v_esito;
END $function$;
REVOKE ALL ON FUNCTION public.contabilita_salva_conti_fattura(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contabilita_salva_conti_fattura(uuid, jsonb, jsonb) TO authenticated, service_role;
