-- Directory di account reali, filtri azienda/accessi condivisi e gruppo.
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';
CREATE OR REPLACE FUNCTION public.admin_directory_v2(p_search text DEFAULT NULL::text, p_role text DEFAULT NULL::text, p_company_id uuid DEFAULT NULL::uuid, p_stato text DEFAULT NULL::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_group text DEFAULT NULL::text, p_scope text DEFAULT 'all', p_sort text DEFAULT 'activity', p_asc boolean DEFAULT false)
 RETURNS TABLE(id uuid, email text, nome text, telefono text, azienda_id uuid, azienda_nome text, ruoli text[], bloccato boolean, motivo_blocco text, bloccato_fino timestamp with time zone, tentativi_falliti integer, ultimo_accesso timestamp with time zone, sessioni_attive bigint, creato_il timestamp with time zone, totale bigint, ultimo_login timestamptz, blocco_manuale boolean, senza_profilo boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF public.is_super_admin(auth.uid()) IS NOT TRUE THEN
    RAISE EXCEPTION 'Accesso riservato al superadmin' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH base AS (
    SELECT
      account_login.id, coalesce(p.email,account_login.email)::text as email,
      NULLIF(btrim(COALESCE(p.first_name,'') || ' ' || COALESCE(p.last_name,'')), '') AS nome_,
      p.phone, p.company_id, c.name AS azienda_nome_,
      roles.names AS ruoli_,
      COALESCE(p.is_blocked, false) OR coalesce(p.locked_until>now(),false) AS bloccato_,
      p.block_reason, p.locked_until, COALESCE(p.failed_login_count, 0) AS tentativi_,
      greatest(account_login.last_sign_in_at, activity.last_seen) AS ultimo_,
      coalesce(activity.recent,0) AS sessioni_,
      p.created_at, account_login.last_sign_in_at, coalesce(p.is_blocked,false) as manuale, p.id is null as missing
    FROM auth.users account_login LEFT JOIN public.profiles p ON account_login.id = p.id
    LEFT JOIN (select ur.user_id,array_agg(ur.role::text order by ur.role::text) names from public.user_roles ur group by ur.user_id) roles ON roles.user_id=p.id
    LEFT JOIN (select us.user_id,max(us.last_active_at) last_seen,count(*) filter(where us.is_active and us.last_active_at>now()-interval '24 hours') recent from public.user_sessions us group by us.user_id) activity ON activity.user_id=p.id
    LEFT JOIN public.companies c ON c.id = p.company_id
    WHERE (p_scope='missing') = (p.id IS NULL)
    AND (p_company_id IS NULL
      OR (p_company_id = '00000000-0000-0000-0000-000000000000'::uuid AND p.company_id IS NULL)
      OR (p_scope <> 'shared' AND p.company_id = p_company_id)
      OR (p_scope IN ('all','shared') AND p.company_id IS DISTINCT FROM p_company_id AND EXISTS (SELECT 1 FROM public.multi_company_access m WHERE m.user_id=p.id AND m.company_id=p_company_id AND m.status='active' AND (m.expires_at IS NULL OR m.expires_at>now()))))
      AND (p_group IS NULL OR EXISTS (
        SELECT 1 FROM public.company_tags t WHERE t.tag = 'Gruppo: ' || p_group
          AND (t.company_id=p.company_id OR EXISTS (
            SELECT 1 FROM public.multi_company_access m WHERE m.user_id=p.id AND m.company_id=t.company_id
              AND m.status='active' AND (m.expires_at IS NULL OR m.expires_at>now())))))
      AND (p_search IS NULL OR p_search = '' OR
           strpos(lower(concat_ws(' ',p.first_name,p.last_name,p.first_name,coalesce(p.email,account_login.email),p.phone)),lower(p_search))>0
           OR (p_search ~ '^[+ ()0-9.-]+$' AND p_search ~ '[0-9]' AND strpos(regexp_replace(p.phone,'[^0-9]','','g'),regexp_replace(p_search,'[^0-9]','','g'))>0)
           OR account_login.id::text = p_search)
      AND (p_role IS NULL OR EXISTS (
            SELECT 1 FROM public.user_roles ur
             WHERE ur.user_id = p.id AND ur.role::text = p_role))
  ), filtrato AS (
    SELECT * FROM base b
     WHERE p_stato IS NULL
        OR (p_stato = 'bloccati'    AND (b.bloccato_ OR (b.locked_until IS NOT NULL AND b.locked_until > now())))
        OR (p_stato = 'mai_entrati' AND b.ultimo_ IS NULL)
        OR (p_stato = 'attivi'      AND NOT b.bloccato_ AND b.ultimo_ IS NOT NULL)
  ), conteggio AS (SELECT count(*) AS n FROM filtrato)
  SELECT f.id, f.email, f.nome_, f.phone, f.company_id, f.azienda_nome_, f.ruoli_,
         f.bloccato_, f.block_reason, f.locked_until, f.tentativi_, f.ultimo_,
         f.sessioni_, f.created_at, cc.n, f.last_sign_in_at, f.manuale, f.missing
  FROM filtrato f CROSS JOIN conteggio cc
  ORDER BY
    CASE WHEN p_asc AND p_sort='name' THEN lower(f.nome_) END ASC NULLS LAST,
    CASE WHEN NOT p_asc AND p_sort='name' THEN lower(f.nome_) END DESC NULLS LAST,
    CASE WHEN p_asc AND p_sort='company' THEN lower(f.azienda_nome_) END ASC NULLS LAST,
    CASE WHEN NOT p_asc AND p_sort='company' THEN lower(f.azienda_nome_) END DESC NULLS LAST,
    CASE WHEN p_asc THEN CASE p_sort WHEN 'login' THEN f.last_sign_in_at WHEN 'created' THEN f.created_at ELSE f.ultimo_ END END ASC NULLS LAST,
    CASE WHEN NOT p_asc THEN CASE p_sort WHEN 'login' THEN f.last_sign_in_at WHEN 'created' THEN f.created_at ELSE f.ultimo_ END END DESC NULLS LAST,
    f.created_at DESC NULLS LAST, f.id
  LIMIT GREATEST(1, LEAST(p_limit, 200)) OFFSET GREATEST(0, p_offset);
END;
$function$
;
REVOKE ALL ON FUNCTION public.admin_directory_v2(text,text,uuid,text,integer,integer,text,text,text,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_directory_v2(text,text,uuid,text,integer,integer,text,text,text,boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_accounts_overview_v2()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
 IF public.is_super_admin(auth.uid()) IS NOT TRUE THEN
   RAISE EXCEPTION 'Accesso riservato allo staff di piattaforma' USING ERRCODE='42501';
 END IF;
 RETURN jsonb_build_object(
   'accounts', (SELECT count(*) FROM auth.users),
   'with_profile', (SELECT count(*) FROM auth.users a JOIN public.profiles p ON p.id=a.id),
   'without_profile', (SELECT count(*) FROM auth.users a LEFT JOIN public.profiles p ON p.id=a.id WHERE p.id IS NULL),
   'portal', (SELECT count(*) FROM auth.users a WHERE EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=a.id AND r.role::text='customer')
      AND NOT EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=a.id AND r.role::text<>'customer')),
   'roles', (SELECT coalesce(jsonb_agg(role ORDER BY role), '[]'::jsonb) FROM (SELECT DISTINCT r.role::text role FROM public.user_roles r JOIN auth.users a ON a.id=r.user_id) roles),
   'companies', (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.accounts DESC,x.name), '[]'::jsonb) FROM (
     SELECT c.id, c.name, count(a.id) accounts,
       (SELECT count(distinct m.user_id) FROM public.multi_company_access m JOIN public.profiles mp ON mp.id=m.user_id JOIN auth.users ma ON ma.id=mp.id WHERE m.company_id=c.id AND mp.company_id IS DISTINCT FROM c.id AND m.status='active' AND (m.expires_at IS NULL OR m.expires_at>now())) shared,
       count(a.id) FILTER(WHERE EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=a.id AND r.role::text='customer')
         AND NOT EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=a.id AND r.role::text<>'customer')) portal
     FROM public.companies c LEFT JOIN public.profiles p ON p.company_id=c.id LEFT JOIN auth.users a ON a.id=p.id
     GROUP BY c.id,c.name
     UNION ALL
     SELECT NULL::uuid, 'Senza azienda', count(a.id), 0::bigint,
       count(a.id) FILTER(WHERE EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=a.id AND r.role::text='customer')
         AND NOT EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=a.id AND r.role::text<>'customer'))
     FROM auth.users a JOIN public.profiles p ON p.id=a.id WHERE p.company_id IS NULL
   ) x)
 );
