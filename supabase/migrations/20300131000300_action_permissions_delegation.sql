BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
ALTER TABLE private.authorization_actions
 ADD COLUMN IF NOT EXISTS delegable boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS delegation_check regprocedure;

CREATE TABLE IF NOT EXISTS private.authorization_delegations(
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 delegate_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 granted_by uuid NOT NULL,
 action_ids text[] NOT NULL DEFAULT '{}',
 active boolean NOT NULL DEFAULT true,
 expires_at timestamptz,
 max_scope text NOT NULL DEFAULT 'branch' CHECK(max_scope IN ('company','branch','assigned','own')),
 recipient_mode text NOT NULL DEFAULT 'branch' CHECK(recipient_mode IN ('direct','branch','selected')),
 recipient_user_ids uuid[] NOT NULL DEFAULT '{}',
 revision bigint NOT NULL DEFAULT 0,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,delegate_user_id)
);
REVOKE ALL ON private.authorization_delegations FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.authorization_catalog()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actions jsonb;
BEGIN
 IF auth.uid() IS NULL OR public.utente_bloccato() THEN
  RAISE EXCEPTION 'Accedi per consultare le autorizzazioni disponibili.' USING ERRCODE='42501';
 END IF;
 SELECT jsonb_object_agg(a.action_id,jsonb_build_object('ready',a.binding_ready,'read_only_blocked',a.read_only_blocked,
   'scopes',to_jsonb(a.scope_options),'delegable',a.delegable)) INTO actions FROM private.authorization_actions a;
 RETURN jsonb_build_object('version',1,'actions',coalesce(actions,'{}'::jsonb));
END $function$;
REVOKE ALL ON FUNCTION public.authorization_catalog() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_catalog() TO authenticated;

