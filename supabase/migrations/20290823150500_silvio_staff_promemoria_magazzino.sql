-- 20290821150000_silvio_staff_promemoria_magazzino.sql
--
-- Simulazioni per ruolo di Silvio (07/12/2026, Demo Azienda 2).
--
-- 1) silvio_tool_crea_promemoria è eseguibile da authenticated e accettava qualsiasi p_user_id
--    (controllava solo l'azienda): un utente poteva creare promemoria, anche con un pulsante
--    d'azione, a nome di un collega. Ora con una sessione utente il promemoria è solo per sé;
--    il service role (le edge function) resta com'era. Stessa firma, stesso corpo, un controllo in più.
-- 2) Lo staff non aveva il riepilogo del magazzino in Silvio (strumento senza contratto, funzione
--    del solo service role). public.silvio_magazzino_utente: ingresso invoker che pretende la
--    sessione; private.silvio_magazzino_utente_raw: definer, utente non bloccato e permesso
--    can_view_warehouse sull'azienda, poi silvio_tool_warehouse_status. Non nomina orders.

create or replace function public.silvio_tool_crea_promemoria(
  p_company_id uuid, p_user_id uuid, p_title text, p_note text default null, p_remind_on date default null,
  p_source_type text default null, p_source_id uuid default null, p_cta_action text default null,
  p_cta_label text default null, p_cta_payload jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_id uuid;
  v_when date;
begin
  perform public.assert_company_access(p_company_id);
  -- Con la sessione di un utente il promemoria è solo per lui (07/12/2026).
  if auth.uid() is not null and coalesce(auth.role(), '') <> 'service_role'
     and p_user_id is distinct from auth.uid() then
    raise exception 'Puoi creare promemoria solo per te.' using errcode = '42501';
  end if;
  if p_company_id is null or p_title is null or length(trim(p_title)) = 0 then
    return jsonb_build_object('ok', false, 'error', 'Dati promemoria insufficienti (azienda/titolo).');
  end if;
  v_when := coalesce(p_remind_on, current_date);
  insert into public.silvio_reminders(company_id, user_id, title, note, remind_on, source_type, source_id, cta_action, cta_label, cta_payload)
  values (p_company_id, p_user_id, left(p_title, 200), p_note, v_when, p_source_type, p_source_id, p_cta_action, p_cta_label, p_cta_payload)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'reminder_id', v_id, 'remind_on', v_when);
end;
$$;

create or replace function private.silvio_magazzino_utente_raw(p_company_id uuid, p_search text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_utente uuid := auth.uid();
begin
  if v_utente is null or p_company_id is null or public.utente_bloccato()
     or not public.has_permission_for_company(v_utente, 'can_view_warehouse', p_company_id) then
    raise exception 'Non hai il permesso di vedere il magazzino di questa azienda.' using errcode = '42501';
  end if;
  return public.silvio_tool_warehouse_status(p_company_id, p_search);
end
$$;

create or replace function public.silvio_magazzino_utente(p_company_id uuid, p_search text default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Accesso richiesto' using errcode = '42501';
  end if;
  if length(p_search) > 200 then
    raise exception 'Ricerca troppo lunga.' using errcode = '22023';
  end if;
  return private.silvio_magazzino_utente_raw(p_company_id, nullif(btrim(p_search), ''));
end
$$;

comment on function public.silvio_magazzino_utente(uuid, text) is
  'Riepilogo del magazzino per Silvio con la sessione dell''utente: articoli, valore, sotto scorta. Pretende il permesso del magazzino. 20290821150000.';

revoke all on function private.silvio_magazzino_utente_raw(uuid, text) from public, anon;
revoke all on function public.silvio_magazzino_utente(uuid, text) from public, anon;
grant execute on function private.silvio_magazzino_utente_raw(uuid, text) to authenticated, service_role;
grant execute on function public.silvio_magazzino_utente(uuid, text) to authenticated, service_role;