END $$;
REVOKE ALL ON FUNCTION public.admin_accounts_overview_v2() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_accounts_overview_v2() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_directory_detail(p_user_id uuid, p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF public.is_super_admin(auth.uid()) IS NOT TRUE THEN RAISE EXCEPTION 'Accesso riservato' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object(
   'shared',coalesce((select jsonb_agg(x) from (select distinct c.id,c.name from public.multi_company_access m join public.companies c on c.id=m.company_id join public.profiles p on m.user_id=p.id where m.user_id=p_user_id and m.status='active' and (m.expires_at is null or m.expires_at>now()) and p.company_id is distinct from c.id order by c.name) x),'[]'),
   'events',coalesce((select jsonb_agg(x) from (select action,created_at from public.admin_audit_log where target_type='user' and target_id=p_user_id::text order by created_at desc limit 25) x),'[]'),
   'sessions',coalesce((select jsonb_agg(x) from (select us.id,c.name azienda_nome,us.ip_address::text ip,us.device_type dispositivo,us.browser,us.os sistema,us.started_at iniziata_il,us.last_active_at ultima_attivita,coalesce(us.is_active,false) attiva,us.revoked_by revocata_da,us.revoke_reason motivo_revoca from public.user_sessions us left join public.companies c on c.id=us.company_id where us.user_id=p_user_id order by us.last_active_at desc nulls last,us.id limit 21 offset greatest(0,p_offset)) x),'[]')
 );
END $$;
REVOKE ALL ON FUNCTION public.admin_directory_detail(uuid,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_directory_detail(uuid,integer) TO authenticated;
