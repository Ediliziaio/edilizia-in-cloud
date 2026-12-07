-- Correct first classifications; preserve the legacy rule for existing postings.
-- Historical corrections are applied only from a separately reviewed manifest.
BEGIN;
SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='60s';
DO $preflight$
DECLARE p pg_proc;
BEGIN
 IF (SELECT md5(prosrc)FROM pg_proc WHERE oid='public.contabilita_conto_da_categoria(text)'::regprocedure)<>'9b3d7f0973ee4e7f8d75b088e6a0a9fe' THEN RAISE EXCEPTION 'EIC_CATEGORY_CONTRACT legacy mapper changed';END IF;
 SELECT * INTO p FROM pg_proc WHERE oid=to_regprocedure('private.contabilita_categoria_verificata(text,boolean)');
 IF FOUND AND(md5(p.prosrc)<>'1a3d3d315121a92921574be394c9aa6c' OR p.prosecdef OR p.provolatile<>'i' OR p.prorettype<>'text'::regtype OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[])THEN RAISE EXCEPTION 'EIC_CATEGORY_CONTRACT existing helper';END IF;
END $preflight$;
CREATE OR REPLACE FUNCTION private.contabilita_categoria_verificata(p_categoria text,p_storico boolean)
RETURNS text LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $helper$
 SELECT CASE
  WHEN p_storico IS NOT FALSE THEN public.contabilita_conto_da_categoria(p_categoria)
  WHEN lower(btrim(coalesce(p_categoria,''))) IN ('manutenzione','manutenzioni','professionista','professionisti') THEN '30.03'
  WHEN lower(btrim(coalesce(p_categoria,''))) IN ('pedaggi','telepass') THEN '30.13'
  ELSE public.contabilita_conto_da_categoria(p_categoria)
 END;
