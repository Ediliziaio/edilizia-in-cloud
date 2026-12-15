-- Un lavoro raggruppa ricevute esistenti, senza copiare prompt, token o risultati.
alter table public.mcp_tool_requests
  add column if not exists lavoro_id uuid,
  add column if not exists lavoro_attore uuid,
  add column if not exists lavoro_azienda uuid,
  add column if not exists lavoro_ambito text,
  add column if not exists lavoro_controlli jsonb;
create index if not exists mcp_passi_lavoro on public.mcp_tool_requests
  (principal_id,lavoro_id,created_at desc,receipt desc) where lavoro_id is not null;

-- Stessa transazione della prenotazione. Un'interruzione prima dell'esecuzione
-- lascia un passo da verificare, mai un invito a ripetere una scrittura.
create or replace function public.mcp_prenota_passo(
 p_kind text,p_id uuid,p_request_id uuid,p_fingerprint text,p_sensitive boolean,p_scope text,
 p_company_id uuid,p_actor_id uuid,p_tool_name text,p_destinatario text,
 p_lavoro uuid,p_ambito text,p_controlli jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare r jsonb;
begin
 if p_kind is distinct from 'oauth' or p_lavoro is null or p_scope is null or p_scope like '%:read'
 or not exists(select 1 from public.mcp_oauth_grants g where g.id=p_id and g.user_id=p_actor_id
   and g.company_id is not distinct from p_company_id and g.ambito=p_ambito and g.revoked_at is null)
 then raise exception 'Collegamento non disponibile'; end if;
 r:=public.mcp_reserve_tool_call(p_kind,p_id,p_request_id,p_fingerprint,p_sensitive,p_scope,
    p_company_id,p_actor_id,p_tool_name,p_destinatario);
 if r->>'ok'='true' and r->>'cached'='false' then
   update public.mcp_tool_requests set lavoro_id=p_lavoro,lavoro_attore=p_actor_id,
     lavoro_azienda=p_company_id,lavoro_ambito=p_ambito,lavoro_controlli=p_controlli
   where receipt=(r->>'receipt')::uuid and kind=p_kind and principal_id=p_id and request_id=p_request_id;
   if not found then raise exception 'Ricevuta mancante'; end if;
 end if;
 return r;
end $$;

create or replace function public.mcp_passi_lavoro(p_grant uuid,p_actor uuid,p_company uuid,p_ambito text,
 p_lavoro uuid,p_offset integer)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(passo) order by iniziato_il desc,ordinamento desc),'[]'::jsonb) from (
 select r.lavoro_id,r.request_id,r.tool_name as strumento,r.lavoro_controlli as controlli,
   r.created_at as iniziato_il,r.receipt as ordinamento,a.id as proposta_id,
   case when a.stato='in_attesa' and a.scadenza<=now() then 'scaduta'
        when a.id is not null then a.stato
        when r.completed_at is null or r.response is null then 'da_verificare'
        when r.response->>'isError'='true' then 'errore_da_verificare'
        else 'eseguita' end as stato,
   case when a.id is not null then a.completata_il else r.completed_at end as completato_il,
   r.response#>'{_meta,eic_riferimenti}' as riferimenti
 from public.mcp_tool_requests r
 join public.mcp_oauth_grants g on g.id=r.principal_id and g.user_id=r.lavoro_attore
   and g.company_id is not distinct from r.lavoro_azienda and g.ambito=r.lavoro_ambito and g.revoked_at is null
 left join private.agente_azioni_in_attesa a on a.kind=r.kind and a.principal_id=r.principal_id
   and a.request_id=r.request_id and a.actor_id=g.user_id and a.company_id is not distinct from g.company_id
   and a.ambito=g.ambito and a.tool_name=r.tool_name
 where r.kind='oauth' and g.id=p_grant and g.user_id=p_actor and g.ambito=p_ambito
   and g.company_id is not distinct from p_company and r.lavoro_id is not null
   and (p_lavoro is null or r.lavoro_id=p_lavoro)
 order by r.created_at desc,r.receipt desc limit 26 offset greatest(p_offset,0)
 ) passo
$$;
revoke all on function public.mcp_prenota_passo(text,uuid,uuid,text,boolean,text,uuid,uuid,text,text,uuid,text,jsonb),
 public.mcp_passi_lavoro(uuid,uuid,uuid,text,uuid,integer) from public,anon,authenticated;
grant execute on function public.mcp_prenota_passo(text,uuid,uuid,text,boolean,text,uuid,uuid,text,text,uuid,text,jsonb),
 public.mcp_passi_lavoro(uuid,uuid,uuid,text,uuid,integer) to service_role;
notify pgrst,'reload schema';
