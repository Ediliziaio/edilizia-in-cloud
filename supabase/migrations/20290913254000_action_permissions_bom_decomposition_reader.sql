-- Standalone approval reads the native company library through a finite
-- technical projection. It adds no authority to read a component's price.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION public.authorization_bom_component_native_read(_context jsonb,_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
 SELECT coalesce(_context->'companies'->_company::text->'policy'->'can_validate_bom.5'->>'decision','inherit')<>'allow'
 OR coalesce((_context->'companies'->_company::text->>'costs_source')::boolean,false)
$fn$;
REVOKE ALL ON FUNCTION public.authorization_bom_component_native_read(jsonb,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_bom_component_native_read(jsonb,uuid) TO authenticated,service_role;
CREATE POLICY authorization_bom_component_prices ON public.scomposizioni_voce_componenti AS RESTRICTIVE FOR SELECT TO authenticated
 USING(public.authorization_bom_component_native_read((SELECT public.authorization_bom_read_context()),company_id));

CREATE FUNCTION public.authorization_bom_decompositions(_company uuid)
RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();context jsonb;costs boolean;
BEGIN
 IF actor IS NULL OR NOT public.materiali_utente_in_azienda(_company) OR public.utente_bloccato() THEN
  RAISE EXCEPTION 'Libreria materiali non disponibile.' USING ERRCODE='42501';END IF;
 context:=private.authorization_bom_context(actor,_company);
 IF context->'companies'->_company::text->'policy'->'can_validate_bom.5'->>'decision' IS DISTINCT FROM 'allow'
 OR NOT private.authorization_bom_allowed(context,_company,'can_validate_bom.5') THEN
  RAISE EXCEPTION 'Consultazione della proposta non autorizzata.' USING ERRCODE='42501';END IF;
 costs:=coalesce((context->'companies'->_company::text->>'costs_source')::boolean,false);
 RETURN QUERY SELECT to_jsonb(s)||jsonb_build_object('componenti',coalesce((
  SELECT jsonb_agg(to_jsonb(c)||jsonb_build_object('prezzo_unitario',CASE WHEN costs THEN c.prezzo_unitario ELSE NULL END) ORDER BY c.ordine,c.id)
  FROM public.scomposizioni_voce_componenti c WHERE c.scomposizione_id=s.id AND c.company_id=_company),'[]'::jsonb))
 FROM public.scomposizioni_voce s WHERE s.company_id=_company ORDER BY s.nome,s.id;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_bom_decompositions(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_bom_decompositions(uuid) TO authenticated;
COMMIT;
