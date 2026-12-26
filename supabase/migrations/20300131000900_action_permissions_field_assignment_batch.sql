-- Set-based assignment facts for company-wide operational lists. The actor/HR
-- context is evaluated once per batch, rather than once per phase/order.
-- Private primitive only: no grants, policy changes, backfill or activation.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION private.authorization_field_assignments(
 _company uuid,_actor uuid,_orders uuid[],_day date DEFAULT (now() AT TIME ZONE 'Europe/Rome')::date
) RETURNS TABLE(order_id uuid,context jsonb) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
 WITH actor_scope AS MATERIALIZED (
  SELECT private.authorization_target_in_company(_company,_actor)
  AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=_actor AND NOT coalesce(p.is_blocked,false))
  -- The company-area role, not a customer's assignments in another context.
  AND CASE WHEN EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=_actor AND m.company_id=_company
   AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now()))
  THEN EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=_actor AND m.company_id=_company
   AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now())
   AND m.access_role::text IN ('company_admin','company_staff','employee','subcontractor','salesperson','call_center'))
  ELSE EXISTS(SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id
   WHERE p.id=_actor AND p.company_id=_company
   AND r.role::text IN ('company_admin','company_staff','employee','subcontractor','salesperson','call_center','super_admin')) END
 AS eligible
 ), scoped_order AS MATERIALIZED (
  SELECT o.id,o.company_id,o.current_status_id,o.status,o.fulfillment_status FROM public.orders o
  WHERE o.id=ANY(_orders) AND o.company_id=_company AND o.deleted_at IS NULL AND _day IS NOT NULL
  AND(SELECT eligible FROM actor_scope) ), people AS MATERIALIZED (
  SELECT h.id FROM public.hr_profili h WHERE h.company_id=_company AND h.user_id=_actor
  AND coalesce(h.attivo,true) AND(h.data_cessazione IS NULL OR h.data_cessazione>=_day)
 ), teams AS MATERIALIZED (
  SELECT t.id,EXISTS(SELECT 1 FROM people h WHERE h.id=t.responsabile_hr_profilo_id) AS leader
  FROM public.external_teams t WHERE t.company_id=_company AND t.is_active AND t.kind='interna'
  AND(EXISTS(SELECT 1 FROM people h WHERE h.id=t.responsabile_hr_profilo_id)
   OR EXISTS(SELECT 1 FROM public.squadre_componenti c JOIN people h ON h.id=c.hr_profilo_id
    WHERE c.squadra_id=t.id AND c.company_id=_company))
 ), external_teams AS MATERIALIZED (
  SELECT t.id FROM public.external_teams t WHERE t.company_id=_company AND t.is_active
  AND t.kind IS DISTINCT FROM 'interna'
  AND(t.leader_user_id=_actor OR(t.leader_user_id IS NULL AND EXISTS(
   SELECT 1 FROM public.subappaltatori s WHERE s.id=t.subappaltatore_id AND s.company_id=_company
   AND s.user_id=_actor AND coalesce(s.is_active,true))))
 ), sources AS (
  -- A materialized access derived from a phase/team/day is not a manual grant
  -- on every phase. Read its authoritative source below. Planned end dates on
  -- manual access and economic phase rows are not permission expirations.
  SELECT o.id AS order_id,NULL::uuid AS phase_id,a.is_capocantiere AS coordinator,false AS team_leader,'manual'::text AS source
  FROM public.order_campo_assignments a JOIN scoped_order o ON o.id=a.order_id AND o.company_id=a.company_id
  WHERE a.user_id=_actor AND NOT coalesce(a.da_lavori,false) AND a.da_squadra_id IS NULL AND NOT coalesce(a.da_programmazione,false)
  UNION ALL
  -- A named capocantiere is an explicit operational office, independent from
  -- the source that first materialized the person's access to the site.
  SELECT o.id AS order_id,NULL::uuid,true,false,'capocantiere' FROM public.order_campo_assignments a
  JOIN scoped_order o ON o.id=a.order_id AND o.company_id=a.company_id WHERE a.user_id=_actor AND a.is_capocantiere
  UNION ALL
  SELECT o.id AS order_id,NULL::uuid,false,false,'subcontract' FROM public.contratti_subappalto c
  JOIN scoped_order o ON o.id=c.order_id AND o.company_id=c.company_id
  JOIN public.subappaltatori_sicurezza ss ON ss.id=c.subappaltatore_id AND ss.company_id=o.company_id
  JOIN public.subappaltatori p ON p.id=ss.campo_subappaltatore_id AND p.company_id=o.company_id
  WHERE c.stato='attivo' AND p.user_id=_actor AND coalesce(p.is_active,true)
  UNION ALL
  SELECT o.id AS order_id,e.phase_id,false,false,'employee' FROM public.order_employees e
  JOIN scoped_order o ON o.id=e.order_id
  JOIN public.employees p ON p.id=e.employee_id AND p.company_id=o.company_id
  WHERE p.user_id=_actor AND coalesce(p.is_active,true)
  UNION ALL
  SELECT o.id AS order_id,a.phase_id,false,false,'phase_employee' FROM public.order_phase_assignments a
  JOIN scoped_order o ON o.id=a.order_id AND o.company_id=a.company_id
  JOIN public.employees p ON p.id=a.employee_id AND p.company_id=o.company_id
  WHERE p.user_id=_actor AND coalesce(p.is_active,true)
  UNION ALL
  SELECT o.id AS order_id,s.phase_id,s.capocantiere AND t.leader,t.leader,'team' FROM public.squadre_commesse s
  JOIN scoped_order o ON o.id=s.order_id AND o.company_id=s.company_id JOIN teams t ON t.id=s.squadra_id
  WHERE(s.dal IS NULL OR s.dal<=_day) AND(s.al IS NULL OR s.al>=_day)
  UNION ALL
  SELECT o.id AS order_id,a.phase_id,false,coalesce(t.leader,false),'phase_team' FROM public.order_phase_assignments a
  JOIN scoped_order o ON o.id=a.order_id AND o.company_id=a.company_id
  LEFT JOIN teams t ON t.id=a.external_team_id LEFT JOIN external_teams x ON x.id=a.external_team_id
  WHERE t.id IS NOT NULL OR x.id IS NOT NULL
  UNION ALL
  SELECT o.id AS order_id,a.phase_id,false,coalesce(t.leader,false),'order_team' FROM public.order_external_teams a
  JOIN scoped_order o ON o.id=a.order_id
  LEFT JOIN teams t ON t.id=a.external_team_id LEFT JOIN external_teams x ON x.id=a.external_team_id
  WHERE t.id IS NOT NULL OR x.id IS NOT NULL
  UNION ALL
  SELECT o.id AS order_id,NULL::uuid,private.programmazione_ruolo_base(_company,i.ruolo)='responsabile' AND(i.hr_profilo_id IS NOT NULL OR t.leader),
   private.programmazione_ruolo_base(_company,i.ruolo)='caposquadra' AND(i.hr_profilo_id IS NOT NULL OR t.leader),
   'ongoing' FROM public.programmazione_incarichi_cantiere i
  JOIN scoped_order o ON o.id=i.order_id AND o.company_id=i.company_id
  LEFT JOIN teams t ON t.id=i.squadra_id
  WHERE i.attivo AND(i.dal IS NULL OR i.dal<=_day) AND(i.al IS NULL OR i.al>=_day)
  AND(EXISTS(SELECT 1 FROM people h WHERE h.id=i.hr_profilo_id) OR t.id IS NOT NULL)
  AND(NOT i.fino_chiusura OR(public.commessa_aperta(o.company_id,o.current_status_id,o.status,o.fulfillment_status)
   AND lower(coalesce(o.status,'')) NOT IN ('annullato','cancelled','canceled','completato','completed','concluso','chiuso','archiviato','archived')))
  UNION ALL
  SELECT o.id AS order_id,i.fase_id,i.capo_hr_profilo_id=h.id,false,'daily' FROM public.programmazione_interventi i
  JOIN scoped_order o ON o.id=i.order_id AND o.company_id=i.company_id
  JOIN public.programmazione_giornate g ON g.id=i.giornata_id AND g.company_id=o.company_id
  JOIN public.programmazione_persone p ON p.intervento_id=i.id AND p.company_id=o.company_id
  JOIN people h ON h.id=p.hr_profilo_id WHERE g.stato='pubblicata' AND g.giorno=_day
 ), valid_sources AS MATERIALIZED (
  -- Never accept a phase reference from another order/tenant, even if an old
  -- assignment row has a historically inconsistent foreign key combination.
  SELECT s.* FROM sources s WHERE s.phase_id IS NULL OR EXISTS(
   SELECT 1 FROM public.order_work_phases f WHERE f.id=s.phase_id AND f.order_id=s.order_id AND f.company_id=_company)
 )
 SELECT o.id,jsonb_build_object('assigned',count(s.order_id)>0,
  'whole_order',coalesce(bool_or(s.order_id IS NOT NULL AND(phase_id IS NULL OR coordinator OR team_leader)),false),
  'execution_whole_order',coalesce(bool_or(s.order_id IS NOT NULL AND phase_id IS NULL AND source<>'capocantiere'),false),
  'coordinator',coalesce(bool_or(coordinator),false),'team_leader',coalesce(bool_or(team_leader),false),
  'phase_ids',coalesce(jsonb_agg(DISTINCT phase_id ORDER BY phase_id) FILTER(WHERE phase_id IS NOT NULL),'[]'::jsonb))
 FROM scoped_order o LEFT JOIN valid_sources s ON s.order_id=o.id GROUP BY o.id ORDER BY o.id;
$function$;
REVOKE ALL ON FUNCTION private.authorization_field_assignments(uuid,uuid,uuid[],date) FROM PUBLIC,anon,authenticated,service_role;

COMMIT;
