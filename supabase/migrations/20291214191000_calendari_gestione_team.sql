-- Nessuna riscrittura all'installazione. Solo il servizio dopo verifica dell'account Google.
create table if not exists private.log_preferenze_calendario (
  company_id uuid not null, connection_id uuid not null, actor_id uuid not null,
  changed_at timestamptz not null default now(), direction text not null,
  enabled boolean not null, privacy text not null, import_all boolean not null
);
revoke all on private.log_preferenze_calendario from public, anon, authenticated;

create or replace function public.salva_calendario_team(
  azienda uuid, attore uuid, connessione uuid, proprietario uuid,
  versione timestamptz, versione_pref timestamptz, attiva boolean, verso text,
  principale text, conflitti text[], riservatezza text, importa boolean
) returns void language plpgsql security definer set search_path='' as $$
declare
  s public.google_calendar_settings%rowtype;
  p public.user_calendar_preferences%rowtype;
begin
  if attore is null or not coalesce(public.has_permission_for_company(attore,'can_edit_settings_customization',azienda),false)
    then raise exception 'Operazione non autorizzata' using errcode='42501'; end if;
  perform 1 from public.google_calendar_connections where id=connessione and company_id=azienda
    and user_id=proprietario and status='connected' for update;
  if not found then raise exception 'Collegamento non disponibile'; end if;
  if attiva is null or importa is null or verso is null or verso not in ('both','from_google','to_google')
    or riservatezza is null or riservatezza not in ('full','busy_only')
    or nullif(btrim(principale),'') is null or conflitti is null or cardinality(conflitti)>250
    or principale=any(conflitti) or array_position(conflitti,null) is not null
    or (importa and (verso='to_google' or riservatezza='busy_only'))
    then raise exception 'Preferenze non valide'; end if;
  select * into s from public.google_calendar_settings where company_id=azienda and user_id=proprietario for update;
  select * into p from public.user_calendar_preferences where user_id=proprietario for update;
  if (p.user_id is not null and p.company_id is distinct from azienda)
    or (s.connection_id is not null and s.connection_id<>connessione)
    or s.updated_at is distinct from versione or p.updated_at is distinct from versione_pref
    then raise exception 'Configurazione cambiata o di altra azienda' using errcode='PT409'; end if;
  insert into public.user_calendar_preferences(company_id,user_id,sync_enabled,sync_direction,updated_at)
    values(azienda,proprietario,attiva,verso,now())
    on conflict(user_id) do update set sync_enabled=excluded.sync_enabled,sync_direction=excluded.sync_direction,updated_at=now()
      where user_calendar_preferences.company_id=azienda and user_calendar_preferences.updated_at is not distinct from versione_pref;
  if not found then raise exception 'Preferenze cambiate' using errcode='PT409'; end if;
  insert into public.google_calendar_settings(company_id,user_id,connection_id,primary_calendar_id,conflict_calendar_ids,sync_mode,event_privacy,import_google_events_to_crm,updated_at)
    values(azienda,proprietario,connessione,principale,conflitti,case when verso='both' then 'two_way' else 'one_way' end,riservatezza,importa,now())
    on conflict(company_id,user_id) do update set connection_id=excluded.connection_id,primary_calendar_id=excluded.primary_calendar_id,
      conflict_calendar_ids=excluded.conflict_calendar_ids,sync_mode=excluded.sync_mode,event_privacy=excluded.event_privacy,
      import_google_events_to_crm=excluded.import_google_events_to_crm,updated_at=now()
      where google_calendar_settings.updated_at is not distinct from versione;
  if not found then raise exception 'Configurazione cambiata' using errcode='PT409'; end if;
  if riservatezza='busy_only' then
    update public.google_calendar_busy_slots set summary=null where company_id=azienda and user_id=proprietario and summary is not null;
  end if;
  insert into private.log_preferenze_calendario(company_id,connection_id,actor_id,direction,enabled,privacy,import_all)
    values(azienda,connessione,attore,verso,attiva,riservatezza,importa);
end $$;
revoke all on function public.salva_calendario_team(uuid,uuid,uuid,uuid,timestamptz,timestamptz,boolean,text,text,text[],text,boolean) from public,anon,authenticated;
grant execute on function public.salva_calendario_team(uuid,uuid,uuid,uuid,timestamptz,timestamptz,boolean,text,text,text[],text,boolean) to service_role;

-- Anche i processi già avviati devono rispettare l'oscuramento.
create or replace function private.maschera_occupato_google() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select from public.google_calendar_settings where user_id=new.user_id and company_id=new.company_id and event_privacy='busy_only')
    then new.summary:=null; end if;
  return new;
end $$;
revoke all on function private.maschera_occupato_google() from public,anon,authenticated;
create or replace trigger maschera_occupato_google before insert or update of summary,company_id,user_id
  on public.google_calendar_busy_slots for each row when(new.summary is not null)
  execute function private.maschera_occupato_google();
notify pgrst,'reload schema';
