-- Persone attive senza un costo orario, da compilare in fila nel Personale (14/12/2026).
--
-- Senza costo (né scritto né calcolabile da lordo e ore) le ore di una persona sulle commesse
-- restano senza costo, e per accorgersene bisognava aprire ogni scheda. La lettura sta nel
-- database perché la definizione di «ha un costo» è private.costo_orario_da_scheda, e perché
-- chi ha il permesso Personale non ha per forza quello di leggere public.employees: dal browser
-- vedrebbe zero righe e tutti risulterebbero senza costo.
--
-- Permessi: gli stessi di personale_costo, con anche il diritto sui costi
-- (office_company_rights ->> 'personal' = Costi e Personale). Il salvataggio resta
-- personale_salva_costo, una persona alla volta. Sola lettura: nessun dato toccato.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION public.personale_senza_costo(p_company_id uuid)
RETURNS TABLE (profilo_id uuid, nome text, cognome text, mansione text, stipendio_lordo numeric, ore_mese integer)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
begin
  if auth.uid() is null
     or not public.puo_vedere_persone(p_company_id)
     or (private.office_company_rights(p_company_id)->>'personal')::boolean is not true then
    raise exception using errcode = '42501', message = 'Non puoi vedere i costi delle persone.';
  end if;

  return query
    select h.id, h.nome::text, h.cognome::text, h.mansione::text, e.gross_salary::numeric, e.monthly_hours::integer
      from public.hr_profili h
      left join public.employees e on e.id = h.employee_id and e.company_id = h.company_id
     where h.company_id = p_company_id
       and h.attivo
       and (e.id is null or coalesce(private.costo_orario_da_scheda(e), 0) <= 0)
     order by h.cognome, h.nome, h.id;
end;
$function$;

REVOKE ALL ON FUNCTION public.personale_senza_costo(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.personale_senza_costo(uuid) TO authenticated;
