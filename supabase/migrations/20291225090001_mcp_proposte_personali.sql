-- Elenco personale. Come mcp_stato_proposta, controllare nell'edge anche
-- i permessi correnti prima di mostrare lo stato. Nessun dato di altri client.
set local lock_timeout = '3s';
create or replace function public.mcp_proposte_personali(
  p_grant uuid, p_actor uuid, p_company uuid, p_ambito text, p_posizione integer
) returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(
    jsonb_build_object('id',r.id) || public.mcp_stato_proposta(r.id,p_grant,p_actor,p_company,p_ambito)
    order by r.creato_il desc,r.id
  ),'[]'::jsonb)
  from (
    select a.id,a.creato_il from private.agente_azioni_in_attesa a
    join public.mcp_oauth_grants g on g.id=a.principal_id and g.user_id=a.actor_id
      and g.company_id is not distinct from a.company_id and g.ambito=a.ambito and g.revoked_at is null
    where a.kind='oauth' and a.principal_id=p_grant and a.actor_id=p_actor
      and a.company_id is not distinct from p_company and a.ambito=p_ambito
    order by a.creato_il desc,a.id limit 21 offset greatest(p_posizione,0)
  ) r
$$;
revoke all on function public.mcp_proposte_personali(uuid,uuid,uuid,text,integer) from public,anon,authenticated;
grant execute on function public.mcp_proposte_personali(uuid,uuid,uuid,text,integer) to service_role;

-- La decisione rimane in agente_azione_decidi. Non sostituire le sue verifiche.
create or replace function private.mcp_separa_approvatore()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.stato = 'approvata' and old.stato is distinct from new.stato
    and (new.decisa_da is null or new.decisa_da = old.actor_id) then
    raise exception 'La proposta richiede un altro amministratore autorizzato.' using errcode='42501';
  end if;
  return new;
end $$;
revoke all on function private.mcp_separa_approvatore() from public,anon,authenticated;
drop trigger if exists mcp_separa_approvatore on private.agente_azioni_in_attesa;
create trigger mcp_separa_approvatore before update of stato on private.agente_azioni_in_attesa
for each row execute function private.mcp_separa_approvatore();
notify pgrst,'reload schema';
