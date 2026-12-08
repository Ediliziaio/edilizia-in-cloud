-- 20290821100000_silvio_commesse_generali_utente.sql
--
-- Silvio e le commesse generali con la sessione dell'utente (07/12/2026).
--
-- Dal controllo degli strumenti per contratto (silvioPermissionContracts.ts) lo staff vede uno
-- strumento solo se ha un contratto scritto, e lo strumento gira con la sessione dell'utente,
-- non con quella del server. I tre strumenti delle commesse generali (commesse_generali,
-- commessa_generale, scadenze_generali) non avevano il contratto: lo staff col permesso delle
-- commesse non li vedeva più. E non bastava aggiungerlo: le funzioni silvio_tool_* sono solo
-- del service role e si fidano del p_user_id che ricevono.
--
-- Qui l'ingresso per l'utente:
-- · public.silvio_commesse_generali_utente(azienda, strumento, …): invoker, pretende la
--   sessione, l'utente non bloccato e il permesso «vedere le commesse» su quell'azienda. Non
--   nomina orders (una funzione non definer che lo fa finisce fra i lettori scoperti).
-- · private.silvio_commesse_generali_utente_raw: definer, chiama le silvio_tool_* esistenti con
--   auth.uid() — mai con un utente passato da fuori. Le silvio_tool_* leggono già «come
--   quell'utente» (generali_dati_per → cruscotto_commesse_generali), regole commerciali comprese.
--
-- Le funzioni silvio_tool_* restano come sono (service role): il connettore AI le usa con
-- l'utente della chiave.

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
grant execute on function public.silvio_commesse_generali_utente(uuid, text, text, boolean, integer) to authenticated, service_role;
