-- ============================================================================
-- L'interruttore si legge e si cambia dall'interfaccia (30/11/2026)
--
-- Seguito di 20290714100000: l'interruttore esiste nel database, qui prende le
-- due funzioni che lo rendono una cosa che una persona vede e cambia, dalle
-- impostazioni degli acquisti. Senza queste resterebbe una colonna che solo una
-- migrazione sa toccare, e non è così che si fa.
--
-- Il cancello è lo stesso delle altre impostazioni degli acquisti: amministratore
-- dell'azienda, super amministratore, o chi può modificare la configurazione
-- ordini.
-- ============================================================================

create or replace function public.scadenzario_fatture_non_registrate_stato(p_company uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select case
    when not public.user_can_access_company(p_company) and not public.ai_is_service_role() then null
    else coalesce((select i.scadenzario_fatture_non_registrate
                     from public.company_acquisti_impostazioni i
                    where i.company_id = p_company), false)
  end;
$function$;

revoke all on function public.scadenzario_fatture_non_registrate_stato(uuid) from public, anon;
grant execute on function public.scadenzario_fatture_non_registrate_stato(uuid) to authenticated, service_role;

comment on function public.scadenzario_fatture_non_registrate_stato(uuid) is
  'Se le fatture ricevute non ancora registrate a costo entrano nello scadenzario di questa azienda. Spento di default: su chi non registra i costi l''archivio intero diventerebbe debito aperto.';

create or replace function public.scadenzario_fatture_impostazione_salva(p_company uuid, p_attivo boolean)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  -- Stesso cancello delle altre impostazioni degli acquisti.
  if auth.uid() is null or not public.user_can_access_company(p_company)
     or not (public.has_permission_for_company(auth.uid(), 'can_edit_settings_orders', p_company)
             or public.has_role(auth.uid(), 'super_admin'::public.app_role)
             or exists (select 1 from public.user_roles ur join public.profiles p on p.id = ur.user_id
                         where ur.user_id = auth.uid() and ur.role = 'company_admin'::public.app_role and p.company_id = p_company)) then
    raise exception 'Questa impostazione la cambia l''amministratore o chi modifica la configurazione ordini' using errcode = '42501';
  end if;

  insert into public.company_acquisti_impostazioni as s
         (company_id, scadenzario_fatture_non_registrate, updated_at, updated_by)
  values (p_company, coalesce(p_attivo, false), now(), auth.uid())
  on conflict (company_id) do update
    set scadenzario_fatture_non_registrate = coalesce(excluded.scadenzario_fatture_non_registrate, false),
        updated_at = now(), updated_by = auth.uid();

  return coalesce(p_attivo, false);
end;
$function$;

revoke all on function public.scadenzario_fatture_impostazione_salva(uuid, boolean) from public, anon;
grant execute on function public.scadenzario_fatture_impostazione_salva(uuid, boolean) to authenticated, service_role;

comment on function public.scadenzario_fatture_impostazione_salva(uuid, boolean) is
  'Accende/spegne, per un''azienda, l''ingresso nello scadenzario delle fatture ricevute non ancora registrate a costo.';
