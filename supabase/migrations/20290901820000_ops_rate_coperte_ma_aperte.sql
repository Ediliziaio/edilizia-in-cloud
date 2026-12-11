-- Rapporto del mattino: le aziende con rate dei fornitori pagate dalla banca ma ancora
-- «da pagare» (11/12/2026). Da `20290901800000` non dovrebbero più nascerne: se compaiono,
-- c'è una strada nuova che scrive lo stato senza passare dalle prove. Solo il service role.
CREATE OR REPLACE FUNCTION public.ops_rate_coperte_ma_aperte()
 RETURNS TABLE(azienda text, company_id uuid, rate bigint, importo numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select c.name, v.company_id, count(*), sum(v.importo)
    from private.v_rate_coperte_ma_aperte v
    join public.companies c on c.id = v.company_id
   group by c.name, v.company_id
   order by sum(v.importo) desc
$function$;

REVOKE ALL ON FUNCTION public.ops_rate_coperte_ma_aperte() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_rate_coperte_ma_aperte() TO service_role;
