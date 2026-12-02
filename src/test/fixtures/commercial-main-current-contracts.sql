-- Compact legacy contracts required by the concurrent current-main CRM fixes.
-- No company rows. Preserve the native HR predicates/views when already loaded.
-- The complete financial/POS schema is intentionally verified by CI's separate
-- historical replay, not reconstructed or claimed by this selected fixture.
DO $contracts$
BEGIN
 IF to_regprocedure('public.utente_bloccato()') IS NULL THEN
  EXECUTE $sql$CREATE FUNCTION public.utente_bloccato() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS 'SELECT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND coalesce(is_blocked,false))'$sql$;
 END IF;
 IF to_regprocedure('public.utente_e_cliente_esterno()') IS NULL THEN
  -- Same native role predicate; text comparison accommodates the reduced enum.
  EXECUTE $sql$CREATE FUNCTION public.utente_e_cliente_esterno() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS 'SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role::text=''customer'') AND NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role::text<>''customer'')'$sql$;
 END IF;
 IF to_regprocedure('public.utente_sola_lettura(uuid)') IS NULL THEN
  EXECUTE $sql$CREATE FUNCTION public.utente_sola_lettura(p_company_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS 'SELECT EXISTS(SELECT 1 FROM public.staff_permissions WHERE user_id=auth.uid() AND company_id=p_company_id AND sola_lettura) AND NOT(p_company_id=ANY(public.aziende_con_permesso(''__solo_amministratori__'')))'$sql$;
 END IF;
 IF to_regprocedure('public.e_amministratore_di(uuid)') IS NULL THEN
  EXECUTE $sql$CREATE FUNCTION public.e_amministratore_di(p_company_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS 'SELECT p_company_id=ANY(public.aziende_con_permesso(''__solo_amministratori__''))'$sql$;
 END IF;
END $contracts$;

-- Native office_visible_order builder (20290314000002): retain the actual
-- pre-existing non-office row policy predicates instead of granting all rows.
DO $visibility$
DECLARE predicate text;previous_path text:=current_setting('search_path');
BEGIN
 IF to_regprocedure('private.office_visible_order(uuid)') IS NULL THEN
  -- Match the native builder's empty path: pg_get_expr must qualify every
  -- policy dependency for the resulting empty-search-path function.
  PERFORM set_config('search_path','',true);
  SELECT '('||coalesce(string_agg('('||coalesce(pg_get_expr(polqual,polrelid),'true')||')',' OR ') FILTER(WHERE polpermissive),'false')||') AND ('||coalesce(string_agg('('||coalesce(pg_get_expr(polqual,polrelid),'true')||')',' AND ') FILTER(WHERE NOT polpermissive),'true')||')'
   INTO predicate FROM pg_policy WHERE polrelid='public.orders'::regclass AND polcmd IN('r','*') AND polname NOT LIKE 'office_%' AND(0=ANY(polroles) OR 'authenticated'::regrole::oid=ANY(polroles));
  EXECUTE format($sql$CREATE FUNCTION private.office_visible_order(p_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $body$SELECT EXISTS(SELECT 1 FROM public.orders AS orders WHERE orders.id=p_id AND auth.uid() IS NOT NULL AND (%s))$body$$sql$,predicate);
  PERFORM set_config('search_path',previous_path,true);
 END IF;
 IF to_regprocedure('private.office_order_rights(uuid)') IS NULL THEN
  EXECUTE $sql$CREATE FUNCTION private.office_order_rights(p_order uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS 'SELECT coalesce(private.office_company_rights(o.company_id),''{}''::jsonb) FROM public.orders o WHERE o.id=p_order AND private.office_visible_order(o.id)'$sql$;
 END IF;
END $visibility$;

ALTER TABLE public.order_attachments ADD COLUMN IF NOT EXISTS access_scope text NOT NULL DEFAULT 'riservato',ADD COLUMN IF NOT EXISTS visible_to_customer boolean DEFAULT false;
DO $attachment$
BEGIN
 IF to_regprocedure('private.office_attachment_allowed(uuid,text)') IS NULL THEN
  EXECUTE $sql$CREATE FUNCTION private.office_attachment_allowed(p_order uuid,p_scope text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $body$
   SELECT coalesce(private.office_visible_order(p_order) AND CASE p_scope
    WHEN 'operativo' THEN true
    WHEN 'vendita' THEN coalesce((private.office_order_rights(p_order)->>'amounts')::boolean,false)
    WHEN 'costi' THEN coalesce((private.office_order_rights(p_order)->>'costs')::boolean,false)
    WHEN 'personale' THEN coalesce((private.office_order_rights(p_order)->>'personal')::boolean,false)
    WHEN 'riservato' THEN public.e_amministratore_di((SELECT company_id FROM public.orders WHERE id=p_order)) OR public.has_role(auth.uid(),'super_admin'::public.app_role)
    ELSE false END,false)
  $body$$sql$;
 END IF;
 IF to_regprocedure('private.office_attachment_file_allowed(text,text)') IS NULL THEN
  EXECUTE $sql$CREATE FUNCTION private.office_attachment_file_allowed(p_bucket text,p_path text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $body$
   SELECT auth.uid() IS NOT NULL AND NOT public.utente_bloccato() AND EXISTS(SELECT 1 FROM public.order_attachments a WHERE(a.file_url=CASE WHEN p_bucket='order-variation-documents' THEN p_bucket||'/'||p_path ELSE p_path END OR(p_bucket='order-attachments' AND a.thumb_path=p_path)) AND private.office_attachment_allowed(a.order_id,a.access_scope) AND(NOT public.utente_e_cliente_esterno() OR a.visible_to_customer))
   AND NOT EXISTS(SELECT 1 FROM public.order_attachments a WHERE(a.file_url=CASE WHEN p_bucket='order-variation-documents' THEN p_bucket||'/'||p_path ELSE p_path END OR(p_bucket='order-attachments' AND a.thumb_path=p_path)) AND(NOT private.office_attachment_allowed(a.order_id,a.access_scope) OR(public.utente_e_cliente_esterno() AND NOT a.visible_to_customer)))
  $body$$sql$;
 END IF;
 IF to_regprocedure('private.campo_documento_leggibile(text)') IS NULL THEN
  -- QR/field-document assignments are outside this compact fixture. They are
  -- denied, never substituted with an allow-all authorization fallback.
  EXECUTE $sql$CREATE FUNCTION private.campo_documento_leggibile(text) RETURNS boolean LANGUAGE sql STABLE AS 'SELECT false'$sql$;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid='storage.objects'::regclass AND polname='office_attachment_file_read') THEN
  EXECUTE 'CREATE POLICY office_attachment_file_read ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated USING(bucket_id NOT IN(''order-attachments'',''order-variation-documents'') OR private.office_attachment_file_allowed(bucket_id,name))';
 END IF;
END $attachment$;
REVOKE ALL ON FUNCTION public.utente_bloccato(),public.utente_e_cliente_esterno(),public.utente_sola_lettura(uuid),public.e_amministratore_di(uuid),private.office_visible_order(uuid),private.office_order_rights(uuid),private.office_attachment_allowed(uuid,text),private.office_attachment_file_allowed(text,text),private.campo_documento_leggibile(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.utente_bloccato(),public.utente_e_cliente_esterno(),public.utente_sola_lettura(uuid),public.e_amministratore_di(uuid),private.office_visible_order(uuid),private.office_order_rights(uuid),private.office_attachment_allowed(uuid,text),private.office_attachment_file_allowed(text,text),private.campo_documento_leggibile(text) TO authenticated,service_role;

-- Native public-booking transport contracts; no synthetic busy periods.
CREATE TABLE IF NOT EXISTS public.google_calendar_busy_slots(user_id uuid,start_at timestamptz,end_at timestamptz,is_all_day boolean);
CREATE TABLE IF NOT EXISTS public.apple_calendar_busy_slots(user_id uuid,start_at timestamptz,end_at timestamptz,is_all_day boolean);
CREATE TABLE IF NOT EXISTS public.outlook_calendar_events(user_id uuid,start_time timestamptz,end_time timestamptz,is_all_day boolean,is_cancelled boolean,show_as text);
DO $views$
BEGIN
 IF to_regclass('public.campo_rapportini_visibili') IS NULL THEN
  -- This fixture has no field reports; preserve the real HR view when present.
  EXECUTE 'CREATE VIEW public.campo_rapportini_visibili AS SELECT NULL::uuid AS id WHERE false';
 END IF;
 IF to_regclass('public.public_appointment_slots') IS NULL THEN
  EXECUTE $sql$CREATE VIEW public.public_appointment_slots AS SELECT id,appointment_date,appointment_time,appointment_end_time,is_blocked_slot,calendar_id,company_id FROM public.appointments WHERE calendar_id IS NOT NULL AND coalesce(status,'') NOT IN('annullato','cancelled') AND EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.id=appointments.calendar_id AND c.booking_slug IS NOT NULL AND c.is_active)$sql$;
 END IF;
 IF to_regclass('public.public_calendar_owner_prefs') IS NULL THEN
  EXECUTE 'CREATE VIEW public.public_calendar_owner_prefs AS SELECT p.user_id,bool_or(coalesce(p.block_busy_slots,true)) AS block_busy_slots FROM public.user_calendar_preferences p WHERE p.user_id IN(SELECT owner_id FROM public.marketing_calendars WHERE owner_id IS NOT NULL AND booking_slug IS NOT NULL AND is_active) GROUP BY p.user_id';
 END IF;
 IF to_regclass('public.public_calendar_busy_slots') IS NULL THEN
  EXECUTE 'CREATE VIEW public.public_calendar_busy_slots AS SELECT provider,user_id,start_at,end_at,false AS is_all_day FROM public.unified_calendar_busy_slots';
 END IF;
END $views$;
DO $campaigns$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['meta_campaigns','email_campaigns','sms_campaigns','google_ads_campaigns','ai_campaigns_v2','internal_outbound_campaigns'] LOOP
  IF to_regclass('public.'||t) IS NULL THEN EXECUTE format('CREATE TABLE public.%I(id uuid PRIMARY KEY,company_id uuid)',t);END IF;
 END LOOP;
END $campaigns$;
