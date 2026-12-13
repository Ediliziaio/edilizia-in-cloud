-- Allinea anche le installazioni che hanno già eseguito le migrazioni del centralino.
alter policy centralino_record on public.centralino_line_checks to authenticated with check
 (company_id=public.get_my_company_id() and public.e_amministratore_di(company_id)
 and not public.utente_sola_lettura(company_id) and exists(select from public.centralino_lines(company_id) l
 where l.line_id=centralino_line_checks.line_id and l.route=centralino_line_checks.route));
alter policy centralino_assistenza_admin on public.centralino_assistenza_config to authenticated using
 (company_id=public.get_my_company_id() and public.e_amministratore_di(company_id) and not public.utente_bloccato());

create or replace function public.centralino_assistenza_save(p_company uuid,p_agent uuid,p_assign boolean,p_triage boolean,p_change boolean,p_template uuid,p_revision uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(p_company=public.get_my_company_id() and public.e_amministratore_di(p_company)
   and not public.utente_bloccato() and not public.utente_sola_lettura(p_company),false) then raise exception 'Accesso negato'; end if;
 perform 1 from public.ai_agents_v2 where company_id=p_company and id=p_agent and tools_config#>>'{fish,flow_id}'='support_appointment' for update;
 if not found then raise exception 'Assistente non valido'; end if;
 if (select revision from public.centralino_assistenza_config where company_id=p_company and agent_id=p_agent) is distinct from p_revision then raise exception 'Ricaricare le impostazioni'; end if;
 if p_template is not null and not exists(select from public.wa_meta_templates t join public.ai_whatsapp_numbers n on n.company_id=t.company_id and n.id=t.wa_number_id
 where t.company_id=p_company and t.id=p_template and upper(t.category)='UTILITY' and upper(t.status)='APPROVED' and t.variables_count=2
 and exists(select from jsonb_array_elements(t.components_json) b where b->>'type'='BODY' and b->>'text' like '%{{1}}%' and b->>'text' like '%{{2}}%')
 and n.stato='active' and n.deleted_at is null and coalesce(n.provider,'meta')='meta') then raise exception 'Modello non disponibile'; end if;
 insert into public.centralino_assistenza_config(company_id,agent_id,assign_staff,triage,change_booking,wa_template,template_signature)
 values(p_company,p_agent,p_assign,p_triage,p_change,p_template,
 (select md5(concat_ws('|',t.wa_number_id,t.template_name,t.template_language,t.components_json)) from public.wa_meta_templates t where t.id=p_template and t.company_id=p_company))
 on conflict(company_id,agent_id) do update set assign_staff=p_assign,triage=p_triage,change_booking=p_change,wa_template=p_template,template_signature=excluded.template_signature,revision=gen_random_uuid();
end $$;
