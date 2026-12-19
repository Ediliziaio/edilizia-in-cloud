-- Il collegamento può ricalcolare il valore commerciale tramite i trigger del gestionale.
-- La sessione conserva le proprie policy RLS, anche nelle letture con blocco.
create or replace function public.mcp_collega_opportunita(
 p_company uuid, p_modulo text, p_modello text, p_progetto uuid, p_versione timestamptz,
 p_opportunita uuid, p_versione_crm timestamptz, p_contatto uuid
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
 pref text := case p_modulo when 'bagni' then 'bgn' when 'tetti' then 'tet'
   when 'ristrutturazione' then 'rst' when 'serramenti' then 'sr'
   when 'climatizzazione' then 'clm' when 'elettrico' then 'ele' when 'pavimenti' then 'pav'
   when 'piscine' then 'pis' when 'termoidraulico' then 'idr' when 'fotovoltaico' then 'fv' end;
 col text := case when pref='fv' then 'opportunita_crm_id' else 'opportunita_id' end;
 contatto record;
 esito uuid;
begin
 if auth.uid() is null or p_company is null or p_company is distinct from public.get_effective_company_id()
    or pref is null or public.utente_sola_lettura(p_company) is not false
    or exists(select from public.staff_permissions where company_id=p_company and user_id=auth.uid()
        and (only_assigned or sola_lettura or can_view_order_amounts is false))
    or exists(select from unnest(array['can_view_preventivi','can_edit_preventivi','can_view_marketing_contacts',
        'can_view_marketing_opportunities','can_edit_marketing_opportunities']) k
        where public.has_permission_for_company(auth.uid(),k,p_company) is not true)
    or exists(select from unnest(array['preventivi_crm','crm_modulo','modulo_'||p_modulo||'_attivo']) k
        where not exists(select from public.resolve_company_feature(p_company,k) f where f.access_level='enabled'))
 then raise exception 'Collegamento non autorizzato' using errcode='42501'; end if;

 select c.email, lower(trim(concat_ws(' ',c.first_name,c.last_name))) as nome,
        lower(trim(c.company_name)) as azienda into contatto
 from public.marketing_opportunities o join public.marketing_contacts c
   on c.id=o.contact_id and c.company_id=o.company_id
 where o.company_id=p_company and o.id=p_opportunita and o.updated_at=p_versione_crm
   and c.id=p_contatto and c.deleted_at is null and o.deleted_at is null
 for update of o for share of c;
 if not found then raise exception 'Trattativa o contatto cambiati o non disponibili'; end if;

 execute format($link$
   update public.%I p set %I=$1, updated_at=clock_timestamp()
   where p.id=$2 and p.company_id=$3 and p.updated_at=$4 and p.stato='bozza'
     and p.%I is null and %s and p.modello_snapshot->>'modelId'=$5
     and p.modello_snapshot->>'companyId'=$3::text
     and (p.cliente_id is null or p.cliente_id=$6)
     and (nullif(trim(p.cliente_email),'') is null or lower(trim(p.cliente_email))=lower(trim($7)))
     and (p.cliente_id=$6 or nullif(lower(trim(concat_ws(' ',p.cliente_nome,
          nullif(to_jsonb(p)->>'cliente_cognome','')))),'') in ($8,$9)
          or nullif(lower(trim(to_jsonb(p)->>'cliente_ragione_sociale')),'')=$9)
   returning p.id
 $link$,pref||'_progetti',col,col,case when pref='fv' then 'p.annullato=false' else 'p.deleted_at is null' end)
 into esito using p_opportunita,p_progetto,p_company,p_versione,p_modello,p_contatto,
   contatto.email,contatto.nome,contatto.azienda;
 if esito is null then raise exception 'Bozza modificata, già collegata o cliente non corrispondente'; end if;
 return esito;
end $$;
revoke all on function public.mcp_collega_opportunita(uuid,text,text,uuid,timestamptz,uuid,timestamptz,uuid) from public,anon;
grant execute on function public.mcp_collega_opportunita(uuid,text,text,uuid,timestamptz,uuid,timestamptz,uuid) to authenticated;
