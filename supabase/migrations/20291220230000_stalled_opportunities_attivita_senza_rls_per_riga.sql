-- get_stalled_opportunities: 13 s → pochi secondi su BeMade (23.000 opportunità aperte).
--
-- Il tempo se lo prendeva la regola di visibilità valutata riga per riga su
-- marketing_contact_activities (62.000 righe, ~6 s) solo per ricavarne «l'ultima
-- attività del contatto». Oltre gli 8 s del ruolo authenticated la chiamata
-- andava in 500 (08:37 del 19/12/2026).
--
-- Ora le opportunità si leggono come prima (con le regole dell'utente: chi vede
-- solo le proprie ne vede solo le proprie) e per i soli contatti di QUELLE
-- opportunità un helper definer legge la data dell'ultima attività — una sola
-- data per contatto, mai il contenuto delle attività.

create or replace function private.ultima_attivita_contatti(p_company_id uuid, p_contatti uuid[])
returns table (contact_id uuid, ultima timestamptz)
language plpgsql
stable
security definer
set search_path = public, pg_catalog
as $f$
begin
  perform public.assert_company_access(p_company_id);
  return query
    select a.contact_id, max(a.created_at)
      from public.marketing_contact_activities a
     where a.company_id = p_company_id
       and a.contact_id = any (p_contatti)
     group by a.contact_id;
end
$f$;

revoke all on function private.ultima_attivita_contatti(uuid, uuid[]) from public, anon;
grant execute on function private.ultima_attivita_contatti(uuid, uuid[]) to authenticated, service_role;

create or replace function public.get_stalled_opportunities(p_company_id uuid, p_pipeline_id uuid default null)
returns table(
  opportunity_id uuid, opportunity_name text, contact_name text, stage_name text,
  assigned_to uuid, last_activity_at timestamptz, days_stalled integer,
  stalled_threshold integer, value numeric, next_action text, next_action_date date
)
language plpgsql
stable
set search_path to 'public'
as $function$
begin
  perform public.assert_company_access(p_company_id);
  return query
  with o as (
    select mo.id, mo.name, mo.contact_id, mo.stage_id, mo.assigned_to, mo.value,
           mo.next_action, mo.next_action_date,
           greatest(mo.last_activity_at, mo.stage_changed_at, mo.created_at) as propria
      from public.marketing_opportunities mo
     where mo.company_id = p_company_id
       and mo.status = 'open'
       and mo.deleted_at is null
       and (p_pipeline_id is null or mo.pipeline_id = p_pipeline_id)
  ),
  ac as (
    select u.contact_id, u.ultima
      from private.ultima_attivita_contatti(
             p_company_id,
             array(select distinct o.contact_id from o where o.contact_id is not null)) u
  ),
  att as (
    select o.*, greatest(ac.ultima, o.propria) as ultima
      from o
      left join ac on ac.contact_id = o.contact_id
  )
  select att.id,
         att.name::text,
         btrim(concat_ws(' ', mc.first_name, mc.last_name))::text,
         s.name::text,
         att.assigned_to,
         att.ultima,
         floor(extract(epoch from (now() - att.ultima)) / 86400)::integer,
         coalesce(s.stalled_threshold_days, 14)::integer,
         att.value,
         nullif(btrim(att.next_action), '')::text,
         att.next_action_date
    from att
    join public.marketing_pipeline_stages s on s.id = att.stage_id
    left join public.marketing_contacts mc on mc.id = att.contact_id
   where floor(extract(epoch from (now() - att.ultima)) / 86400) >= coalesce(s.stalled_threshold_days, 14)
   order by 7 desc;
end;
$function$;
