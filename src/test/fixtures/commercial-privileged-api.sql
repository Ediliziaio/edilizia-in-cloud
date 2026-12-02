-- Actual existing API definitions read from pg_catalog; surrounding views and
-- membership helpers below are synthetic minimal contracts, not production data.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS first_name text,ADD COLUMN IF NOT EXISTS last_name text,ADD COLUMN IF NOT EXISTS email text,ADD COLUMN IF NOT EXISTS phone text;
ALTER TABLE marketing_contacts ADD COLUMN IF NOT EXISTS first_name text,ADD COLUMN IF NOT EXISTS last_name text,ADD COLUMN IF NOT EXISTS email text,ADD COLUMN IF NOT EXISTS phone text,ADD COLUMN IF NOT EXISTS stato text,ADD COLUMN IF NOT EXISTS tipo text,ADD COLUMN IF NOT EXISTS lead_score int,ADD COLUMN IF NOT EXISTS call_center_id uuid,ADD COLUMN IF NOT EXISTS follower_id uuid;
ALTER TABLE marketing_opportunities ADD COLUMN IF NOT EXISTS tags text[];
CREATE TABLE conversazioni(company_id uuid,entita_tipo text,entita_id uuid,stato text,assegnato_a uuid,last_read_at timestamptz);
CREATE FUNCTION conversazioni_puo_accedere(p_company uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT p_company=public.get_user_company_id(auth.uid())$$;
CREATE FUNCTION mc_aziende_visibili() RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT ARRAY[public.get_user_company_id(auth.uid())]$$;
CREATE FUNCTION solo_assegnati_attivo() RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
CREATE FUNCTION contatti_seguiti_da_me() RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT id FROM marketing_contacts WHERE assigned_to=auth.uid()$$;
CREATE VIEW v_conversazioni_messaggi AS SELECT company_id,'contatto'::text entita_tipo,contact_id entita_id,'email'::text canale,'in'::text direzione,'fixture'::text controparte,NULL::text oggetto,content testo,NULL::text media_url,created_at ts,'marketing_contact_notes'::text ref_tabella,id ref_id FROM marketing_contact_notes;
CREATE VIEW v_conversazioni_social AS SELECT * FROM v_conversazioni_messaggi WHERE false;
GRANT SELECT ON v_conversazioni_messaggi,v_conversazioni_social,conversazioni TO authenticated;
CREATE OR REPLACE FUNCTION public.bulk_tag_opportunities(p_ids uuid[], p_tags text[], p_mode text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_company uuid;
  v_tags text[];
  v_count integer;
begin
  v_company := public.get_effective_company_id();
  if v_company is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if p_ids is null or array_length(p_ids, 1) is null then
    return 0;
  end if;

  -- normalizza i tag: trim, no vuoti, distinti
  v_tags := (
    select coalesce(array_agg(distinct trim(v)), '{}'::text[])
    from unnest(coalesce(p_tags, '{}'::text[])) as u(v)
    where nullif(trim(v), '') is not null
  );

  if array_length(v_tags, 1) is null then
    return 0; -- nessun tag valido
  end if;

  if p_mode = 'add' then
    update marketing_opportunities o
      set tags = (
            select array_agg(distinct e order by e)
            from unnest(coalesce(o.tags, '{}'::text[]) || v_tags) as x(e)
          ),
          updated_at = now()
    where o.company_id = v_company
      and o.id = any(p_ids);
  elsif p_mode = 'remove' then
    update marketing_opportunities o
      set tags = (
            select coalesce(array_agg(e), '{}'::text[])
            from unnest(coalesce(o.tags, '{}'::text[])) as x(e)
            where e <> all(v_tags)
          ),
          updated_at = now()
    where o.company_id = v_company
      and o.id = any(p_ids);
  else
    raise exception 'invalid mode: %', p_mode;
  end if;

  get diagnostics v_count = row_count;
  return v_count;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.conversazione_timeline(p_entita_tipo text, p_entita_id uuid)
 RETURNS TABLE(canale text, direzione text, controparte text, oggetto text, testo text, media_url text, ts timestamp with time zone, ref_tabella text, ref_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_company uuid;
BEGIN
  IF p_entita_tipo = 'contatto' THEN
    SELECT company_id INTO v_company FROM public.marketing_contacts WHERE id = p_entita_id;
  ELSIF p_entita_tipo = 'cliente' THEN
    SELECT company_id INTO v_company FROM public.profiles WHERE id = p_entita_id;
  ELSE
    RAISE EXCEPTION 'entita_tipo non valido: %', p_entita_tipo USING ERRCODE = '22023';
  END IF;
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'Accesso negato alla conversazione' USING ERRCODE = '42501';
  END IF;
  IF public.conversazioni_puo_accedere(v_company) IS NOT TRUE THEN
    RAISE EXCEPTION 'Accesso negato alla conversazione' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT m.canale, m.direzione, m.controparte, m.oggetto,
           m.testo, m.media_url, m.ts, m.ref_tabella, m.ref_id
    FROM (
      SELECT * FROM public.v_conversazioni_messaggi
      UNION ALL
      SELECT * FROM public.v_conversazioni_social
    ) m
    WHERE m.entita_tipo = p_entita_tipo AND m.entita_id = p_entita_id
    ORDER BY m.ts ASC;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.conversazioni_lista(p_company_id uuid)
 RETURNS TABLE(entita_tipo text, entita_id uuid, nome text, email text, telefono text, ultimo_ts timestamp with time zone, ultimo_canale text, ultimo_direzione text, anteprima text, non_letti bigint, totale_messaggi bigint, stato text, assegnato_a uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
BEGIN
  IF public.conversazioni_puo_accedere(p_company_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;

  -- 08/10/2026: i non letti si contano in UN passaggio (prima: un conteggio sull'intera lista dei messaggi per OGNI
  -- conversazione, quadratico: 633 ms su BeMade a riposo, 1,5 s sotto carico, il 44% del tempo del database).
  -- Stesso risultato riga per riga, verificato su 4 aziende; ora 37 ms.
  RETURN QUERY
  WITH msg AS MATERIALIZED (
    SELECT m.entita_tipo, m.entita_id, m.ts, m.canale, m.direzione, m.testo FROM public.v_conversazioni_messaggi m WHERE m.company_id = p_company_id
    UNION ALL
    SELECT s.entita_tipo, s.entita_id, s.ts, s.canale, s.direzione, s.testo FROM public.v_conversazioni_social s WHERE s.company_id = p_company_id
  ),
  conv AS (
    SELECT c.entita_tipo, c.entita_id, c.stato, c.assegnato_a, c.last_read_at FROM public.conversazioni c WHERE c.company_id = p_company_id
  ),
  agg AS (
    SELECT m.entita_tipo, m.entita_id, count(*) AS tot, max(m.ts) AS last_ts,
           count(*) FILTER (WHERE m.direzione = 'in' AND m.ts > COALESCE(cv.last_read_at, '-infinity'::timestamptz)) AS nl
      FROM msg m
      LEFT JOIN conv cv ON cv.entita_tipo = m.entita_tipo AND cv.entita_id = m.entita_id
     GROUP BY m.entita_tipo, m.entita_id
  ),
  ultimo AS (
    SELECT DISTINCT ON (m.entita_tipo, m.entita_id) m.entita_tipo, m.entita_id, m.canale, m.direzione, m.testo
      FROM msg m ORDER BY m.entita_tipo, m.entita_id, m.ts DESC
  )
  SELECT
    a.entita_tipo, a.entita_id,
    CASE a.entita_tipo
      WHEN 'contatto' THEN NULLIF(trim(COALESCE(mc.first_name,'')||' '||COALESCE(mc.last_name,'')), '')
      WHEN 'cliente'  THEN NULLIF(trim(COALESCE(pr.first_name,'')||' '||COALESCE(pr.last_name,'')), '')
    END,
    CASE a.entita_tipo WHEN 'contatto' THEN mc.email WHEN 'cliente' THEN pr.email END,
    CASE a.entita_tipo WHEN 'contatto' THEN mc.phone WHEN 'cliente' THEN pr.phone END,
    a.last_ts, u.canale, u.direzione, left(u.testo, 140),
    a.nl::bigint, a.tot::bigint,
    COALESCE(cv.stato, 'aperta'), cv.assegnato_a
  FROM agg a
  JOIN ultimo u ON u.entita_tipo = a.entita_tipo AND u.entita_id = a.entita_id
  LEFT JOIN conv cv ON cv.entita_tipo = a.entita_tipo AND cv.entita_id = a.entita_id
  LEFT JOIN public.marketing_contacts mc ON a.entita_tipo = 'contatto' AND mc.id = a.entita_id
  LEFT JOIN public.profiles pr ON a.entita_tipo = 'cliente' AND pr.id = a.entita_id
  ORDER BY a.last_ts DESC
;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.marketing_contacts_cerca(p_query text DEFAULT NULL::text, p_company_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, company_id uuid, first_name text, last_name text, email text, phone text, stato text, tipo text, assigned_to uuid, lead_score integer, created_at timestamp with time zone, totale bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_aziende  uuid[];
  v_solo     boolean;
  v_uid      uuid := auth.uid();
  v_pattern  text;
  v_cifre    text;
  v_limit    integer := least(greatest(coalesce(p_limit, 50), 1), 500);
  v_offset   integer := greatest(coalesce(p_offset, 0), 0);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;

  v_aziende := public.mc_aziende_visibili();
  v_solo    := public.solo_assegnati_attivo();

  IF p_company_id IS NOT NULL
     AND v_aziende IS NOT NULL
     AND NOT (p_company_id = ANY(v_aziende)) THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;

  v_pattern := CASE
    WHEN coalesce(btrim(p_query), '') = '' THEN NULL
    ELSE '%' || btrim(p_query) || '%'
  END;

  v_cifre := regexp_replace(coalesce(p_query, ''), '\D', '', 'g');
  IF length(v_cifre) > 10 AND v_cifre LIKE '0039%' THEN v_cifre := substr(v_cifre, 5);
  ELSIF length(v_cifre) > 10 AND v_cifre LIKE '39%' THEN v_cifre := substr(v_cifre, 3);
  END IF;
  IF length(v_cifre) < 6 THEN v_cifre := NULL; END IF;

  RETURN QUERY
  SELECT mc.id, mc.company_id, mc.first_name, mc.last_name,
         mc.email, mc.phone, mc.stato, mc.tipo,
         mc.assigned_to, mc.lead_score, mc.created_at,
         count(*) OVER ()::bigint AS totale
  FROM public.marketing_contacts mc
  WHERE (v_aziende IS NULL OR mc.company_id = ANY(v_aziende))
    AND (p_company_id IS NULL OR mc.company_id = p_company_id)
    AND (NOT v_solo
         OR mc.assigned_to = v_uid
         OR mc.call_center_id = v_uid
         OR mc.follower_id = v_uid
         OR mc.id IN (SELECT public.contatti_seguiti_da_me()))
    AND mc.deleted_at IS NULL
    AND (
      v_pattern IS NULL
      OR mc.first_name ILIKE v_pattern
      OR mc.last_name  ILIKE v_pattern
      OR mc.email      ILIKE v_pattern
      OR mc.phone      ILIKE v_pattern
      OR (coalesce(mc.first_name,'') || ' ' || coalesce(mc.last_name,'')) ILIKE v_pattern
      OR (v_cifre IS NOT NULL AND regexp_replace(coalesce(mc.phone, ''), '\D', '', 'g') LIKE '%' || v_cifre || '%')
    )
  ORDER BY mc.created_at DESC
  LIMIT v_limit OFFSET v_offset;
END;
$function$
;
CREATE FUNCTION leaky_crm_snapshot(p_company_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT coalesce(jsonb_agg(to_jsonb(c)),'[]') FROM marketing_contacts c WHERE company_id=p_company_id$$;

-- Existing unread badge delegates to the protected list without naming tables.
CREATE FUNCTION public.conversazioni_non_lette(p_company uuid) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT coalesce(sum(non_letti),0)::bigint FROM public.conversazioni_lista(p_company)$$;

CREATE FUNCTION public.public_calendar_title(p_company_id uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT name FROM public.marketing_calendars WHERE company_id=p_company_id AND is_active LIMIT 1$$;
CREATE FUNCTION public.rpc_out(p_company_id uuid,OUT n bigint) LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT count(*) FROM marketing_contacts WHERE company_id=p_company_id$$;
CREATE FUNCTION public.rpc_inout(p_company_id uuid,INOUT n bigint DEFAULT 0) LANGUAGE plpgsql SECURITY DEFINER AS $$BEGIN SELECT count(*) INTO n FROM marketing_contacts WHERE company_id=p_company_id;END$$;
CREATE FUNCTION public.rpc_variadic(VARIADIC p_ids uuid[]) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT count(*) FROM marketing_contacts WHERE id=ANY(p_ids)$$;