$helper$;
REVOKE ALL ON FUNCTION private.contabilita_categoria_verificata(text,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.contabilita_categoria_verificata(text,boolean) TO authenticated,service_role;
DO $patch$
DECLARE spec record;p pg_proc;before_meta jsonb;after_meta jsonb;body text;ddl text;dispatcher text[];
BEGIN
 SELECT regexp_match(prosrc,'public.commercial_guard_rpc_([0-9]+)')INTO dispatcher FROM pg_proc WHERE oid=to_regprocedure('public.contabilita_genera_da_documenti(uuid,integer,uuid)');
 IF dispatcher IS NULL THEN RAISE EXCEPTION 'EIC_CATEGORY_CONTRACT missing dispatcher';END IF;
 FOR spec IN SELECT *FROM(VALUES
 (format('private.commercial_raw_rpc_%s(uuid,integer,uuid)',dispatcher[1]),'062837b23954bead4acf03fde329d9be','176e1f91e5a6a31837d6e476d3ab47b0',$anchor$public.contabilita_conto_da_categoria(v_cat)$anchor$,$replacement$CASE WHEN lower(btrim(coalesce(v_cat,''))) IN ('manutenzione','manutenzioni','professionista','professionisti','pedaggi','telepass') THEN private.contabilita_categoria_verificata(v_cat,EXISTS(SELECT 1 FROM public.contabilita_scritture legacy WHERE legacy.company_id=p_company AND legacy.origine='fattura_ricevuta' AND legacy.origine_id=r.id AND legacy.storno_di IS NULL AND NOT EXISTS(SELECT 1 FROM public.contabilita_scritture reverse_entry WHERE reverse_entry.storno_di=legacy.id))) ELSE public.contabilita_conto_da_categoria(v_cat) END $replacement$,true),
 (format('private.commercial_rls_rpc_%s(uuid,integer,uuid)',dispatcher[1]),'062837b23954bead4acf03fde329d9be','176e1f91e5a6a31837d6e476d3ab47b0',$anchor$public.contabilita_conto_da_categoria(v_cat)$anchor$,$replacement$CASE WHEN lower(btrim(coalesce(v_cat,''))) IN ('manutenzione','manutenzioni','professionista','professionisti','pedaggi','telepass') THEN private.contabilita_categoria_verificata(v_cat,EXISTS(SELECT 1 FROM public.contabilita_scritture legacy WHERE legacy.company_id=p_company AND legacy.origine='fattura_ricevuta' AND legacy.origine_id=r.id AND legacy.storno_di IS NULL AND NOT EXISTS(SELECT 1 FROM public.contabilita_scritture reverse_entry WHERE reverse_entry.storno_di=legacy.id))) ELSE public.contabilita_conto_da_categoria(v_cat) END $replacement$,false),
 ('private.fattura_conto_generale_contesto(uuid,uuid,boolean)','16319006043c1995f982869a8ded224d','5daaf74dc0d83f765f7df9a00673593f',$anchor$public.contabilita_conto_da_categoria(cat)$anchor$,$replacement$CASE WHEN lower(btrim(coalesce(cat,''))) IN ('manutenzione','manutenzioni','professionista','professionisti','pedaggi','telepass') THEN private.contabilita_categoria_verificata(cat,EXISTS(SELECT 1 FROM public.contabilita_scritture legacy WHERE legacy.company_id=p_company AND legacy.origine='fattura_ricevuta' AND legacy.origine_id=p_fattura AND legacy.storno_di IS NULL AND NOT EXISTS(SELECT 1 FROM public.contabilita_scritture reverse_entry WHERE reverse_entry.storno_di=legacy.id))) ELSE public.contabilita_conto_da_categoria(cat) END $replacement$,true),
 ('private.fattura_conto_generale_genera(uuid,integer,uuid)','cab5acc1f6bb2d684d99139ac9a80765','be308d4d79d00cb328f2dcc202f5e42e',$anchor$public.contabilita_conto_da_categoria(v_cat)$anchor$,$replacement$CASE WHEN lower(btrim(coalesce(v_cat,''))) IN ('manutenzione','manutenzioni','professionista','professionisti','pedaggi','telepass') THEN private.contabilita_categoria_verificata(v_cat,EXISTS(SELECT 1 FROM public.contabilita_scritture legacy WHERE legacy.company_id=p_company AND legacy.origine='fattura_ricevuta' AND legacy.origine_id=r.id AND legacy.storno_di IS NULL AND NOT EXISTS(SELECT 1 FROM public.contabilita_scritture reverse_entry WHERE reverse_entry.storno_di=legacy.id))) ELSE public.contabilita_conto_da_categoria(v_cat) END $replacement$,true)
 )v(signature,old_hash,new_hash,anchor,replacement,definer)LOOP
  SELECT * INTO STRICT p FROM pg_proc WHERE oid=to_regprocedure(spec.signature);
  IF p.prosecdef IS DISTINCT FROM spec.definer THEN RAISE EXCEPTION 'EIC_CATEGORY_CONTRACT native attributes';END IF;
  IF md5(p.prosrc)=spec.new_hash THEN CONTINUE;END IF;
  IF md5(p.prosrc)<>spec.old_hash THEN RAISE EXCEPTION 'EIC_CATEGORY_CONTRACT unexpected source';END IF;
  before_meta:=to_jsonb(p)-'prosrc';body:=replace(p.prosrc,spec.anchor,spec.replacement);
  IF md5(body)<>spec.new_hash THEN RAISE EXCEPTION 'EIC_CATEGORY_CONTRACT patch mismatch';END IF;
  ddl:=pg_get_functiondef(p.oid);ddl:=replace(ddl,p.prosrc,body);EXECUTE ddl;
  SELECT to_jsonb(q)-'prosrc' INTO after_meta FROM pg_proc q WHERE q.oid=p.oid;
  IF before_meta IS DISTINCT FROM after_meta THEN RAISE EXCEPTION 'EIC_CATEGORY_CONTRACT metadata changed';END IF;
 END LOOP;
END $patch$;
NOTIFY pgrst,'reload schema';
COMMIT;
