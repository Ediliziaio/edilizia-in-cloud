-- Ripristino della dipendenza realmente mancante nella ricostruzione completa.
-- La RPC esiste nel progetto ufficiale ma la sua definizione non era nella storia:
-- outreach_accoda_iscrizioni falliva a fine INSERT e annullava iscrizioni/coda.
-- Definizione, owner e ACL canonici letti dal catalogo il 29/11/2026.
-- Una funzione già presente resta IDENTICA: nessuna sostituzione o allargamento ACL.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

do $ripristino$
begin
  if to_regprocedure('public.outreach_marca_in_sequenza(uuid[],uuid)') is null then
    execute $definizione$
CREATE OR REPLACE FUNCTION public.outreach_marca_in_sequenza(p_contact_ids uuid[], p_brand_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE n int;
BEGIN
  UPDATE outreach_prospect_contacts
     SET stato = 'in_sequence', brand_corrente = p_brand_id, updated_at = now()
   WHERE contact_id = ANY(p_contact_ids) AND stato IN ('new','locked');
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END; $function$
$definizione$;
    alter function public.outreach_marca_in_sequenza(uuid[],uuid) owner to postgres;
    revoke all on function public.outreach_marca_in_sequenza(uuid[],uuid) from public, anon;
    grant execute on function public.outreach_marca_in_sequenza(uuid[],uuid) to authenticated, service_role;
  end if;
end
$ripristino$;
