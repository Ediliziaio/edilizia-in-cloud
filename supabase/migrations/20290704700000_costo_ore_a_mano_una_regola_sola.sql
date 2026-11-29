-- Le ore scritte a mano hanno un costo, ed è lo stesso nelle due schermate
-- ───────────────────────────────────────────────────────────────────────
-- 29/11/2026. Dal collaudo: una persona scritta a nome libero sul rapportino (un interinale, un
-- parente, chi dà una mano un giorno) non ha una scheda dipendente, quindi non ha un costo orario
-- suo. Il rapportino diceva «Costo da completare», il rendiconto della stessa giornata scriveva
-- 30,00 €/h. Due numeri per lo stesso lavoro, e il margine che cambia a seconda di dove guardi.
--
-- Il numero giusto è quello che il rendiconto già usava: il **costo della voce di manodopera del
-- listino**, cioè quanto l'azienda ha deciso che le costa un'ora di lavoro quando non sa di chi
-- sono le mani. Non è un costo inventato: è scritto nel listino, e il titolare lo può cambiare lì.
--
-- Da qui in poi lo usano tutt'e due. Resta una stima, e si vede che lo è: la scheda del rapportino
-- scrive «stimato dal listino» accanto alle ore di chi non ha scheda dipendente, e il costo
-- continua a mancare — giustamente — quando nemmeno il listino ha una voce di manodopera, o
-- quando quella voce non si misura a ore.
-- Idempotente.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

create or replace function private.costo_orario_listino_manodopera(p_order uuid, p_data date)
returns numeric
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare v_voce jsonb; v_prezzo jsonb; v_unita text;
begin
  if p_order is null then return null; end if;
  v_voce := private.voce_manodopera_predefinita(p_order, coalesce(p_data, current_date));
  if v_voce is null or nullif(v_voce->>'listino_voce_id', '') is null then return null; end if;
  v_prezzo := private.rendiconto_giornaliero_prezzo(p_order, (v_voce->>'listino_voce_id')::uuid,
                                                    coalesce(p_data, current_date));
  if v_prezzo is null then return null; end if;
  -- Solo se la voce si misura a tempo: un costo «a corpo» diviso per le ore non vuol dire niente.
  v_unita := lower(coalesce(v_prezzo->>'unita', ''));
  if v_unita not in ('ora', 'ore', 'h', 'hh', 'ora uomo', 'ora-uomo') then return null; end if;
  return nullif((v_prezzo->>'costo_unitario')::numeric, 0);
end;
$$;

revoke all on function private.costo_orario_listino_manodopera(uuid, date) from public, anon;
grant execute on function private.costo_orario_listino_manodopera(uuid, date) to authenticated, service_role;

comment on function private.costo_orario_listino_manodopera(uuid, date) is
  'Quanto costa un''ora di manodopera secondo il listino della commessa: la stima per chi lavora senza scheda dipendente. 29/11/2026.';

-- Il quadro economico del rapportino usa la stessa stima del rendiconto.
do $aggiorna$
declare def text; oid_f oid;
begin
  select p.oid into oid_f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'office_rapportino_economia_raw';
  if oid_f is null then return; end if;
  def := pg_get_functiondef(oid_f);

  if position('private.costo_orario_listino_manodopera' in def) > 0 then return; end if;

  def := replace(def,
    'case when p.emp is not null then nullif(public.costo_orario_calcolato(p.emp), 0) end as costo_orario,',
    'coalesce(case when p.emp is not null then nullif(public.costo_orario_calcolato(p.emp), 0) end,'
    || ' case when not p.ditta then private.costo_orario_listino_manodopera(v_r.order_id, v_r.data_lavoro) end) as costo_orario,');

  def := replace(def,
    'when p.emp is not null then round(p.ore * nullif(public.costo_orario_calcolato(p.emp), 0), 2) end as costo,',
    'when p.emp is not null then round(p.ore * nullif(public.costo_orario_calcolato(p.emp), 0), 2)'
    || ' when not p.ditta then round(p.ore * private.costo_orario_listino_manodopera(v_r.order_id, v_r.data_lavoro), 2) end as costo,');

  execute def;
end
$aggiorna$;

-- Collaudo: la funzione del costo di listino risponde, e il quadro economico la usa.
do $collaudo$
begin
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'private' and p.proname = 'office_rapportino_economia_raw'
       and p.prosrc like '%costo_orario_listino_manodopera%'
  ) then
    raise exception 'Il quadro economico del rapportino non usa la stima del listino: la sostituzione non ha preso.';
  end if;
  if private.costo_orario_listino_manodopera(null, current_date) is not null then
    raise exception 'Senza commessa il costo stimato deve restare vuoto.';
  end if;
end
$collaudo$;
