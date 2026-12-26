-- Created with the Supabase CLI and sequenced after the candidate state fence.
-- Atomic list edits only: no new authority, source exception, Storage policy,
-- upload permission or field-binding readiness. Native RLS and every UPDATE
-- trigger execute as the actual authenticated caller.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE OR REPLACE FUNCTION public.authorization_field_photo_command(
 _id uuid,_add text[] DEFAULT '{}'::text[],_remove text[] DEFAULT '{}'::text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $function$
DECLARE current_photos jsonb;before_urls text[];after_urls text[];confirmed uuid;added integer;removed integer;
BEGIN
 IF auth.uid() IS NULL OR public.utente_bloccato() THEN RAISE EXCEPTION 'Identità non verificata.' USING ERRCODE='42501';END IF;
 IF coalesce(array_ndims(_add),1)<>1 OR coalesce(array_ndims(_remove),1)<>1 THEN
  RAISE EXCEPTION 'Modifica delle foto non valida.' USING ERRCODE='22023';END IF;
 IF _id IS NULL OR _add IS NULL OR _remove IS NULL
  OR array_position(_add,NULL) IS NOT NULL OR array_position(_remove,NULL) IS NOT NULL
  OR ''=ANY(_add) OR ''=ANY(_remove) OR _add&&_remove THEN
  RAISE EXCEPTION 'Modifica delle foto non valida.' USING ERRCODE='22023';END IF;
 SELECT f.foto_urls INTO current_photos FROM public.order_work_phases f WHERE f.id=_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Non puoi aggiornare le foto di questa fase.' USING ERRCODE='42501';END IF;
 -- Same normalization as the existing client: only strings in a JSON array.
 SELECT coalesce(array_agg(e.value#>>'{}' ORDER BY e.position),'{}'::text[]) INTO before_urls
 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(current_photos)='array' THEN current_photos ELSE '[]'::jsonb END)
 WITH ORDINALITY AS e(value,position) WHERE jsonb_typeof(e.value)='string';
 SELECT coalesce(array_agg(x.url ORDER BY x.position),'{}'::text[]) INTO after_urls FROM(
  SELECT e.url,e.position FROM unnest(before_urls) WITH ORDINALITY e(url,position) WHERE NOT(e.url=ANY(_remove))
  UNION ALL
  SELECT e.url,cardinality(before_urls)+min(e.position) FROM unnest(_add) WITH ORDINALITY e(url,position)
   WHERE NOT(e.url=ANY(before_urls)) GROUP BY e.url
 )x;
 SELECT count(*)::integer INTO added FROM unnest(after_urls) e(url) WHERE NOT(e.url=ANY(before_urls));
 SELECT count(*)::integer INTO removed FROM unnest(before_urls) e(url) WHERE e.url=ANY(_remove);
 -- Even a repeated operation traverses the actual native mutation guards.
 UPDATE public.order_work_phases f SET foto_urls=to_jsonb(after_urls) WHERE f.id=_id RETURNING f.id INTO confirmed;
 IF confirmed IS DISTINCT FROM _id THEN RAISE EXCEPTION 'Non puoi aggiornare le foto di questa fase.' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('id',confirmed,'added',added,'removed',removed,'photo_count',cardinality(after_urls));
END;
$function$;
REVOKE ALL ON FUNCTION public.authorization_field_photo_command(uuid,text[],text[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_field_photo_command(uuid,text[],text[]) TO authenticated;
COMMIT;
