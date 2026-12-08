set local lock_timeout = '3s';
create or replace function private.silvio_commesse_generali_utente_raw(
  p_company_id uuid, p_strumento text, p_cerca text, p_anche_chiuse boolean, p_giorni integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_utente uuid := auth.uid();
begin
  if v_utente is null or p_company_id is null or public.utente_bloccato()
     or not public.has_permission_for_company(v_utente, 'can_view_orders', p_company_id) then
    raise exception 'Non hai il permesso di vedere le commesse di questa azienda.' using errcode = '42501';
  end if;
  if p_strumento = 'commesse_generali' then
    return public.silvio_tool_commesse_generali(p_company_id, v_utente, p_cerca, coalesce(p_anche_chiuse, false));
  elsif p_strumento = 'commessa_generale' then
    return public.silvio_tool_commessa_generale(p_company_id, v_utente, p_cerca);
  elsif p_strumento = 'scadenze_generali' then
    return public.silvio_tool_scadenze_generali(p_company_id, v_utente, least(greatest(coalesce(p_giorni, 60), 1), 730));
  end if;
  raise exception 'Strumento sconosciuto.' using errcode = '22023';
end
$$;

create or replace function public.silvio_commesse_generali_utente(
  p_company_id uuid, p_strumento text, p_cerca text default null,
  p_anche_chiuse boolean default false, p_giorni integer default 60)
returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Accesso richiesto' using errcode = '42501';
  end if;
  if p_cerca is not null and length(p_cerca) > 200 then
    raise exception 'Ricerca troppo lunga.' using errcode = '22023';
  end if;
  return private.silvio_commesse_generali_utente_raw(p_company_id, p_strumento, nullif(btrim(p_cerca), ''), p_anche_chiuse, p_giorni);
end
$$;

comment on function public.silvio_commesse_generali_utente(uuid, text, text, boolean, integer) is
  'Strumenti di Silvio sulle commesse generali con la sessione dell''utente: elenco, dettaglio, scadenze. Pretende il permesso di vedere le commesse. 20290821100000.';

revoke all on function private.silvio_commesse_generali_utente_raw(uuid, text, text, boolean, integer) from public, anon;
revoke all on function public.silvio_commesse_generali_utente(uuid, text, text, boolean, integer) from public, anon;
grant execute on function private.silvio_commesse_generali_utente_raw(uuid, text, text, boolean, integer) to authenticated, service_role;
grant execute on function public.silvio_commesse_generali_utente(uuid, text, text, boolean, integer) to authenticated, service_role;;
