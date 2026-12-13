-- Cantieri non assegnati (07/12/2026).
--
-- In quasi tutte le aziende nessuno assegna le persone ai cantieri (60 assegnazioni
-- in tutta la piattaforma): l'operaio o il capo dice «oggi ero in via Manzoni» e il
-- bot/l'app non lo lasciavano registrare nulla su quel cantiere. Ora l'azienda sceglie
-- in Impostazioni → Rapportini e presenze:
--   cantieri_non_assegnati  'solo_ufficio' (come oggi) | 'si_aggiunge'
--   autoassegnazione_chi    'capi' | 'tutti'
-- Con 'si_aggiunge' la persona, dopo un Sì esplicito, si aggiunge al cantiere per quel
-- giorno (riga order_campo_assignments con autoassegnata = true) e l'ufficio riceve
-- l'avviso in campanella. L'elenco delle commesse degli altri non si vede mai: si
-- cerca solo il cantiere che la persona nomina.

alter table public.campo_regole_azienda
  add column if not exists cantieri_non_assegnati text not null default 'solo_ufficio',
  add column if not exists autoassegnazione_chi text not null default 'capi';

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'campo_regole_cantieri_non_assegnati_ck') then
    alter table public.campo_regole_azienda add constraint campo_regole_cantieri_non_assegnati_ck
      check (cantieri_non_assegnati in ('solo_ufficio', 'si_aggiunge'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'campo_regole_autoassegnazione_chi_ck') then
    alter table public.campo_regole_azienda add constraint campo_regole_autoassegnazione_chi_ck
      check (autoassegnazione_chi in ('capi', 'tutti'));
  end if;
end $$;

alter table public.order_campo_assignments
  add column if not exists autoassegnata boolean not null default false;

-- Lettura: le due scelte nuove, con il «come oggi» se l'azienda non ha scelto.
create or replace function public.campo_regole_azienda_leggi(p_company_id uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  r public.campo_regole_azienda;
begin
  if auth.uid() is null
     or not (public.campo_e_ufficio(p_company_id)
             or public.has_permission_for_company(auth.uid(), 'can_view_settings_orders', p_company_id)) then
    raise exception using errcode = '42501', message = 'Non puoi vedere queste impostazioni.';
  end if;
  select * into r from public.campo_regole_azienda where company_id = p_company_id;
  return jsonb_build_object(
    'chi_compila', coalesce(r.chi_compila, 'ognuno'),
    'ore_dalle', coalesce(r.ore_dalle, 'capo'),
    'avviso_scostamento_minuti', r.avviso_scostamento_minuti,
    'giorni_indietro_rapportino', coalesce(r.giorni_indietro_rapportino, 1),
    'cantieri_non_assegnati', coalesce(r.cantieri_non_assegnati, 'solo_ufficio'),
    'autoassegnazione_chi', coalesce(r.autoassegnazione_chi, 'capi'),
    'scelte_fatte', r.company_id is not null);
end;
$function$;

-- Salvataggio: due parametri in più, facoltativi (null = lascia com'è).
drop function if exists public.campo_regole_azienda_salva(uuid, text, text, integer, integer);
create or replace function public.campo_regole_azienda_salva(
  p_company_id uuid, p_chi_compila text, p_ore_dalle text, p_avviso_minuti integer,
  p_giorni_indietro integer default null,
  p_cantieri_non_assegnati text default null,
  p_autoassegnazione_chi text default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if auth.uid() is null
     or not public.has_permission_for_company(auth.uid(), 'can_edit_settings_orders', p_company_id) then
    raise exception using errcode = '42501', message = 'Non puoi cambiare queste impostazioni.';
  end if;
  if p_chi_compila not in ('ognuno', 'capo', 'ore_proprie') then
    raise exception using errcode = '22023', message = 'Scelta non valida: chi compila il rapportino.';
  end if;
  if p_ore_dalle not in ('capo', 'timbrature') then
    raise exception using errcode = '22023', message = 'Scelta non valida: da dove vengono le ore.';
  end if;
  if p_avviso_minuti is not null and (p_avviso_minuti < 5 or p_avviso_minuti > 480) then
    raise exception using errcode = '22023', message = 'Lo scostamento va da 5 minuti a 8 ore.';
  end if;
  if p_giorni_indietro is not null and (p_giorni_indietro < 0 or p_giorni_indietro > 7) then
    raise exception using errcode = '22023', message = 'I giorni indietro vanno da 0 a 7.';
  end if;
  if p_cantieri_non_assegnati is not null and p_cantieri_non_assegnati not in ('solo_ufficio', 'si_aggiunge') then
    raise exception using errcode = '22023', message = 'Scelta non valida: cantieri non assegnati.';
  end if;
  if p_autoassegnazione_chi is not null and p_autoassegnazione_chi not in ('capi', 'tutti') then
    raise exception using errcode = '22023', message = 'Scelta non valida: chi si può aggiungere a un cantiere.';
  end if;
  insert into public.campo_regole_azienda as r (company_id, chi_compila, ore_dalle, avviso_scostamento_minuti,
    giorni_indietro_rapportino, cantieri_non_assegnati, autoassegnazione_chi, aggiornato_il, aggiornato_da)
  values (p_company_id, p_chi_compila, p_ore_dalle, p_avviso_minuti, coalesce(p_giorni_indietro, 1),
    coalesce(p_cantieri_non_assegnati, 'solo_ufficio'), coalesce(p_autoassegnazione_chi, 'capi'), now(), auth.uid())
  on conflict (company_id) do update
     set chi_compila = excluded.chi_compila,
         ore_dalle = excluded.ore_dalle,
         avviso_scostamento_minuti = excluded.avviso_scostamento_minuti,
         giorni_indietro_rapportino = coalesce(p_giorni_indietro, r.giorni_indietro_rapportino),
         cantieri_non_assegnati = coalesce(p_cantieri_non_assegnati, r.cantieri_non_assegnati),
         autoassegnazione_chi = coalesce(p_autoassegnazione_chi, r.autoassegnazione_chi),
         aggiornato_il = now(),
         aggiornato_da = auth.uid();
  return public.campo_regole_azienda_leggi(p_company_id);
end;
$function$;
revoke all on function public.campo_regole_azienda_salva(uuid, text, text, integer, integer, text, text) from public, anon;
grant execute on function public.campo_regole_azienda_salva(uuid, text, text, integer, integer, text, text) to authenticated;

-- Chi può aggiungersi da sé: la regola dell'azienda e, con 'capi', solo chi fa da capo
-- (capocantiere su almeno una commessa o capo di una squadra attiva).
create or replace function public.campo_puo_autoassegnarsi(p_company_id uuid, p_user_id uuid)
 returns text
 language sql
 stable security definer
 set search_path to ''
as $function$
  select case
    when coalesce(r.cantieri_non_assegnati, 'solo_ufficio') <> 'si_aggiunge' then 'solo_ufficio'
    when coalesce(r.autoassegnazione_chi, 'capi') = 'tutti' then 'si'
    when exists (select 1 from public.order_campo_assignments a
                  where a.company_id = p_company_id and a.user_id = p_user_id and a.is_capocantiere is true)
      or exists (select 1 from public.external_teams t
                  where t.company_id = p_company_id and t.leader_user_id = p_user_id and t.is_active is not false)
      then 'si'
    else 'solo_capi' end
  from (select 1) x
  left join public.campo_regole_azienda r on r.company_id = p_company_id;
$function$;
revoke all on function public.campo_puo_autoassegnarsi(uuid, uuid) from public, anon, authenticated;
grant execute on function public.campo_puo_autoassegnarsi(uuid, uuid) to service_role;

-- La persona si aggiunge al cantiere per il giorno indicato. Dal bot (service role)
-- con p_user_id dell'identità già verificata; dall'app solo per sé stessi.
create or replace function public.campo_autoassegna_cantiere(
  p_company_id uuid, p_order_id uuid, p_user_id uuid, p_giorno date, p_fonte text default 'app')
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_permesso text;
  v_esistente public.order_campo_assignments;
  v_ordine record;
  v_nome text;
  v_fonte text := case when p_fonte = 'whatsapp' then 'WhatsApp' else 'app Campo' end;
begin
  if coalesce(auth.role(), '') <> 'service_role' and (auth.uid() is null or auth.uid() <> p_user_id) then
    raise exception using errcode = '42501', message = 'Puoi aggiungere a un cantiere solo te stesso.';
  end if;
  if p_giorno is null or p_giorno > (now() at time zone 'Europe/Rome')::date
     or p_giorno < (now() at time zone 'Europe/Rome')::date - 7 then
    raise exception using errcode = '22023', message = 'Giorno non valido.';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_user_id and p.company_id = p_company_id and p.deleted_at is null) then
    raise exception using errcode = '42501', message = 'Persona non di questa azienda.';
  end if;
  select o.id, o.order_code, left(coalesce(nullif(o.client_name, ''), o.description, o.indirizzo_lavori), 70) etichetta
    into v_ordine from public.orders o
   where o.id = p_order_id and o.company_id = p_company_id and o.deleted_at is null;
  if not found then
    raise exception using errcode = '22023', message = 'Cantiere non disponibile in questa azienda.';
  end if;

  select * into v_esistente from public.order_campo_assignments a
   where a.order_id = p_order_id and a.user_id = p_user_id
   order by a.autoassegnata asc, a.created_at desc limit 1;
  if found and (v_esistente.data_inizio is null or v_esistente.data_inizio <= p_giorno)
     and (v_esistente.data_fine_prevista is null or v_esistente.data_fine_prevista >= p_giorno) then
    return jsonb_build_object('esito', 'gia_assegnato', 'assignment_id', v_esistente.id);
  end if;

  v_permesso := public.campo_puo_autoassegnarsi(p_company_id, p_user_id);
  if v_permesso <> 'si' then
    return jsonb_build_object('esito', v_permesso);
  end if;

  if found and v_esistente.autoassegnata then
    update public.order_campo_assignments
       set data_inizio = least(coalesce(data_inizio, p_giorno), p_giorno),
           data_fine_prevista = greatest(coalesce(data_fine_prevista, p_giorno), p_giorno)
     where id = v_esistente.id;
  else
    insert into public.order_campo_assignments (company_id, order_id, user_id, role_type, assigned_by,
      data_inizio, data_fine_prevista, is_capocantiere, note, autoassegnata)
    values (p_company_id, p_order_id, p_user_id, 'employee', p_user_id, p_giorno, p_giorno, false,
      'Aggiunto da sé (' || v_fonte || ')', true)
    returning * into v_esistente;
  end if;

  select coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), p.email, 'Una persona')
    into v_nome from public.profiles p where p.id = p_user_id;
  insert into public.notifications (company_id, user_id, type, title, body, entity_type, entity_id, action_url)
  select distinct p_company_id, ur.user_id, 'campo_autoassegnazione',
         'Si è aggiunto a un cantiere',
         v_nome || ' ha lavorato su ' || coalesce(v_ordine.order_code || ' · ', '') || coalesce(v_ordine.etichetta, 'una commessa')
           || ' il ' || to_char(p_giorno, 'DD/MM') || ' senza essere in squadra (' || v_fonte || '). Conferma o togli l''assegnazione dalla commessa.',
         'order', p_order_id, '/azienda/ordini/' || p_order_id
    from public.user_roles ur join public.profiles pr on pr.id = ur.user_id
   where ur.role in ('company_admin', 'company_staff') and pr.company_id = p_company_id
     and pr.deleted_at is null and ur.user_id <> p_user_id;

  return jsonb_build_object('esito', 'aggiunto', 'assignment_id', v_esistente.id);
end;
$function$;
revoke all on function public.campo_autoassegna_cantiere(uuid, uuid, uuid, date, text) from public, anon;
grant execute on function public.campo_autoassegna_cantiere(uuid, uuid, uuid, date, text) to authenticated, service_role;
