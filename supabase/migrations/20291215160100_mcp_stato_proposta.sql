-- L'edge ricontrolla i permessi correnti prima di restituire lo stato.
-- Nessun testo di rifiuto, argomento libero, risultato o dato dell'approvatore.
create or replace function public.mcp_stato_proposta(p_id uuid,p_grant uuid,p_actor uuid,p_company uuid,p_ambito text)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'strumento',a.tool_name,'stato',a.stato,'scadenza',a.scadenza,'decisa_il',a.decisa_il,'completata_il',a.completata_il,
    'destinazione',jsonb_strip_nulls(jsonb_build_object(
      'tipo',a.args->>'tipo','metrica',a.args->>'metrica','commessa',a.args->>'commessa',
      'preventivo',a.args->>'preventivo','importo',a.args->>'importo','value',a.args->>'value'
    )))
  from private.agente_azioni_in_attesa a
  join public.mcp_oauth_grants g on g.id=a.principal_id and g.user_id=a.actor_id and g.ambito=a.ambito
    and g.company_id is not distinct from a.company_id and g.revoked_at is null
  where a.kind='oauth' and a.id=p_id and a.principal_id=p_grant and a.actor_id=p_actor
    and a.company_id is not distinct from p_company and a.ambito=p_ambito
$$;
revoke all on function public.mcp_stato_proposta(uuid,uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.mcp_stato_proposta(uuid,uuid,uuid,uuid,text) to service_role;
notify pgrst,'reload schema';
