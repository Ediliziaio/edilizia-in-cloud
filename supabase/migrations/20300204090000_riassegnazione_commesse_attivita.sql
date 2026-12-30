-- «Riassegna i dati a un altro utente» eliminando una persona spostava solo venditore, dipendente e
-- subappaltatore: commesse e attività restavano senza assegnatario.
-- Provata il 30/12 in una transazione annullata sulla Demo 2; applicata con il sì di Florin.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '20s';

CREATE OR REPLACE FUNCTION public.notify_task_assigned() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_body text;
  v_titolo text;
  v_pref_enabled boolean;
BEGIN
  IF NEW.assigned_to IS NULL THEN
    RETURN NEW;
  END IF;

  -- Passo del flusso non ancora sbloccato: ci pensa sblocca_task_a_catena.
  IF NEW.status = 'in_attesa' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.assigned_to IS NOT DISTINCT FROM NEW.assigned_to THEN
    RETURN NEW;
  END IF;

  IF NEW.assigned_to = COALESCE(NEW.created_by, NEW.assigned_to) AND TG_OP = 'INSERT' THEN
    RETURN NEW;
  END IF;

  SELECT task_assigned_in_app INTO v_pref_enabled
  FROM public.user_notification_preferences
  WHERE user_id = NEW.assigned_to;

  IF v_pref_enabled IS NOT NULL AND v_pref_enabled = false THEN
    RETURN NEW;
  END IF;

  v_body := NEW.title;
  IF NEW.due_date IS NOT NULL THEN
    v_body := v_body || ' — Scadenza: ' || to_char(NEW.due_date::date, 'DD/MM/YYYY');
  END IF;
  v_titolo := CASE WHEN TG_OP = 'UPDATE' THEN 'Attività riassegnata a te' ELSE 'Nuova attività assegnata' END;

  -- Eliminazione di un utente: il destinatario è già stato controllato da elimina_account_azienda.
  IF current_setting('app.riassegnazione_account', true) = 'si' THEN
    INSERT INTO public.notifications(company_id, user_id, type, title, body, entity_type, entity_id, action_url)
    VALUES (NEW.company_id, NEW.assigned_to, 'task_assigned', v_titolo, v_body, 'task', NEW.id, '/azienda/attivita');
    RETURN NEW;
  END IF;

  PERFORM create_notification(
    NEW.company_id,
    NEW.assigned_to,
    'task_assigned',
    v_titolo,
    v_body,
    'task',
    NEW.id,
    '/azienda/attivita'
  );

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION private.elimina_account_azienda(
 p_company uuid, p_user uuid, p_actor uuid, p_reassign uuid DEFAULT NULL,
 p_super_admin boolean DEFAULT false
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
SET lock_timeout = '3s' SET statement_timeout = '20s' AS $$
DECLARE
 target public.profiles%ROWTYPE;
 secondary_only boolean;
 actor_super boolean;
 roles_before jsonb;
 n_admins integer;
 n_salespeople integer;
 n_employees integer;
 n_subappaltatori integer;
BEGIN
 IF p_company IS NULL OR p_user IS NULL OR p_actor IS NULL OR p_user=p_actor THEN
  RAISE EXCEPTION 'Utente e azienda non validi per la cancellazione' USING ERRCODE='42501';
 END IF;
 -- Serializza due cancellazioni di amministratori della stessa azienda.
 PERFORM 1 FROM public.companies WHERE id=p_company FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Azienda non trovata' USING ERRCODE='P0002'; END IF;
 SELECT * INTO target FROM public.profiles WHERE id=p_user FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Utente non trovato' USING ERRCODE='P0002'; END IF;
 actor_super:=p_super_admin AND EXISTS(
  SELECT 1 FROM public.user_roles WHERE user_id=p_actor AND role::text='super_admin');
 IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=p_actor
               AND NOT coalesce(is_blocked,false) AND deleted_at IS NULL)
 OR NOT (actor_super OR EXISTS(
  SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id
  WHERE p.id=p_actor AND p.company_id=p_company AND r.role::text='company_admin'
 ) OR EXISTS(
  SELECT 1 FROM public.multi_company_access WHERE user_id=p_actor AND company_id=p_company
   AND access_role::text='company_admin' AND status='active' AND (expires_at IS NULL OR expires_at>now())
 )) THEN RAISE EXCEPTION 'Solo gli amministratori possono eliminare utenti' USING ERRCODE='42501'; END IF;
 secondary_only:=target.company_id IS DISTINCT FROM p_company;
 IF secondary_only AND NOT EXISTS(SELECT 1 FROM public.multi_company_access
  WHERE user_id=p_user AND company_id=p_company) THEN
  RAISE EXCEPTION 'L''utente non appartiene all''azienda selezionata' USING ERRCODE='42501';
 END IF;
 IF p_reassign IS NOT NULL AND (p_reassign=p_user OR NOT (
  EXISTS(SELECT 1 FROM public.profiles WHERE id=p_reassign AND company_id=p_company)
  OR EXISTS(SELECT 1 FROM public.multi_company_access WHERE user_id=p_reassign AND company_id=p_company
   AND status='active' AND (expires_at IS NULL OR expires_at>now()))
 )) THEN RAISE EXCEPTION 'Il destinatario deve avere accesso alla stessa azienda' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(role::text),'[]'::jsonb) INTO roles_before
  FROM public.user_roles WHERE user_id=p_user;
 IF NOT actor_super AND (
  (NOT secondary_only AND roles_before ? 'company_admin') OR EXISTS(
   SELECT 1 FROM public.multi_company_access WHERE user_id=p_user AND company_id=p_company
    AND access_role::text='company_admin' AND status='active' AND (expires_at IS NULL OR expires_at>now())
  )
 ) THEN
  SELECT count(*) INTO n_admins FROM (
   SELECT p.id FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id
    WHERE p.company_id=p_company AND r.role::text='company_admin'
   UNION SELECT user_id FROM public.multi_company_access WHERE company_id=p_company
    AND access_role::text='company_admin' AND status='active' AND (expires_at IS NULL OR expires_at>now())
  ) admins;
  IF n_admins<=1 THEN RAISE EXCEPTION 'Impossibile eliminare l''ultimo amministratore aziendale' USING ERRCODE='42501'; END IF;
 END IF;
 IF NOT secondary_only THEN
  -- Stesse garanzie dell'API Auth: non abbandonare file posseduti dall'utente.
  IF EXISTS(SELECT 1 FROM storage.objects WHERE owner_id=p_user::text OR owner=p_user) THEN
   RAISE EXCEPTION 'La persona ha file collegati al proprio account. Disattivala invece di eliminarla.';
  END IF;
  IF EXISTS(SELECT 1 FROM public.campo_rapportini WHERE user_id=p_user)
   OR EXISTS(SELECT 1 FROM public.campo_timbrature WHERE user_id=p_user) THEN
   RAISE EXCEPTION 'La persona ha ore lavorate registrate. Disattivala invece di eliminarla.';
  END IF;
  PERFORM 1 FROM auth.users WHERE id=p_user FOR UPDATE;
 END IF;
 -- Col destinatario scelto passano anche commesse e attività da chiudere: senza, il DELETE del
 -- profilo le lascia senza assegnatario (ON DELETE SET NULL). Quelle completate non si riattribuiscono.
 IF p_reassign IS NOT NULL THEN
  -- create_notification dal ruolo di servizio rifiuta le aziende con regole sulle risorse commerciali:
  -- per queste righe l'avviso lo scrive direttamente notify_task_assigned.
  PERFORM set_config('app.riassegnazione_account','si',true);
  UPDATE public.orders SET assigned_to=p_reassign WHERE assigned_to=p_user AND company_id=p_company;
  UPDATE public.tasks SET assigned_to=p_reassign
   WHERE assigned_to=p_user AND company_id=p_company AND status IS DISTINCT FROM 'completata'
   -- Le fasi d'ufficio passano solo se il destinatario e la commessa le accettano (validate_office_task):
   -- altrimenti la cancellazione intera fallirebbe.
   AND (activity_scope IS DISTINCT FROM 'ufficio' OR (public.e_persona_ufficio(p_reassign,p_company)
    AND (order_id IS NULL OR private.commessa_dell_azienda(order_id,p_company))));
  PERFORM set_config('app.riassegnazione_account','',true);
 END IF;
 UPDATE public.salespeople SET user_id=p_reassign WHERE user_id=p_user AND company_id=p_company;
 GET DIAGNOSTICS n_salespeople=ROW_COUNT;
 UPDATE public.employees SET user_id=p_reassign WHERE user_id=p_user AND company_id=p_company;
 GET DIAGNOSTICS n_employees=ROW_COUNT;
 UPDATE public.subappaltatori SET user_id=p_reassign WHERE user_id=p_user AND company_id=p_company;
 GET DIAGNOSTICS n_subappaltatori=ROW_COUNT;
 DELETE FROM public.user_sessions WHERE user_id=p_user AND (NOT secondary_only OR company_id=p_company);
 DELETE FROM public.team_members WHERE user_id=p_user AND (NOT secondary_only OR company_id=p_company);
 DELETE FROM public.staff_permissions WHERE user_id=p_user AND (NOT secondary_only OR company_id=p_company);
 DELETE FROM public.multi_company_access WHERE user_id=p_user AND (NOT secondary_only OR company_id=p_company);
 IF NOT secondary_only THEN
  DELETE FROM public.user_roles WHERE user_id=p_user;
  DELETE FROM public.profiles WHERE id=p_user AND company_id=p_company;
  -- Anche auth.sessions/identities e le FK commerciali partecipano al rollback.
  DELETE FROM auth.users WHERE id=p_user;
 END IF;
 -- L'esito positivo compare soltanto se tutta la cancellazione può riuscire.
 -- target_user_id punta ad auth.users: dopo la cancellazione completa quella
 -- riga non c'è più (e per un cliente senza account non c'è mai stata), quindi
 -- l'id resta nei dettagli e la colonna rimane vuota, come farebbe ON DELETE
 -- SET NULL su una riga scritta prima.
 INSERT INTO public.user_audit_log(company_id,actor_id,target_user_id,action,details)
 VALUES(p_company,p_actor,
  CASE WHEN EXISTS(SELECT 1 FROM auth.users WHERE id=p_user) THEN p_user END,
  CASE WHEN secondary_only THEN 'company_access_revoked' ELSE 'user_deleted' END,
  jsonb_build_object('target_user_id',p_user,'target_email',target.email,'roles',roles_before,
   'reassign_to_user_id',p_reassign,'secondary_access_only',secondary_only));
 RETURN jsonb_build_object('success',true,'revoked_access_only',secondary_only,
  'affected',jsonb_build_object('salespeople',n_salespeople,'employees',n_employees,'subappaltatori',n_subappaltatori));
END $$;

REVOKE ALL ON FUNCTION private.elimina_account_azienda(uuid,uuid,uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.elimina_account_azienda(uuid,uuid,uuid,uuid,boolean) TO service_role;
