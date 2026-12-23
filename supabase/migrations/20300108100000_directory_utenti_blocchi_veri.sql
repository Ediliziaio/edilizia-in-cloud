-- Directory utenti del super admin (/admin/utenti): stato di blocco vero.
--
-- 1. L'anti forza bruta non scrive più profiles.locked_until: il blocco vale per la
--    coppia (email, rete di provenienza) e lo calcola stato_blocco_accesso. La directory
--    leggeva ancora il campo vecchio e mostrava «Attivo» chi non riusciva a entrare.
-- 2. Chi è bloccato temporaneamente non compare più anche fra gli «Attivi».
-- 3. Ricerca per parole in qualunque ordine e telefono per sole cifre.
-- 4. L'ordinamento finisce con l'id: a parità di date nessuno si ripete o salta fra le pagine.
-- 5. «Sblocca» toglie anche il blocco per tentativi, che prima restava.
-- 6. admin_user_sessions dice se la riga è collegata a un accesso: solo allora si può
--    chiudere un dispositivo solo.
-- 8. Tre viste in più: con sessione attiva, nuovi da 30 giorni, fermi da 30 giorni.
-- 7. L'elenco si ordina per nome, email, azienda o ultimo accesso, sull'insieme intero.
-- 9. Vista «Da controllare»: motivi_controllo dice perché, e gli stessi motivi decidono chi compare.
-- Nessuna riga esistente viene modificata.

