-- All writes retain the caller's row policies. Lock the agent before changing its line.
create or replace function public.save_agent_lead_line(
 p_company uuid, p_agent uuid, p_previous uuid, p_number uuid, p_config jsonb, p_expected jsonb
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  current_config jsonb;
  linked uuid[];
  item jsonb;
  stage text;
begin
  select tools_config->'lead_whatsapp' into current_config from public.ai_agents_v2
    where company_id=p_company and id=p_agent and tipo='whatsapp' for update;
  if not found or current_config is distinct from p_expected then
    raise exception 'Configurazione cambiata o non accessibile. Ricarica la scheda.';
  end if;
  select array_agg(id) into linked from (select id from public.ai_whatsapp_numbers
    where company_id=p_company and agent_id=p_agent and deleted_at is null order by id for update) n;
  if linked is distinct from (case when p_previous is null then null else array[p_previous] end) then
    raise exception 'Il collegamento è cambiato. Ricarica la scheda.';
  end if;
  if p_previous is not null and not exists (select 1 from public.ai_whatsapp_numbers
      where company_id=p_company and id=p_previous and purpose='lead') then
    raise exception 'Gestisci i numeri operativi dalle impostazioni WhatsApp.';
  end if;
  if p_number is not null then
    if jsonb_typeof(p_config) is distinct from 'object' then raise exception 'Configurazione mancante'; end if;
    perform 1 from public.marketing_calendars where company_id=p_company
      and id=(p_config->>'calendario_id')::uuid and is_active;
    if not found then raise exception 'Seleziona un calendario attivo.'; end if;
    if p_config->>'pipeline_id' is not null and not exists (select 1 from public.marketing_pipelines
      where company_id=p_company and id=(p_config->>'pipeline_id')::uuid) then raise exception 'Pipeline non disponibile'; end if;
    foreach stage in array array['fase_prenotato_id','fase_fuori_zona_id','fase_operatore_id','fase_showroom_id'] loop
      if p_config->>stage is not null and not exists (select 1 from public.marketing_pipeline_stages
        where company_id=p_company and pipeline_id=(p_config->>'pipeline_id')::uuid and id=(p_config->>stage)::uuid)
        then raise exception 'Fase non valida per la pipeline selezionata.'; end if;
    end loop;
    for item in select value from jsonb_array_elements(p_config->'showroom') loop
      if coalesce(trim(item->>'nome'),'')='' or coalesce(jsonb_array_length(item->'calendari'),0)=0
        or exists (select 1 from jsonb_array_elements_text(item->'calendari') c where not exists
          (select 1 from public.marketing_calendars where company_id=p_company and id=c.value::uuid and is_active))
        then raise exception 'Controlla nome e calendari degli showroom.'; end if;
    end loop;
    if exists (select 1 from jsonb_array_elements_text(p_config->'utenti_da_avvisare') u where not exists
      (select 1 from public.profiles where company_id=p_company and id=u.value::uuid)) then
      raise exception 'Controlla gli utenti da avvisare.';
    end if;
    update public.ai_agents_v2 set tools_config=jsonb_set(coalesce(tools_config,'{}'::jsonb),'{lead_whatsapp}',p_config)
      where company_id=p_company and id=p_agent;
    if not found then raise exception 'Modifica agente non consentita'; end if;
  end if;
  if p_previous is not null and p_previous is distinct from p_number then
    update public.ai_whatsapp_numbers set agent_id=null where company_id=p_company and id=p_previous
      and agent_id=p_agent and purpose='lead' and deleted_at is null;
    if not found then raise exception 'Scollegamento non riuscito.'; end if;
  end if;
  if p_number is not null then
    update public.ai_whatsapp_numbers set agent_id=p_agent where company_id=p_company and id=p_number
      and purpose='lead' and deleted_at is null and (agent_id is null or agent_id=p_agent);
    if not found then raise exception 'Numero occupato, non commerciale o non disponibile.'; end if;
  end if;
end;
$$;
revoke all on function public.save_agent_lead_line(uuid,uuid,uuid,uuid,jsonb,jsonb) from public,anon;
grant execute on function public.save_agent_lead_line(uuid,uuid,uuid,uuid,jsonb,jsonb) to authenticated;

create or replace function public.agent_session_search(p_company uuid,p_agent uuid,p_status text,p_term text,p_page integer)
returns setof jsonb language sql stable security invoker set search_path = '' as $$
 select jsonb_build_object('id',id,'agent_id',agent_id,'canale',canale,'stato',stato,'iniziata_il',iniziata_il,
  'terminata_il',terminata_il,'messaggi_totali',messaggi_totali,'durata_secondi',durata_secondi)
 from public.ai_chat_sessions
 where company_id=p_company and agent_id=p_agent and (p_status='tutti' or stato=p_status)
 and (p_term='' or strpos(lower(canale||' '||stato),lower(p_term))>0)
 order by iniziata_il desc,id limit 51 offset (p_page*50)
$$;
revoke all on function public.agent_session_search(uuid,uuid,text,text,integer) from public,anon,authenticated;
grant execute on function public.agent_session_search(uuid,uuid,text,text,integer) to service_role;
