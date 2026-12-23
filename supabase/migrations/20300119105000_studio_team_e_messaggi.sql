-- Team e messaggi dello studio (revisione indipendente del 18/12/2026).
-- Da applicare DOPO 20300119101000 (team e sostituzioni) e 20300119102000 (messaggi con l'impresa).
--
-- 1. Un collega disattivato si riattiva dallo studio (prima serviva un invito nuovo, e dal Team spariva del tutto):
--    studio_colleghi_disattivati elenca chi è stato disattivato, studio_riattiva_collega lo rimette attivo col ruolo
--    che aveva. Le regole sono quelle della disattivazione: lo fa il titolare o un amministratore; un amministratore
--    lo riattiva solo il titolare. Il lavoro passato ad altri non torna indietro da solo: si ripassa da «Passa lavoro».
--    Chi è bloccato sulla piattaforma non si riattiva.
-- 2. «Letto» sui messaggi dell'impresa lo mette chi segue il cliente (responsabile o sostituto di oggi) o un titolare o
--    amministratore: prima bastava che un collega qualunque, anche un lettore, aprisse la scheda per spegnere il
--    segnale a chi deve rispondere. Agli altri studio_messaggi_letti risponde 0, senza errore.
-- 3. Un messaggio nuovo suona la campanella dell'altra parte: all'impresa i suoi amministratori (notifications), allo
--    studio chi segue il cliente o, se non c'è nessuno, titolari e amministratori (accountant_notifications). Una sola
--    notifica non letta per conversazione: i messaggi successivi la aggiornano invece di accumularsene dieci.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- 1. Colleghi disattivati e riattivazione ------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.studio_colleghi_disattivati(p_studio uuid)
RETURNS TABLE (user_id uuid, nome text, ruolo text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.studio_solo_responsabili(p_studio);
  RETURN QUERY
  SELECT m.user_id, coalesce(private.studio_nome(m.user_id), 'Collega'), m.role
    FROM public.accountant_firm_members m
   WHERE m.firm_id = p_studio AND m.status = 'suspended'
   ORDER BY lower(coalesce(private.studio_nome(m.user_id), 'Collega')), m.user_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.studio_riattiva_collega(p_studio uuid, p_utente uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_io text := private.studio_solo_responsabili(p_studio); v_ruolo text;
BEGIN
  SELECT m.role INTO v_ruolo FROM public.accountant_firm_members m
   WHERE m.firm_id = p_studio AND m.user_id = p_utente AND m.status = 'suspended';
  IF v_ruolo IS NULL THEN RAISE EXCEPTION 'Questa persona non risulta disattivata in questo studio.' USING ERRCODE = '22023'; END IF;
  IF v_ruolo = 'owner' OR (v_ruolo = 'admin' AND v_io <> 'owner') THEN
    RAISE EXCEPTION 'Un amministratore lo riattiva solo il titolare.' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_utente AND coalesce(p.is_blocked, false)) THEN
    RAISE EXCEPTION 'Questa persona è bloccata sulla piattaforma: non si riattiva da qui.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.accountant_firm_members m SET status = 'active' WHERE m.firm_id = p_studio AND m.user_id = p_utente;
END;
$function$;

REVOKE ALL ON FUNCTION public.studio_colleghi_disattivati(uuid), public.studio_riattiva_collega(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.studio_colleghi_disattivati(uuid), public.studio_riattiva_collega(uuid, uuid) TO authenticated;

-- 2. «Letto» da chi deve rispondere -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.studio_messaggi_letti(p_studio uuid, p_azienda uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_n integer; v_ruolo text := private.studio_ruolo(p_studio);
BEGIN
  PERFORM private.studio_verifica_azienda(p_studio, p_azienda);
  IF v_ruolo NOT IN ('owner', 'admin') AND NOT private.studio_segue_cliente(p_studio, p_azienda, auth.uid()) THEN
    RETURN 0; -- legge, ma il segnale resta a chi deve rispondere
  END IF;
  UPDATE public.studio_messaggi m SET letto_il = now()
   WHERE m.firm_id = p_studio AND m.company_id = p_azienda AND NOT m.da_studio AND m.letto_il IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  -- Letti i messaggi, si spegne anche la campanella di chi li ha letti.
  UPDATE public.accountant_notifications n SET is_read = true, read_at = now()
   WHERE n.firm_id = p_studio AND n.user_id = auth.uid() AND n.type = 'studio_messaggio' AND n.entity_id = p_azienda AND NOT n.is_read;
  RETURN v_n;
END;
$function$;
REVOKE ALL ON FUNCTION public.studio_messaggi_letti(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.studio_messaggi_letti(uuid, uuid) TO authenticated;

-- 3. La campanella dell'altra parte --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.studio_messaggio_avvisa()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_studio text; v_impresa text; v_testo text := left(NEW.testo, 160); v_chi uuid[];
  v_oggi date := (now() AT TIME ZONE 'Europe/Rome')::date;
  v_claims text := current_setting('request.jwt.claims', true); v_sub text := current_setting('request.jwt.claim.sub', true);
BEGIN
  IF NEW.da_studio THEN
    SELECT coalesce(nullif(btrim(f.brand_name), ''), f.name) INTO v_studio FROM public.accountant_firms f WHERE f.id = NEW.firm_id;
    SELECT coalesce(array_agg(p.id), '{}') INTO v_chi
      FROM public.profiles p JOIN public.user_roles r ON r.user_id = p.id AND r.role::text = 'company_admin'
     WHERE p.company_id = NEW.company_id AND NOT coalesce(p.is_blocked, false);
    IF cardinality(v_chi) = 0 THEN RETURN NULL; END IF;
    -- commercial_scope_guard accetta gli avvisi di un'azienda solo da chi ne fa parte, e lo studio non ne fa parte: senza
    -- questo il messaggio stesso falliva («Commercial scope denied»). L'avviso si scrive a nome di chi lo riceve, poi si rimette.
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_chi[1], 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', v_chi[1]::text, true);
    UPDATE public.notifications n SET body = v_testo, created_at = now()
     WHERE n.company_id = NEW.company_id AND n.user_id = ANY (v_chi) AND n.type = 'studio_messaggio' AND n.entity_id = NEW.firm_id
       AND NOT n.is_read AND NOT n.is_dismissed;
    INSERT INTO public.notifications(company_id, user_id, type, title, body, entity_type, entity_id, action_url)
    SELECT NEW.company_id, u, 'studio_messaggio', 'Messaggio da ' || coalesce(v_studio, 'lo studio'), v_testo,
           'accountant_firm', NEW.firm_id, '/azienda/impostazioni/persone'
      FROM unnest(v_chi) u
     WHERE NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.company_id = NEW.company_id AND n.user_id = u
                         AND n.type = 'studio_messaggio' AND n.entity_id = NEW.firm_id AND NOT n.is_read AND NOT n.is_dismissed);
    PERFORM set_config('request.jwt.claims', coalesce(v_claims, ''), true);
    PERFORM set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
  ELSE
    SELECT c.name INTO v_impresa FROM public.companies c WHERE c.id = NEW.company_id;
    -- Chi segue il cliente oggi (responsabile o sostituto); se nessuno, titolari e amministratori.
    SELECT coalesce(array_agg(DISTINCT m.user_id), '{}') INTO v_chi
      FROM public.accountant_firm_members m
     WHERE m.firm_id = NEW.firm_id AND m.status = 'active' AND private.studio_segue_cliente(NEW.firm_id, NEW.company_id, m.user_id);
    IF cardinality(v_chi) = 0 THEN
      SELECT coalesce(array_agg(m.user_id), '{}') INTO v_chi FROM public.accountant_firm_members m
       WHERE m.firm_id = NEW.firm_id AND m.status = 'active' AND m.role IN ('owner', 'admin');
    END IF;
    UPDATE public.accountant_notifications n SET body = v_testo, created_at = now()
     WHERE n.firm_id = NEW.firm_id AND n.user_id = ANY (v_chi) AND n.type = 'studio_messaggio' AND n.entity_id = NEW.company_id
       AND NOT n.is_read AND NOT n.is_dismissed;
    INSERT INTO public.accountant_notifications(firm_id, user_id, type, title, body, entity_type, entity_id, action_url)
    SELECT NEW.firm_id, u, 'studio_messaggio', 'Messaggio da ' || coalesce(v_impresa, 'un cliente'), v_testo,
           'company', NEW.company_id, '/commercialista/clienti/' || NEW.company_id || '#messaggi'
      FROM unnest(v_chi) u
     WHERE NOT EXISTS (SELECT 1 FROM public.accountant_notifications n WHERE n.firm_id = NEW.firm_id AND n.user_id = u
                         AND n.type = 'studio_messaggio' AND n.entity_id = NEW.company_id AND NOT n.is_read AND NOT n.is_dismissed);
  END IF;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION private.studio_messaggio_avvisa() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS studio_messaggio_avvisa ON public.studio_messaggi;
CREATE TRIGGER studio_messaggio_avvisa AFTER INSERT ON public.studio_messaggi
  FOR EACH ROW EXECUTE FUNCTION private.studio_messaggio_avvisa();