-- Due parametri in più: senza togliere la firma vecchia ne resterebbero due ambigue.
DROP FUNCTION IF EXISTS public.admin_search_directory_users(text,text,uuid,text,integer,integer,text);
DROP FUNCTION IF EXISTS public.admin_search_directory_users(text,text,uuid,text,integer,integer,text,text,text);
CREATE OR REPLACE FUNCTION public.admin_search_directory_users(p_search text DEFAULT NULL::text, p_role text DEFAULT NULL::text, p_company_id uuid DEFAULT NULL::uuid, p_stato text DEFAULT NULL::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_group text DEFAULT NULL::text, p_ordine text DEFAULT 'accesso'::text, p_verso text DEFAULT 'desc'::text)
 RETURNS TABLE(id uuid, email text, nome text, telefono text, azienda_id uuid, azienda_nome text, ruoli text[], bloccato boolean, motivo_blocco text, bloccato_fino timestamp with time zone, tentativi_falliti integer, ultimo_accesso timestamp with time zone, sessioni_attive bigint, creato_il timestamp with time zone, totale bigint, motivi_controllo text[])
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.is_super_admin(auth.uid()) AND NOT public.is_platform_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Accesso riservato allo staff di piattaforma' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH tentativi AS (
    -- Solo le coppie con errori recenti: le altre non possono essere bloccate.
    SELECT s.user_id AS uid, max(s.tentativi) AS n,
           max(s.sbloccato_il) FILTER (WHERE s.bloccato) AS fino
      FROM (SELECT la.email AS e, la.ip_address AS ip
              FROM public.login_attempts la
              JOIN public.profiles pr ON pr.email = la.email
              JOIN public.companies co ON co.id = pr.company_id AND co.max_failed_attempts > 0
             WHERE NOT la.success AND la.failure_reason = 'invalid_credentials'
               AND la.ip_address IS NOT NULL
               AND la.created_at > now() - make_interval(mins => CASE WHEN co.lockout_duration_minutes > 0
                                                                      THEN co.lockout_duration_minutes ELSE 1440 END)
             GROUP BY la.email, la.ip_address) coppie
     CROSS JOIN LATERAL public.stato_blocco_accesso(coppie.e, coppie.ip) s
     GROUP BY s.user_id
  ), base AS (
    SELECT
      p.id, p.email,
      NULLIF(btrim(COALESCE(p.first_name,'') || ' ' || COALESCE(p.last_name,'')), '') AS nome_,
      p.phone, p.company_id, c.name AS azienda_nome_,
      (SELECT array_agg(ur.role::text ORDER BY ur.role::text)
         FROM public.user_roles ur WHERE ur.user_id = p.id) AS ruoli_,
      COALESCE(p.is_blocked, false) AS bloccato_,
      p.block_reason, GREATEST(p.locked_until, t.fino) AS locked_until,
      GREATEST(COALESCE(p.failed_login_count, 0), COALESCE(t.n, 0)) AS tentativi_,
      GREATEST(account_login.last_sign_in_at, (SELECT max(us.last_active_at) FROM public.user_sessions us WHERE us.user_id = p.id)) AS ultimo_,
      (SELECT count(*) FROM public.user_sessions us
        WHERE us.user_id = p.id AND us.is_active
          AND us.last_active_at > now() - interval '24 hours') AS sessioni_,
      p.created_at
    FROM public.profiles p JOIN auth.users account_login ON account_login.id = p.id
    LEFT JOIN public.companies c ON c.id = p.company_id
    LEFT JOIN tentativi t ON t.uid = p.id
    WHERE (p_company_id IS NULL
      OR (p_company_id = '00000000-0000-0000-0000-000000000000'::uuid AND p.company_id IS NULL)
      OR p.company_id = p_company_id
      OR EXISTS (SELECT 1 FROM public.multi_company_access m WHERE m.user_id=p.id AND m.company_id=p_company_id AND m.status='active' AND (m.expires_at IS NULL OR m.expires_at>now())))
      AND (p_group IS NULL OR EXISTS (
        SELECT 1 FROM public.company_tags t WHERE t.tag = 'Gruppo: ' || p_group
          AND (t.company_id=p.company_id OR EXISTS (
            SELECT 1 FROM public.multi_company_access m WHERE m.user_id=p.id AND m.company_id=t.company_id
              AND m.status='active' AND (m.expires_at IS NULL OR m.expires_at>now())))))
      AND (p_search IS NULL OR p_search = '' OR
           -- ogni parola deve comparire, in qualunque ordine
           NOT EXISTS (SELECT 1 FROM regexp_split_to_table(btrim(p_search), '\s+') parola
                        WHERE (COALESCE(p.first_name,'') || ' ' || COALESCE(p.last_name,'') || ' ' ||
                               COALESCE(p.email,'') || ' ' || COALESCE(p.phone,'')) NOT ILIKE '%' || parola || '%')
           -- un numero di telefono si confronta senza spazi né segni
           OR (p_search ~ '^[+0-9 ()./-]+$' AND length(regexp_replace(p_search, '\D', '', 'g')) >= 5
               AND regexp_replace(COALESCE(p.phone,''), '\D', '', 'g') LIKE '%' || regexp_replace(p_search, '\D', '', 'g') || '%')
           OR p.id::text = p_search)
      AND (p_role IS NULL OR EXISTS (
            SELECT 1 FROM public.user_roles ur
             WHERE ur.user_id = p.id AND ur.role::text = p_role))
  ), segnalato AS (
    -- Dal più urgente. Chi è già bloccato è già stato gestito, salvo che risulti ancora collegato.
    SELECT b.*, array_remove(ARRAY[
      CASE WHEN b.bloccato_ AND b.sessioni_ > 0 THEN 'bloccato_collegato' END,
      CASE WHEN NOT b.bloccato_ AND b.locked_until > now() THEN 'troppi_tentativi'
           WHEN NOT b.bloccato_ AND b.tentativi_ >= 3 THEN 'tentativi_falliti' END,
      CASE WHEN NOT b.bloccato_ AND b.ruoli_ IS NULL THEN 'senza_ruolo' END,
      CASE WHEN NOT b.bloccato_ AND b.company_id IS NULL
                AND b.ruoli_ && ARRAY['company_admin','company_staff','employee','worker','salesperson','call_center','subcontractor','customer']
                AND NOT EXISTS (SELECT 1 FROM public.multi_company_access m WHERE m.user_id = b.id AND m.status = 'active'
                                  AND (m.expires_at IS NULL OR m.expires_at > now())) THEN 'senza_azienda' END,
      -- I clienti del portale entrano solo se vogliono: per loro non è un problema.
      CASE WHEN NOT b.bloccato_ AND b.ultimo_ IS NULL AND b.created_at < now() - interval '14 days'
                AND b.ruoli_ IS NOT NULL AND b.ruoli_ <> ARRAY['customer'] THEN 'mai_entrato' END
    ], NULL) AS motivi_
    FROM base b
  ), filtrato AS (
    SELECT * FROM segnalato b
     WHERE p_stato IS NULL
        OR (p_stato = 'bloccati'    AND (b.bloccato_ OR (b.locked_until IS NOT NULL AND b.locked_until > now())))
        OR (p_stato = 'mai_entrati' AND b.ultimo_ IS NULL)
        OR (p_stato = 'attivi'      AND NOT b.bloccato_ AND (b.locked_until IS NULL OR b.locked_until <= now())
                                    AND b.ultimo_ IS NOT NULL)
        OR (p_stato = 'collegati'   AND b.sessioni_ > 0)
        OR (p_stato = 'nuovi'       AND b.created_at > now() - interval '30 days')
        OR (p_stato = 'da_controllare' AND cardinality(b.motivi_) > 0)
        OR (p_stato = 'fermi'       AND b.ultimo_ < now() - interval '30 days')
  ), conteggio AS (SELECT count(*) AS n FROM filtrato)
  SELECT f.id, f.email, f.nome_, f.phone, f.company_id, f.azienda_nome_, f.ruoli_,
         f.bloccato_, f.block_reason, f.locked_until, f.tentativi_, f.ultimo_,
         f.sessioni_, f.created_at, cc.n, f.motivi_
  FROM filtrato f CROSS JOIN conteggio cc
  -- Chi non ha il dato resta in fondo in tutti e due i versi.
  ORDER BY
    CASE WHEN p_verso = 'asc'  THEN CASE p_ordine WHEN 'nome' THEN lower(COALESCE(f.nome_, f.email)) WHEN 'email' THEN lower(f.email) WHEN 'azienda' THEN lower(f.azienda_nome_) END END ASC NULLS LAST,
    CASE WHEN p_verso <> 'asc' THEN CASE p_ordine WHEN 'nome' THEN lower(COALESCE(f.nome_, f.email)) WHEN 'email' THEN lower(f.email) WHEN 'azienda' THEN lower(f.azienda_nome_) END END DESC NULLS LAST,
    CASE WHEN p_ordine = 'accesso' AND p_verso = 'asc' THEN f.ultimo_ END ASC NULLS LAST,
    -- Fra chi non è mai entrato, col verso crescente viene prima chi aspetta da più tempo.
    CASE WHEN p_ordine = 'accesso' AND p_verso = 'asc' AND f.ultimo_ IS NULL THEN f.created_at END ASC,
    f.ultimo_ DESC NULLS LAST, f.created_at DESC, f.id
  LIMIT GREATEST(1, LEAST(p_limit, 200)) OFFSET GREATEST(0, p_offset);
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_search_directory_users(text,text,uuid,text,integer,integer,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_search_directory_users(text,text,uuid,text,integer,integer,text,text,text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_set_user_blocked(p_user_id uuid, p_blocked boolean, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_target RECORD;
  v_sessioni integer := 0;
  v_accessi integer := 0;
  v_esito jsonb;
BEGIN
  IF NOT public.is_super_admin(v_actor) THEN
    RAISE EXCEPTION 'Riservato al super admin' USING ERRCODE = '42501';
  END IF;

  SELECT id, email, is_blocked INTO v_target FROM public.profiles WHERE id = p_user_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Utente non trovato');
  END IF;

  -- Un amministratore non può bloccare se stesso: si chiuderebbe fuori.
  IF p_blocked AND p_user_id = v_actor THEN
    RETURN jsonb_build_object('error', 'Non puoi bloccare il tuo stesso account');
  END IF;

  UPDATE public.profiles
     SET is_blocked   = p_blocked,
         blocked_at   = CASE WHEN p_blocked THEN now() ELSE NULL END,
         blocked_by   = CASE WHEN p_blocked THEN v_actor ELSE NULL END,
         block_reason = CASE WHEN p_blocked THEN p_reason ELSE NULL END,
         -- Sbloccare azzera anche il blocco automatico da tentativi falliti.
         locked_until       = CASE WHEN p_blocked THEN locked_until ELSE NULL END,
         failed_login_count = CASE WHEN p_blocked THEN failed_login_count ELSE 0 END
   WHERE id = p_user_id;

  -- Sbloccare vale anche per chi è fuori per troppi tentativi: come sblocca_accesso, per
  -- ogni rete, e con la stessa voce nello storico dell'azienda. Solo i tentativi che il
  -- blocco può ancora contare: quelli vecchi restano come sono.
  IF NOT p_blocked THEN
    WITH finestra AS (
      SELECT p.company_id, p.email, now() - make_interval(mins => CASE WHEN co.lockout_duration_minutes > 0
             THEN co.lockout_duration_minutes ELSE 1440 END) AS dal
        FROM public.profiles p JOIN public.companies co ON co.id = p.company_id WHERE p.id = p_user_id
    ), annullati AS (
      UPDATE public.login_attempts la SET failure_reason = 'invalid_credentials_sbloccato'
        FROM finestra f
       WHERE la.email = f.email AND la.created_at > f.dal AND la.ip_address IS NOT NULL
         AND NOT la.success AND la.failure_reason = 'invalid_credentials'
      RETURNING f.company_id, la.email, la.ip_address
    ), reti AS (
      SELECT a.company_id, a.email, a.ip_address, count(*) AS n FROM annullati a GROUP BY 1, 2, 3
    ), azzerati AS (
      INSERT INTO public.login_lock_resets (company_id, email, ip_address, reset_by)
      SELECT r.company_id, r.email, r.ip_address, v_actor FROM reti r
    )
    INSERT INTO public.user_audit_log (actor_id, company_id, action, target_user_id, details, ip_address)
    SELECT v_actor, r.company_id, 'account_unlocked', p_user_id,
           jsonb_build_object('email', r.email, 'ip_address', host(r.ip_address), 'tentativi_annullati', r.n), r.ip_address
      FROM reti r;
  END IF;

  -- Bloccare senza chiudere le sessioni aperte non servirebbe a nulla: si
  -- chiudono gli accessi veri, non solo le righe dell'elenco.
  IF p_blocked THEN
    v_esito := public.chiudi_accessi_utente(p_user_id, NULL, NULL, v_actor, COALESCE(p_reason, 'Account bloccato'));
    v_sessioni := (v_esito->>'righe_chiuse')::integer;
    v_accessi := (v_esito->>'accessi_chiusi')::integer;
  END IF;

  INSERT INTO public.admin_audit_log (user_id, action, target_type, target_id, details)
  VALUES (v_actor, CASE WHEN p_blocked THEN 'block_user' ELSE 'unblock_user' END,
          'user', p_user_id::text,
          jsonb_build_object('target_email', v_target.email, 'reason', p_reason,
                             'sessioni_chiuse', v_sessioni, 'accessi_chiusi', v_accessi));

  RETURN jsonb_build_object('ok', true, 'bloccato', p_blocked,
                            'sessioni_chiuse', v_sessioni, 'accessi_chiusi', v_accessi);
END;
$function$;

DROP FUNCTION IF EXISTS public.admin_user_sessions(uuid, integer);
CREATE FUNCTION public.admin_user_sessions(p_user_id uuid, p_limit integer DEFAULT 20)
 RETURNS TABLE(id uuid, azienda_nome text, ip text, dispositivo text, browser text, sistema text, iniziata_il timestamp with time zone, ultima_attivita timestamp with time zone, attiva boolean, revocata_da uuid, motivo_revoca text, collegata boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.is_super_admin(auth.uid()) AND NOT public.is_platform_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Accesso riservato allo staff di piattaforma' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT us.id, c.name, us.ip_address::text, us.device_type, us.browser, us.os,
         us.started_at, us.last_active_at, COALESCE(us.is_active, false),
         us.revoked_by, us.revoke_reason, us.auth_session_id IS NOT NULL
  FROM public.user_sessions us
  LEFT JOIN public.companies c ON c.id = us.company_id
  WHERE us.user_id = p_user_id
  ORDER BY us.last_active_at DESC NULLS LAST
  LIMIT GREATEST(1, LEAST(p_limit, 100));
END; $function$;

REVOKE ALL ON FUNCTION public.admin_user_sessions(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_user_sessions(uuid, integer) TO authenticated, service_role;
