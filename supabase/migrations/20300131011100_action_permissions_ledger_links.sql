-- Finite metadata-only command for the existing PN links editor. Amount,
-- company, origin identities and source payment callbacks cannot be changed.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION public.authorization_ledger_links(p_id uuid,p_before jsonb,p_changes jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE row public.prima_nota_entries;company uuid;field text;new_order uuid;confirmed uuid;file_prefix text;
BEGIN
 IF auth.uid() IS NULL OR jsonb_typeof(p_before) IS DISTINCT FROM 'object' OR jsonb_typeof(p_changes) IS DISTINCT FROM 'object'
  OR p_changes='{}'::jsonb OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_changes) k WHERE k<>ALL(ARRAY['order_id','notes','attachment_url','attachment_name'])) THEN
  RAISE EXCEPTION 'Ledger metadata patch invalid' USING ERRCODE='22023';END IF;
 SELECT company_id INTO company FROM public.prima_nota_entries WHERE id=p_id;
 IF company IS NULL THEN RAISE EXCEPTION 'Ledger row unavailable' USING ERRCODE='42501';END IF;
 PERFORM public.authorization_ledger_write_check(company,'can_view_prima_nota.1');
 PERFORM public.authorization_ledger_write_check(company,'can_view_prima_nota.3');
 SELECT * INTO row FROM public.prima_nota_entries WHERE id=p_id AND company_id=company FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Ledger row unavailable' USING ERRCODE='42501';END IF;
 FOREACH field IN ARRAY ARRAY['order_id','notes','attachment_url'] LOOP
  IF p_changes?field OR(field='attachment_url' AND p_changes?'attachment_name') THEN
   IF NOT(p_before?field) OR to_jsonb(row)->field IS DISTINCT FROM p_before->field THEN
    RAISE EXCEPTION 'Ledger metadata changed' USING ERRCODE='PT409';END IF;
  END IF;
 END LOOP;
 IF p_changes?'order_id' THEN
  new_order:=nullif(p_changes->>'order_id','')::uuid;
  IF new_order IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=new_order AND o.company_id=company AND o.deleted_at IS NULL) THEN
   RAISE EXCEPTION 'Ledger target source unavailable' USING ERRCODE='42501';END IF;
 END IF;
 IF length(coalesce(p_changes->>'notes',''))>2000 OR length(coalesce(p_changes->>'attachment_name',''))>255 THEN
  RAISE EXCEPTION 'Ledger metadata exceeds limit' USING ERRCODE='22023';END IF;
 IF p_changes?'attachment_url' AND p_changes->>'attachment_url' IS NOT NULL THEN
  file_prefix:='prima-nota-attachments/'||company::text||'/';
  IF left(p_changes->>'attachment_url',length(file_prefix))<>file_prefix
    OR length(p_changes->>'attachment_url')>2048 OR p_changes->>'attachment_url' LIKE '%/../%' THEN
   RAISE EXCEPTION 'Ledger attachment unavailable' USING ERRCODE='42501';END IF;
 END IF;
 UPDATE public.prima_nota_entries SET
  order_id=CASE WHEN p_changes?'order_id' THEN new_order ELSE row.order_id END,
  notes=CASE WHEN p_changes?'notes' THEN p_changes->>'notes' ELSE row.notes END,
  attachment_url=CASE WHEN p_changes?'attachment_url' THEN p_changes->>'attachment_url' ELSE row.attachment_url END,
  attachment_name=CASE WHEN p_changes?'attachment_name' THEN p_changes->>'attachment_name' ELSE row.attachment_name END,
  updated_at=clock_timestamp()
 WHERE id=p_id AND company_id=company RETURNING id INTO confirmed;
 IF confirmed IS NULL THEN RAISE EXCEPTION 'Ledger metadata source denied' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('id',confirmed,'company_id',company,'saved',true);
END $fn$;
GRANT CREATE ON SCHEMA public TO eic_ledger_executor;
ALTER FUNCTION public.authorization_ledger_links(uuid,jsonb,jsonb) OWNER TO eic_ledger_executor;
REVOKE CREATE ON SCHEMA public FROM eic_ledger_executor;
REVOKE ALL ON FUNCTION public.authorization_ledger_links(uuid,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_ledger_links(uuid,jsonb,jsonb) TO authenticated;
COMMIT;
