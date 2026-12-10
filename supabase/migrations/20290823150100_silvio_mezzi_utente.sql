-- 20290821110000_silvio_mezzi_utente.sql
--
-- Silvio e i mezzi con la sessione dell'utente (07/12/2026). Stesso difetto e stessa cura di
-- 20290821100000 (commesse generali): dal controllo per contratto lo staff col permesso dei
-- mezzi non vedeva più «dove_sono_mezzi_attrezzi» e «mezzi_del_cantiere», e le funzioni
-- silvio_tool_* sono solo del service role.
--
-- · public.silvio_mezzi_utente(azienda, strumento, …): invoker, pretende la sessione. Non nomina
--   orders (una funzione non definer che lo fa finisce fra i lettori scoperti).
-- · private.silvio_mezzi_utente_raw: definer, pretende utente non bloccato e il permesso
--   can_view_mezzi su quell'azienda; chiama le silvio_tool_* con auth.uid(), mai con un utente
--   passato da fuori.

create or replace function private.silvio_mezzi_utente_raw(
  p_company_id uuid, p_strumento text, p_cerca text, p_persona text, p_classe text,
  p_filtro text, p_limite integer, p_cantiere text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_utente uuid := auth.uid();
begin
  if v_utente is null or p_company_id is null or public.utente_bloccato()
     or not public.has_permission_for_company(v_utente, 'can_view_mezzi', p_company_id) then
    raise exception 'Non hai il permesso di vedere i mezzi di questa azienda.' using errcode = '42501';
  end if;
  if p_strumento = 'dove_sono_mezzi_attrezzi' then
    return public.silvio_tool_dove_sono_mezzi(p_company_id, v_utente, p_cerca, p_persona, p_classe, p_filtro,
      least(greatest(coalesce(p_limite, 15), 1), 40));
  elsif p_strumento = 'mezzi_del_cantiere' then
    return public.silvio_tool_mezzi_del_cantiere(p_company_id, coalesce(p_cantiere, ''));
  end if;
  raise exception 'Strumento sconosciuto.' using errcode = '22023';
end
$$;

create or replace function public.silvio_mezzi_utente(
  p_company_id uuid, p_strumento text, p_cerca text default null, p_persona text default null,
  p_classe text default null, p_filtro text default null, p_limite integer default 15,
  p_cantiere text default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Accesso richiesto' using errcode = '42501';
  end if;
  if greatest(length(p_cerca), length(p_persona), length(p_classe), length(p_filtro), length(p_cantiere)) > 200 then
    raise exception 'Testo troppo lungo.' using errcode = '22023';
  end if;
  return private.silvio_mezzi_utente_raw(p_company_id, p_strumento,
    nullif(btrim(p_cerca), ''), nullif(btrim(p_persona), ''), nullif(btrim(p_classe), ''),
    nullif(btrim(p_filtro), ''), p_limite, nullif(btrim(p_cantiere), ''));
end
$$;

comment on function public.silvio_mezzi_utente(uuid, text, text, text, text, text, integer, text) is
  'Strumenti di Silvio sui mezzi con la sessione dell''utente: dove sono mezzi e attrezzi, cosa c''è su un cantiere. Pretende il permesso dei mezzi. 20290821110000.';

revoke all on function private.silvio_mezzi_utente_raw(uuid, text, text, text, text, text, integer, text) from public, anon;
revoke all on function public.silvio_mezzi_utente(uuid, text, text, text, text, text, integer, text) from public, anon;
grant execute on function private.silvio_mezzi_utente_raw(uuid, text, text, text, text, text, integer, text) to authenticated, service_role;
grant execute on function public.silvio_mezzi_utente(uuid, text, text, text, text, text, integer, text) to authenticated, service_role;
