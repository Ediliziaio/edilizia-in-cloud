-- Tre letture lente misurate il 29/12/2026. Nessuna regola di accesso cambia e nessun dato viene scritto.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

-- 1. Backup da comprimere, ogni 5 minuti: 3,2 secondi. L'espressione sul nome (0,05 ms l'una) si provava su tutti i
--    230.000 file di ogni cartella, quasi tutti già compressi. Prima si tiene il tipo giusto (2.700 file), poi il nome.
CREATE OR REPLACE FUNCTION public.admin_backup_da_comprimere(p_byte_massimi bigint, p_azienda uuid DEFAULT NULL::uuid)
 RETURNS TABLE(percorso text, peso bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with non_compressi as materialized (
    select o.name, (o.metadata->>'size')::bigint as peso, o.created_at
      from storage.objects o
     where o.bucket_id = 'company-exports'
       and o.metadata->>'mimetype' = 'application/json'
  ), candidati as (
    select o.name, o.peso, o.created_at
      from non_compressi o
     where o.created_at < now() - interval '1 hour'
       and o.peso <= 31457280
       and (p_azienda is null or split_part(o.name, '/', 1) = p_azienda::text)
       and o.name ~ '^[0-9a-f-]{36}/\d{4}-\d{2}-\d{2}(-backup\.json|(-\d{9}-[0-9a-f-]{36})?/[^/]+/\d+(-[0-9a-f-]{36})?\.json)$'
     order by o.created_at, o.name
     limit 500
  ), progressivi as (
    select c.*, sum(c.peso) over (order by c.created_at, c.name) as somma from candidati c
  )
  select p.name, p.peso
    from progressivi p
   where p.somma - p.peso < greatest(p_byte_massimi, 1)
   order by p.created_at, p.name;
$function$;

-- 2. Le rate incassate da una fattura: 1,5 secondi per una riga. Nella vista protetta il documento è una colonna
--    calcolata (vuota per chi non vede gli importi), quindi il filtro si valutava dopo i permessi di TUTTE le rate.
--    Una funzione interna trova gli id, poi la vista decide come prima chi li vede.
CREATE OR REPLACE FUNCTION private.rate_candidate_della_fattura(p_documento uuid)
 RETURNS uuid[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(array_agg(i.id), '{}') from public.order_installments i where i.documento_fiscale_id = p_documento;
$function$;

CREATE OR REPLACE FUNCTION public.rate_della_fattura(p_documento uuid)
 RETURNS SETOF uuid
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare v_ids uuid[] := private.rate_candidate_della_fattura(p_documento);
begin
  if cardinality(v_ids) = 0 then return; end if;
  return query select v.id from public.order_installments_visibili v
    where v.id = any(v_ids) and v.documento_fiscale_id = p_documento;
end $function$;

-- 3. «Esiste già un contatto con questa email?», a ogni apertura di un'opportunità: 1,3 secondi con 26.000 contatti.
--    Stesso motivo: un ILIKE sotto le regole di accesso si valuta per ultimo, su ogni contatto.
CREATE OR REPLACE FUNCTION private.contatti_candidati_per_email(p_company uuid, p_email text)
 RETURNS uuid[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if coalesce(p_email, '') = '' then return '{}'; end if;
  return coalesce((select array_agg(c.id) from public.marketing_contacts c
    where c.company_id = p_company and lower(c.email) = lower(p_email) and c.deleted_at is null), '{}');
end $function$;

CREATE OR REPLACE FUNCTION public.contatti_con_email(p_company_id uuid, p_email text, p_escludi uuid DEFAULT NULL)
 RETURNS SETOF uuid
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare v_ids uuid[] := private.contatti_candidati_per_email(p_company_id, p_email);
begin
  if cardinality(v_ids) = 0 then return; end if;
  return query select c.id from public.marketing_contacts c
    where c.id = any(v_ids) and c.company_id = p_company_id and c.deleted_at is null
      and (p_escludi is null or c.id <> p_escludi)
    limit 2;
end $function$;

-- Le funzioni interne danno solo id a chi le chiama dal database: lo schema private non è esposto dall'API.
REVOKE ALL ON FUNCTION private.rate_candidate_della_fattura(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.contatti_candidati_per_email(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rate_della_fattura(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.contatti_con_email(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.rate_candidate_della_fattura(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.contatti_candidati_per_email(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rate_della_fattura(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.contatti_con_email(uuid, text, uuid) TO authenticated;
