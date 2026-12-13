-- Aggiorna la prossima azione e il registro nella stessa transazione.
-- La coda legge next_action_date. Non duplichiamo la scadenza in call_logs:
-- una data storica continuerebbe a prevalere anche dopo uno spostamento.
create or replace function public.esito_opportunita(
 p_company uuid, p_opp uuid, p_contact uuid, p_request uuid,
 p_before text, p_before_date date, p_outcome text, p_notes text,
 p_date date, p_time time, p_owner uuid
) returns text language plpgsql security invoker set search_path = '' as $$
declare
  v_name text;
  v_action text;
  v_callback boolean := p_outcome in ('callback','schedule');
  v_previous boolean := coalesce(p_before ilike 'Richiamare (tel)%',false);
begin
  if auth.uid() is null or p_outcome is null or p_outcome not in
    ('callback','answered','no_answer','busy','wrong_number','schedule','complete') then
    raise exception 'Esito non valido';
  end if;
  perform 1 from public.marketing_opportunities
    where id=p_opp and company_id=p_company and contact_id=p_contact and deleted_at is null
    and next_action is not distinct from p_before and next_action_date is not distinct from p_before_date
    for update;
  if not found then raise exception 'Riapri la scheda per verificare la prossima azione'; end if;
  if v_callback then
    if p_date is null or p_time is null or p_date + p_time <= now() at time zone 'Europe/Rome' then
      raise exception 'Scegli una data e ora future';
    end if;
    select trim(concat_ws(' ', first_name,last_name)) into v_name from public.profiles
      where company_id=p_company and id=p_owner;
    if not found or v_name='' then raise exception 'Incaricato non disponibile'; end if;
    v_action := 'Richiamare (tel) · ' || to_char(p_time,'HH24:MI') || ' · ' || v_name;
  elsif p_outcome='complete' and not v_previous then
    raise exception 'Nessun richiamo da completare';
  end if;
  if v_callback or v_previous then
    update public.marketing_opportunities set next_action=v_action,
      next_action_date=case when v_callback then p_date end
      where company_id=p_company and id=p_opp;
    if not found then raise exception 'Richiamo non aggiornato'; end if;
  end if;
  if p_outcome not in ('schedule','complete') then
    insert into public.call_logs(id,company_id,contact_id,user_id,outcome,notes,started_at,duration_sec)
    values(p_request,p_company,p_contact,auth.uid(),p_outcome,
      nullif(concat_ws(' — ',case when v_callback then v_action || ' · ' || to_char(p_date,'DD/MM/YYYY') end,
      nullif(trim(p_notes),'')),''),now(),0);
  end if;
  return case when v_callback or v_previous then v_action else p_before end;
end;
$$;
revoke all on function public.esito_opportunita(uuid,uuid,uuid,uuid,text,date,text,text,date,time,uuid) from public,anon;
grant execute on function public.esito_opportunita(uuid,uuid,uuid,uuid,text,date,text,text,date,time,uuid) to authenticated;