-- Reviewed domain adapters return immutable maximum + current legacy capacity
-- for a requested scope. The registry cannot be changed through the API.
CREATE OR REPLACE FUNCTION private.authorization_delegation_capacity(_company uuid,_action text,_scope text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE metadata record;capacity jsonb;own_rule jsonb;read_only boolean;
BEGIN
 IF auth.uid() IS NULL OR public.utente_bloccato() OR _scope NOT IN ('company','branch','assigned','own')
   OR NOT (private.authorization_target_in_company(_company,auth.uid()) OR public.authorization_is_administrator(_company)) THEN RETURN false; END IF;
 SELECT n.nspname,p.proname,a.read_only_blocked INTO metadata
 FROM private.authorization_actions a JOIN pg_proc p ON p.oid=a.delegation_check::oid
 JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE a.action_id=_action AND a.binding_ready AND a.delegable
   AND _scope=ANY(a.scope_options) AND n.nspname='private'
   AND p.pronargs=2 AND p.proargtypes[0]='uuid'::regtype AND p.proargtypes[1]='text'::regtype
   AND p.prorettype='jsonb'::regtype;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT s.action_permissions->'actions'->_action,coalesce(s.sola_lettura,false)
 INTO own_rule,read_only FROM public.staff_permissions s WHERE s.user_id=auth.uid() AND s.company_id=_company;
 IF metadata.read_only_blocked AND coalesce(read_only,false) THEN RETURN false; END IF;
 EXECUTE format('SELECT %I.%I($1,$2)',metadata.nspname,metadata.proname) INTO capacity USING _company,_scope;
 IF NOT coalesce((capacity->>'domain_allowed')::boolean,false) OR own_rule->>'decision'='deny' THEN RETURN false; END IF;
 IF own_rule IS NULL OR own_rule->>'decision'='inherit' THEN RETURN coalesce((capacity->>'legacy_allowed')::boolean,false); END IF;
 -- Ownership and assignment are independent dimensions. A branch grant over
 -- assignments cannot automatically confer ownership-based access elsewhere.
 RETURN own_rule->>'decision'='allow' AND (own_rule->>'scope'='company'
   OR (own_rule->>'scope'='branch' AND _scope IN ('branch','assigned')));
END $function$;
REVOKE ALL ON FUNCTION private.authorization_delegation_capacity(uuid,text,text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.authorization_active_delegation(_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
 SELECT EXISTS(SELECT 1 FROM private.authorization_delegations d WHERE d.company_id=_company
  AND d.delegate_user_id=auth.uid() AND d.active AND cardinality(d.action_ids)>0
  AND(d.expires_at IS NULL OR d.expires_at>statement_timestamp()));
$function$;
REVOKE ALL ON FUNCTION private.authorization_active_delegation(uuid) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.authorization_recipient_allowed(_company uuid,_target uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE delegation private.authorization_delegations;
BEGIN
 IF _target=auth.uid() OR NOT(_target=ANY(private.authorization_branch_users(_company,auth.uid()))) THEN RETURN false; END IF;
 SELECT * INTO delegation FROM private.authorization_delegations d WHERE d.company_id=_company
  AND d.delegate_user_id=auth.uid() AND d.active AND cardinality(d.action_ids)>0
  AND(d.expires_at IS NULL OR d.expires_at>statement_timestamp());
 IF NOT FOUND THEN RETURN false; END IF;
 IF delegation.recipient_mode='selected' THEN RETURN _target=ANY(delegation.recipient_user_ids); END IF;
 IF delegation.recipient_mode='direct' THEN
  RETURN EXISTS(SELECT 1 FROM public.hr_profili child JOIN public.hr_profili manager ON manager.id=child.responsabile_id
    WHERE child.company_id=_company AND manager.company_id=_company
      AND child.user_id=_target AND manager.user_id=auth.uid() AND child.attivo AND manager.attivo);
 END IF;
 RETURN delegation.recipient_mode='branch';
END $function$;
REVOKE ALL ON FUNCTION private.authorization_recipient_allowed(uuid,uuid) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.authorization_privileged_target(_company uuid,_target uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
 SELECT EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=_target
  AND (r.role::text='super_admin' OR r.role::text LIKE 'platform_%'))
 OR EXISTS(SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id
  WHERE p.id=_target AND p.company_id=_company AND r.role::text IN ('company_admin','accountant'))
 OR EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=_target AND m.company_id=_company
  AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>statement_timestamp())
  AND m.access_role::text NOT IN ('company_staff','salesperson','call_center','employee','subcontractor'));
$function$;
REVOKE ALL ON FUNCTION private.authorization_privileged_target(uuid,uuid) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.authorization_can_inspect_target(_company uuid,_target uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
 SELECT public.authorization_is_administrator(_company) OR public.can_view_company_people(_company)
 OR (private.authorization_recipient_allowed(_company,_target) AND NOT private.authorization_privileged_target(_company,_target));
$function$;

CREATE OR REPLACE FUNCTION private.authorization_can_manage_changes(_company uuid,_target uuid,_legacy jsonb,_changes jsonb)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE grant_row private.authorization_delegations;entry record;
BEGIN
 IF public.authorization_is_administrator(_company) THEN RETURN true; END IF;
 IF auth.uid() IS NULL OR auth.uid()=_target OR public.utente_bloccato()
   OR _legacy IS DISTINCT FROM '{}'::jsonb OR jsonb_typeof(_changes) IS DISTINCT FROM 'object'
   OR EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=auth.uid() AND s.company_id=_company AND s.sola_lettura)
   OR NOT private.authorization_recipient_allowed(_company,_target) THEN RETURN false; END IF;
 -- A manager may not alter administrators, platform accounts or accountants.
 IF private.authorization_privileged_target(_company,_target) THEN RETURN false; END IF;
 SELECT * INTO grant_row FROM private.authorization_delegations d WHERE d.company_id=_company
   AND d.delegate_user_id=auth.uid() AND d.active AND (d.expires_at IS NULL OR d.expires_at>statement_timestamp());
 IF NOT FOUND THEN RETURN false; END IF;
 FOR entry IN SELECT key,value FROM jsonb_each(_changes) LOOP
  IF NOT(entry.key=ANY(grant_row.action_ids)) THEN RETURN false; END IF;
  -- Restoring an inherited policy can silently reopen a company-wide legacy
  -- scope. Only an administrator can restore it. Deny only reduces access.
  IF entry.value->>'decision'='deny' THEN CONTINUE; END IF;
  IF entry.value->>'decision' IS DISTINCT FROM 'allow'
    OR (CASE grant_row.max_scope
      WHEN 'company' THEN entry.value->>'scope' NOT IN ('company','branch','assigned','own')
      WHEN 'branch' THEN entry.value->>'scope' NOT IN ('branch','assigned')
      WHEN 'assigned' THEN entry.value->>'scope'<>'assigned'
      WHEN 'own' THEN entry.value->>'scope'<>'own' ELSE true END)
    OR NOT private.authorization_delegation_capacity(_company,entry.key,entry.value->>'scope') THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
END $function$;

CREATE OR REPLACE FUNCTION private.authorization_lock_authority(_company uuid,_actor uuid,_target uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $function$
BEGIN
 PERFORM 1 FROM public.profiles p WHERE p.id IN (_actor,_target) ORDER BY p.id FOR SHARE;
 PERFORM 1 FROM public.user_roles r WHERE r.user_id IN (_actor,_target) ORDER BY r.user_id FOR SHARE;
 PERFORM 1 FROM public.multi_company_access m WHERE m.user_id IN (_actor,_target) AND m.company_id=_company ORDER BY m.user_id FOR SHARE;
 PERFORM 1 FROM public.staff_permissions p WHERE p.user_id=_actor AND p.company_id=_company FOR SHARE;
 IF NOT public.authorization_is_administrator(_company) THEN
  PERFORM 1 FROM public.hr_profili h WHERE h.company_id=_company ORDER BY h.id FOR SHARE;
 END IF;
END $function$;

CREATE OR REPLACE FUNCTION public.authorization_save_delegation(
 _company uuid,_delegate uuid,_expected_revision bigint,_actions text[],_expires_at timestamptz,_active boolean,
 _max_scope text DEFAULT 'branch',_recipient_mode text DEFAULT 'branch',_recipient_users uuid[] DEFAULT '{}'
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE previous private.authorization_delegations;current_row private.authorization_delegations;
 actions text[];recipients uuid[];actor uuid:=auth.uid();
BEGIN
 IF actor IS NULL OR public.utente_bloccato() OR NOT public.authorization_is_administrator(_company)
   OR NOT private.authorization_target_in_company(_company,_delegate) OR actor=_delegate THEN
  RAISE EXCEPTION 'Solo un amministratore dell’azienda può conferire questa delega.' USING ERRCODE='42501';
 END IF;
 IF _expected_revision IS NULL OR _expected_revision<0 OR _actions IS NULL OR _active IS NULL
   OR (_active AND _expires_at IS NOT NULL AND _expires_at<=statement_timestamp())
   OR array_position(_actions,NULL) IS NOT NULL OR _max_scope IS NULL OR _max_scope NOT IN ('company','branch','assigned','own')
   OR _recipient_mode IS NULL OR _recipient_mode NOT IN ('direct','branch','selected')
   OR _recipient_users IS NULL OR array_position(_recipient_users,NULL) IS NOT NULL THEN
  RAISE EXCEPTION 'Configurazione della delega non valida.' USING ERRCODE='22023';
 END IF;
 SELECT coalesce(array_agg(DISTINCT a ORDER BY a),'{}') INTO actions FROM unnest(_actions) a;
 SELECT coalesce(array_agg(DISTINCT u ORDER BY u),'{}') INTO recipients FROM unnest(_recipient_users) u;
 IF _active AND (cardinality(actions)=0 OR EXISTS(SELECT 1 FROM unnest(actions) a
  LEFT JOIN private.authorization_actions m ON m.action_id=a
  WHERE m.action_id IS NULL OR NOT m.binding_ready OR NOT m.delegable OR m.delegation_check IS NULL)) THEN
  RAISE EXCEPTION 'La delega contiene attività non disponibili.' USING ERRCODE='22023';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('authorization-company:'||_company::text,0));
 PERFORM private.authorization_lock_authority(_company,actor,_delegate);
 PERFORM 1 FROM public.hr_profili h WHERE h.company_id=_company ORDER BY h.id FOR SHARE;
 IF public.utente_bloccato() OR NOT public.authorization_is_administrator(_company)
   OR NOT private.authorization_target_in_company(_company,_delegate) THEN
  RAISE EXCEPTION 'L’autorizzazione a conferire la delega è cambiata.' USING ERRCODE='42501';
 END IF;
 IF _active AND _recipient_mode='selected' AND (cardinality(recipients)=0 OR EXISTS(
  SELECT 1 FROM unnest(recipients) u WHERE NOT(u=ANY(private.authorization_branch_users(_company,_delegate))))) THEN
  RAISE EXCEPTION 'Scegli destinatari appartenenti al ramo della persona delegata.' USING ERRCODE='22023';
 END IF;
 SELECT * INTO previous FROM private.authorization_delegations d
  WHERE d.company_id=_company AND d.delegate_user_id=_delegate FOR UPDATE;
 IF coalesce(previous.revision,0)<>_expected_revision THEN
  RAISE EXCEPTION 'La delega è cambiata. Ricarica e confronta le modifiche.' USING ERRCODE='PT409';
 END IF;
 IF previous.company_id IS NOT NULL AND previous.action_ids=actions AND previous.expires_at IS NOT DISTINCT FROM _expires_at AND previous.active=_active
   AND previous.max_scope=_max_scope AND previous.recipient_mode=_recipient_mode AND previous.recipient_user_ids=recipients THEN
  RETURN jsonb_build_object('changed',false,'delegation',to_jsonb(previous));
 END IF;
 INSERT INTO private.authorization_delegations(company_id,delegate_user_id,granted_by,action_ids,expires_at,active,revision,max_scope,recipient_mode,recipient_user_ids)
 VALUES(_company,_delegate,actor,actions,_expires_at,_active,coalesce(previous.revision,0)+1,_max_scope,_recipient_mode,recipients)
 ON CONFLICT(company_id,delegate_user_id) DO UPDATE SET granted_by=excluded.granted_by,action_ids=excluded.action_ids,
  expires_at=excluded.expires_at,active=excluded.active,revision=excluded.revision,updated_at=now(),
  max_scope=excluded.max_scope,recipient_mode=excluded.recipient_mode,recipient_user_ids=excluded.recipient_user_ids
 RETURNING * INTO current_row;
 INSERT INTO public.authorization_permission_audit(company_id,actor_user_id,target_user_id,revision,changes)
 VALUES(_company,actor,_delegate,current_row.revision,jsonb_build_object('delegation',jsonb_build_object('before',to_jsonb(previous),'after',to_jsonb(current_row))));
 RETURN jsonb_build_object('changed',true,'delegation',to_jsonb(current_row));
END $function$;
REVOKE ALL ON FUNCTION public.authorization_save_delegation(uuid,uuid,bigint,text[],timestamptz,boolean,text,text,uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_save_delegation(uuid,uuid,bigint,text[],timestamptz,boolean,text,text,uuid[]) TO authenticated;

-- Delegated administration exposes neither account-security fields nor other
-- modules' policies. Sparse saves merge the hidden rules on the server.
CREATE OR REPLACE FUNCTION private.authorization_workspace_payload(_company uuid,_target uuid,_permissions jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE projected jsonb;management jsonb;ids text[];allowed_scopes jsonb:='{}'::jsonb;id text;scopes text[];
 admin boolean:=public.authorization_is_administrator(_company);delegate boolean;
BEGIN
 SELECT coalesce(jsonb_object_agg(key,value),'{}'::jsonb) INTO projected FROM jsonb_each(_permissions)
 WHERE key ~ '^can_[a-z_]+$' OR key IN ('action_permissions','action_permissions_revision','only_assigned','only_my_warehouse',
  'sola_lettura','permessi_dettagliati','visible_areas','pipeline_visibili','office_profile','magazzino_campo');
 delegate:=NOT admin AND private.authorization_can_manage_changes(_company,_target,'{}','{}');
 IF admin THEN
  FOR id IN SELECT a.action_id FROM private.authorization_actions a WHERE a.binding_ready LOOP
   SELECT coalesce(array_agg(scope ORDER BY array_position(a.scope_options,scope)),'{}'::text[]) INTO scopes
   FROM private.authorization_actions a CROSS JOIN LATERAL unnest(a.scope_options) scope
   WHERE a.action_id=id AND private.authorization_can_receive_action(_company,_target,id,scope);
   allowed_scopes:=allowed_scopes||jsonb_build_object(id,to_jsonb(scopes));
  END LOOP;
 END IF;
 IF delegate THEN
  SELECT d.action_ids INTO ids FROM private.authorization_delegations d WHERE d.company_id=_company AND d.delegate_user_id=auth.uid();
  FOREACH id IN ARRAY coalesce(ids,'{}'::text[]) LOOP
   SELECT coalesce(array_agg(scope ORDER BY array_position(a.scope_options,scope)),'{}'::text[]) INTO scopes
   FROM private.authorization_actions a CROSS JOIN LATERAL unnest(a.scope_options) scope
   WHERE a.action_id=id AND scope<>'legacy' AND private.authorization_can_manage_changes(_company,_target,'{}',jsonb_build_object(id,jsonb_build_object('decision','allow','scope',scope)))
    AND private.authorization_can_receive_action(_company,_target,id,scope);
   allowed_scopes:=allowed_scopes||jsonb_build_object(id,to_jsonb(scopes));
  END LOOP;
  projected:=jsonb_build_object('action_permissions_revision',coalesce(_permissions->'action_permissions_revision','0'::jsonb),
   'action_permissions',jsonb_build_object('version',1,'actions',coalesce((SELECT jsonb_object_agg(key,value)
    FROM jsonb_each(_permissions->'action_permissions'->'actions') WHERE key=ANY(ids)),'{}'::jsonb)));
 END IF;
 management:=jsonb_build_object('mode',CASE WHEN admin THEN 'administrator' WHEN delegate THEN 'delegate' ELSE 'viewer' END,
  'editable_actions',CASE WHEN admin THEN NULL ELSE to_jsonb(coalesce(ids,'{}'::text[])) END,
  'allowed_scopes',allowed_scopes,'target_is_administrator',private.authorization_target_is_administrator(_company,_target),
  'can_restore_inheritance',admin,'can_manage_areas',admin);
 RETURN jsonb_build_object('permissions',CASE WHEN _permissions IS NULL AND NOT delegate THEN NULL ELSE projected END,'management',management);
END $function$;
REVOKE ALL ON FUNCTION private.authorization_workspace_payload(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.authorization_organization_workspace(_company uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE all_people boolean;branch_nodes uuid[];people jsonb;delegations jsonb;manageable jsonb;
BEGIN
 IF auth.uid() IS NULL OR public.utente_bloccato() OR _company IS NULL
   OR NOT (private.authorization_target_in_company(_company,auth.uid()) OR public.authorization_is_administrator(_company)) THEN
  RAISE EXCEPTION 'Non puoi consultare l’organizzazione di questa azienda.' USING ERRCODE='42501';
 END IF;
 all_people:=public.authorization_is_administrator(_company) OR public.can_view_company_people(_company);
 IF NOT all_people AND NOT private.authorization_active_delegation(_company) THEN
  RAISE EXCEPTION 'Non puoi consultare l’organizzazione di questa azienda.' USING ERRCODE='42501';
 END IF;
 branch_nodes:=private.authorization_branch_nodes(_company,auth.uid());
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',h.id,'user_id',h.user_id,'nome',h.nome,'cognome',h.cognome,
  'responsabile_id',h.responsabile_id,'mansione',h.mansione,'reparto',h.reparto,'sede_id',h.sede_id)
  ORDER BY h.posizione_organigramma,h.cognome,h.nome,h.id),'[]'::jsonb) INTO people
 FROM public.hr_profili h WHERE h.company_id=_company AND h.attivo
 AND(all_people OR h.id=ANY(branch_nodes));
 SELECT coalesce(jsonb_agg(to_jsonb(d)),'[]'::jsonb) INTO delegations FROM private.authorization_delegations d
 WHERE d.company_id=_company AND(public.authorization_is_administrator(_company) OR d.delegate_user_id=auth.uid());
 SELECT coalesce(jsonb_agg(DISTINCT h.user_id),'[]'::jsonb) INTO manageable FROM public.hr_profili h
 WHERE h.company_id=_company AND h.attivo AND h.user_id IS NOT NULL AND private.authorization_target_in_company(_company,h.user_id)
  AND private.authorization_can_manage_changes(_company,h.user_id,'{}','{}');
 RETURN jsonb_build_object('company_id',_company,'people',people,'delegations',delegations,
  'can_manage_delegations',public.authorization_is_administrator(_company),'manageable_user_ids',manageable);
END $function$;
REVOKE ALL ON FUNCTION public.authorization_organization_workspace(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_organization_workspace(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.authorization_can_manage_team(_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
 SELECT auth.uid() IS NOT NULL AND NOT public.utente_bloccato()
 AND private.authorization_target_in_company(_company,auth.uid())
 AND NOT EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=auth.uid() AND s.company_id=_company AND s.sola_lettura)
 AND private.authorization_active_delegation(_company);
$function$;
REVOKE ALL ON FUNCTION public.authorization_can_manage_team(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_can_manage_team(uuid) TO authenticated;
COMMIT;
