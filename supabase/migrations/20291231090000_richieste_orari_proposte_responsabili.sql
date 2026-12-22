-- Richieste del personale, secondo passaggio. NON ancora applicata (22/12/2026): va dopo 20291230090000.
-- 1) Rettifica timbratura con gli orari giusti: approvandola la timbratura si corregge da sola.
-- 2) «Proponi altre date»: il dipendente accetta e la richiesta è approvata con le date nuove.
-- 3) Per azienda possono decidere anche i responsabili (ufficio, squadra). Senza scelta resta tutto come oggi.
-- 4) Allegato alla richiesta in un archivio privato (certificati: dato sanitario).
-- 5) Promemoria a chi decide tre giorni prima e il giorno prima.
set local lock_timeout = '3s';

alter table public.hr_richieste
  add column if not exists rettifica_entrata time,
  add column if not exists rettifica_uscita time,
  add column if not exists rettifica_applicata jsonb,
  add column if not exists proposta_stato text,
  add column if not exists proposta_inizio date,
  add column if not exists proposta_fine date,
  add column if not exists proposta_nota text,
  add column if not exists proposta_da uuid,
  add column if not exists proposta_il timestamptz;
alter table public.hr_richieste drop constraint if exists hr_richieste_rettifica_check;
alter table public.hr_richieste add constraint hr_richieste_rettifica_check check (
  (rettifica_entrata is null and rettifica_uscita is null)
  or (tipo = 'rettifica_timbratura' and data_inizio = data_fine and (rettifica_entrata is null or rettifica_uscita is null or rettifica_entrata < rettifica_uscita))) not valid;
alter table public.hr_richieste drop constraint if exists hr_richieste_proposta_check;
alter table public.hr_richieste add constraint hr_richieste_proposta_check check (
  proposta_stato is null or (proposta_stato in ('in_attesa', 'accettata', 'rifiutata') and proposta_inizio is not null and proposta_fine >= proposta_inizio)) not valid;

-- Questi campi li scrivono solo le funzioni qui sotto. Senza, un dipendente potrebbe inserire una richiesta con una
-- «proposta dell'ufficio» finta e accettarsela da solo. SECURITY INVOKER di proposito: serve il ruolo di chi scrive.
create or replace function private.hr_richieste_campi_riservati() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if tg_op = 'INSERT' then
    new.rettifica_applicata := null; new.proposta_stato := null; new.proposta_inizio := null; new.proposta_fine := null;
    new.proposta_nota := null; new.proposta_da := null; new.proposta_il := null;
  else
    new.rettifica_applicata := old.rettifica_applicata; new.proposta_stato := old.proposta_stato; new.proposta_inizio := old.proposta_inizio;
    new.proposta_fine := old.proposta_fine; new.proposta_nota := old.proposta_nota; new.proposta_da := old.proposta_da; new.proposta_il := old.proposta_il;
    new.rettifica_entrata := old.rettifica_entrata; new.rettifica_uscita := old.rettifica_uscita; new.allegato_url := old.allegato_url;
  end if;
  return new;
end $$;
drop trigger if exists aa_hr_richieste_campi_riservati on public.hr_richieste;
create trigger aa_hr_richieste_campi_riservati before insert or update on public.hr_richieste
  for each row execute function private.hr_richieste_campi_riservati();

-- ── Chi decide ─────────────────────────────────────────────────────────────
create table if not exists public.hr_richieste_regole (
  company_id uuid primary key references public.companies(id) on delete cascade,
  responsabile_ufficio boolean not null default false,
  responsabile_squadra boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.hr_richieste_regole enable row level security;
revoke all on public.hr_richieste_regole from anon;
grant select, insert, update on public.hr_richieste_regole to authenticated;
drop policy if exists hr_richieste_regole_lettura on public.hr_richieste_regole;
create policy hr_richieste_regole_lettura on public.hr_richieste_regole for select to authenticated using (public.puo_vedere_persone(company_id));
drop policy if exists hr_richieste_regole_gestione on public.hr_richieste_regole;
create policy hr_richieste_regole_gestione on public.hr_richieste_regole for all to authenticated
  using (public.e_amministratore_di(company_id) and not public.utente_sola_lettura(company_id))
  with check (public.e_amministratore_di(company_id) and not public.utente_sola_lettura(company_id));

-- I responsabili di una persona secondo la scelta dell'azienda. Mai la persona stessa, mai chi è bloccato o in sola lettura.
create or replace function private.hr_responsabili_di(p_company uuid, p_profilo uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  with persona as (select id, user_id from public.hr_profili where id = p_profilo and company_id = p_company),
  regola as (select * from public.hr_richieste_regole where company_id = p_company),
  candidati as (
    select u.responsabile_id as uid from persona, regola, public.company_uffici u
      join public.ufficio_membri m on m.ufficio_id = u.id
     where regola.responsabile_ufficio and u.company_id = p_company and u.attivo and m.profile_id = persona.user_id
    union
    select capo.user_id from persona, regola, public.external_teams s
      join public.squadre_componenti c on c.squadra_id = s.id
      join public.hr_profili capo on capo.id = s.responsabile_hr_profilo_id and capo.company_id = p_company and capo.attivo
     where regola.responsabile_squadra and s.company_id = p_company and s.is_active and s.kind = 'interna' and c.hr_profilo_id = persona.id)
  select c.uid from candidati c join public.profiles p on p.id = c.uid
   where p.company_id = p_company and not coalesce(p.is_blocked, false)
     and c.uid is distinct from (select user_id from persona)
     and not exists (select 1 from public.staff_permissions sp where sp.user_id = c.uid and sp.company_id = p_company and sp.sola_lettura)
$$;

create or replace function private.hr_puo_decidere(p_attore uuid, p_company uuid, p_profilo uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_attore is null or p_company is null then return null; end if;
  if p_attore = auth.uid() then
    if public.puo_modificare_persone(p_company) then return 'amministratore'; end if;
  elsif exists (select 1 from public.profiles where id = p_attore and not coalesce(is_blocked, false))
    and coalesce(public.has_permission_for_company(p_attore, 'can_edit_persone', p_company), false)
    and not exists (select 1 from public.staff_permissions where user_id = p_attore and company_id = p_company and sola_lettura) then
    return 'amministratore';
  end if;
  if p_attore in (select private.hr_responsabili_di(p_company, p_profilo)) then return 'responsabile'; end if;
  return null;
end $$;

-- Il corpo di oggi passa in private senza controllo dei permessi (lo fanno le funzioni pubbliche qui sotto) e con chi
-- decide come parametro. Il registro delle ore si legge dalla copia interna: un responsabile non può aprire le schede.
do $migrazione$
declare m record; v_def text; v_trovati integer;
begin
  if to_regprocedure('private.hr_decidi_richiesta(uuid,text,text,uuid)') is not null then return; end if;
  for m in select * from (values
    ('public.hr_proietta_richieste_persona(uuid,uuid,jsonb)', array[
      'FUNCTION public.hr_proietta_richieste_persona(', 'FUNCTION private.hr_proietta_richieste_interna(',
      'if auth.uid()is null or public.puo_vedere_persone(p_company)is distinct from true then raise exception ''Accesso non consentito''using errcode=''42501'';end if;', '']),
    ('public.hr_leggi_registro_personale(uuid,uuid,boolean)', array[
      'FUNCTION public.hr_leggi_registro_personale(', 'FUNCTION private.hr_leggi_registro_interno(',
      'if auth.uid()is null or public.puo_vedere_persone(p_company)is distinct from true then raise exception ''Accesso non consentito''using errcode=''42501'';end if;', '',
      'public.hr_proietta_richieste_persona(', 'private.hr_proietta_richieste_interna(']),
    ('public.hr_update_richiesta_stato(uuid,text,text)', array[
      'FUNCTION public.hr_update_richiesta_stato(p_richiesta_id uuid, p_stato text, p_note_risposta text DEFAULT NULL::text)',
      'FUNCTION private.hr_decidi_richiesta(p_richiesta_id uuid, p_stato text, p_note_risposta text, p_attore uuid)',
      'v_actor uuid := auth.uid();', 'v_actor uuid := p_attore;',
      'IF public.puo_modificare_persone(v_req.company_id) IS DISTINCT FROM true THEN', 'IF false THEN -- controllato da chi chiama',
      'public.hr_leggi_registro_personale(', 'private.hr_leggi_registro_interno('])
  ) as x(funzione, cambi) loop
    v_def := pg_get_functiondef(m.funzione::regprocedure);
    for i in 1 .. array_length(m.cambi, 1) by 2 loop
      v_trovati := (length(v_def) - length(replace(v_def, m.cambi[i], ''))) / length(m.cambi[i]);
      if v_trovati <> 1 then raise exception 'Funzione % diversa da quella attesa (% trovati): %', m.funzione, v_trovati, m.cambi[i]; end if;
      v_def := replace(v_def, m.cambi[i], m.cambi[i + 1]);
    end loop;
    execute v_def;
  end loop;
end $migrazione$;

-- ── Rettifica della timbratura ─────────────────────────────────────────────
create or replace function private.hr_applica_rettifica(p_id uuid, p_attore uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.hr_richieste%rowtype; prima record; ultima record; v_fatto jsonb := '[]'; v_ora timestamptz; v_id uuid; v_nota text; x record;
begin
  select * into r from public.hr_richieste where id = p_id for update;
  if r.tipo <> 'rettifica_timbratura' or r.stato <> 'approvata' or r.rettifica_applicata is not null
    or (r.rettifica_entrata is null and r.rettifica_uscita is null) then return; end if;
  v_nota := 'Rettifica approvata · ' || r.id::text;
  select id, tipo, "timestamp" ts into prima from public.hr_timbrature where profilo_id = r.profilo_id and company_id = r.company_id and data_evento = r.data_inizio order by "timestamp", id limit 1;
  select id, tipo, "timestamp" ts into ultima from public.hr_timbrature where profilo_id = r.profilo_id and company_id = r.company_id and data_evento = r.data_inizio order by "timestamp" desc, id desc limit 1;
  -- La prima entrata e l'ultima uscita del giorno: se ci sono si spostano, se mancano si aggiungono.
  for x in select * from (values ('entrata', r.rettifica_entrata, prima.id, prima.tipo, prima.ts), ('uscita', r.rettifica_uscita, ultima.id, ultima.tipo, ultima.ts)) v(tipo, ora, id, tipo_attuale, ts) where ora is not null loop
    v_ora := (r.data_inizio + x.ora) at time zone 'Europe/Rome';
    if v_ora > now() then raise exception 'L''orario richiesto è nel futuro'; end if;
    if x.tipo_attuale = x.tipo then
      update public.hr_timbrature set "timestamp" = v_ora, validata = true, validata_da = p_attore, note = concat_ws(' · ', nullif(note, ''), v_nota) where id = x.id;
      v_fatto := v_fatto || jsonb_build_array(jsonb_build_object('id', x.id, 'tipo', x.tipo, 'prima', x.ts, 'dopo', v_ora));
    else
      insert into public.hr_timbrature (company_id, profilo_id, tipo, "timestamp", fonte, note, validata, validata_da)
        values (r.company_id, r.profilo_id, x.tipo, v_ora, 'manuale', v_nota, true, p_attore) returning id into v_id;
      v_fatto := v_fatto || jsonb_build_array(jsonb_build_object('id', v_id, 'tipo', x.tipo, 'prima', null, 'dopo', v_ora));
    end if;
  end loop;
  -- L'entrata deve restare la prima e l'uscita l'ultima, altrimenti le ore del giorno non tornano.
  if (r.rettifica_entrata is not null and (select tipo from public.hr_timbrature where profilo_id = r.profilo_id and data_evento = r.data_inizio order by "timestamp", id limit 1) <> 'entrata')
    or (r.rettifica_uscita is not null and (select tipo from public.hr_timbrature where profilo_id = r.profilo_id and data_evento = r.data_inizio order by "timestamp" desc, id desc limit 1) <> 'uscita')
    or (r.rettifica_entrata is not null and exists (select 1 from public.hr_timbrature where profilo_id = r.profilo_id and data_evento = r.data_inizio and "timestamp" < (r.data_inizio + r.rettifica_entrata) at time zone 'Europe/Rome'))
    or (r.rettifica_uscita is not null and exists (select 1 from public.hr_timbrature where profilo_id = r.profilo_id and data_evento = r.data_inizio and "timestamp" > (r.data_inizio + r.rettifica_uscita) at time zone 'Europe/Rome')) then
    raise exception 'L''orario richiesto non torna con le altre timbrature del giorno: correggile dalla pagina Timbrature';
  end if;
  update public.hr_richieste set rettifica_applicata = v_fatto where id = r.id;
end $$;

-- Annullando l'approvazione la timbratura torna com'era, ma solo se nessuno l'ha più toccata dopo.
create or replace function private.hr_ripristina_rettifica(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.hr_richieste%rowtype; x jsonb;
begin
  select * into r from public.hr_richieste where id = p_id for update;
  if r.rettifica_applicata is null then return; end if;
  for x in select * from jsonb_array_elements(r.rettifica_applicata) loop
    if x->>'prima' is null then
      delete from public.hr_timbrature where id = (x->>'id')::uuid and company_id = r.company_id and "timestamp" = (x->>'dopo')::timestamptz;
    else
      update public.hr_timbrature set "timestamp" = (x->>'prima')::timestamptz, note = concat_ws(' · ', nullif(note, ''), 'Rettifica annullata')
        where id = (x->>'id')::uuid and company_id = r.company_id and "timestamp" = (x->>'dopo')::timestamptz;
    end if;
  end loop;
  update public.hr_richieste set rettifica_applicata = null where id = r.id;
end $$;

create or replace function public.hr_update_richiesta_stato(p_richiesta_id uuid, p_stato text, p_note_risposta text default null) returns jsonb
language plpgsql security definer set search_path = 'public', 'pg_temp' as $$
declare v_req public.hr_richieste%rowtype; v_ruolo text; v_esito jsonb;
begin
  if auth.uid() is null then raise exception 'Utente non autenticato'; end if;
  select * into v_req from public.hr_richieste where id = p_richiesta_id;
  if not found then raise exception 'Richiesta HR non trovata o non accessibile'; end if;
  v_ruolo := private.hr_puo_decidere(auth.uid(), v_req.company_id, v_req.profilo_id);
  if v_ruolo is null then raise exception 'Permessi insufficienti per approvare richieste HR'; end if;
  -- Un responsabile approva o rifiuta; annullare un'approvazione resta agli amministratori.
  if v_ruolo = 'responsabile' and p_stato not in ('approvata', 'rifiutata') then raise exception 'Solo un amministratore può annullare un''approvazione'; end if;
  v_esito := private.hr_decidi_richiesta(p_richiesta_id, p_stato, p_note_risposta, auth.uid());
  if p_stato = 'approvata' then perform private.hr_applica_rettifica(p_richiesta_id, auth.uid());
  else perform private.hr_ripristina_rettifica(p_richiesta_id); end if;
  return v_esito;
end $$;

-- ── Altre date ─────────────────────────────────────────────────────────────
create or replace function private.hr_periodo_it(p_dal date, p_al date) returns text language sql immutable set search_path = '' as
  $$ select to_char(p_dal, 'DD/MM') || case when p_al <> p_dal then ' → ' || to_char(p_al, 'DD/MM') else '' end $$;

create or replace function public.hr_richiesta_proponi_date(p_id uuid, p_dal date, p_al date, p_nota text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.hr_richieste%rowtype; v_utente uuid;
begin
  select * into r from public.hr_richieste where id = p_id for update;
  if not found or private.hr_puo_decidere(auth.uid(), r.company_id, r.profilo_id) is null then
    raise exception 'Permessi insufficienti per questa richiesta' using errcode = '42501';
  end if;
  if r.stato <> 'in_attesa' then raise exception 'La richiesta nel frattempo è cambiata: controlla l''elenco aggiornato'; end if;
  if r.tipo not in ('ferie', 'permesso', 'rol', 'congedo_studio', 'smart_working', 'trasferta', 'formazione', 'cambio_turno') then raise exception 'Per questo tipo di richiesta non si propongono altre date'; end if;
  if p_dal is null or p_al is null or p_al < p_dal or p_al - p_dal > 366 then raise exception 'Controlla le date proposte'; end if;
  if p_dal < (now() at time zone 'Europe/Rome')::date then raise exception 'Le date proposte sono già passate'; end if;
  if p_dal = r.data_inizio and p_al = r.data_fine then raise exception 'Sono le stesse date della richiesta'; end if;
  if r.ore_richieste is not null and p_al <> p_dal then raise exception 'La richiesta è a ore: proponi un giorno solo'; end if;
  select user_id into v_utente from public.hr_profili where id = r.profilo_id;
  if v_utente is null then raise exception 'Questa persona non usa l''app: accordatevi a voce e crea la richiesta con le date giuste'; end if;
  update public.hr_richieste set proposta_stato = 'in_attesa', proposta_inizio = p_dal, proposta_fine = p_al, proposta_nota = nullif(left(btrim(p_nota), 500), ''),
    proposta_da = auth.uid(), proposta_il = now(), updated_at = now() where id = r.id;
  begin
    perform public.create_notification(r.company_id, v_utente, 'hr_richiesta_esito', 'Ti propongono altre date: ' || private.hr_periodo_it(p_dal, p_al),
      left(coalesce(nullif(btrim(p_nota), ''), 'Avevi chiesto ' || private.hr_periodo_it(r.data_inizio, r.data_fine) || '. Apri per rispondere.'), 300), 'hr_richiesta', r.id, '/campo/ferie');
  exception when others then null; end;
end $$;

create or replace function public.hr_richiesta_rispondi_proposta(p_id uuid, p_accetta boolean, p_dal date, p_al date) returns text
language plpgsql security definer set search_path = '' as $$
declare r public.hr_richieste%rowtype; v_nome text; v_ruolo text;
begin
  select q.* into r from public.hr_richieste q join public.hr_profili p on p.id = q.profilo_id and p.company_id = q.company_id
   where q.id = p_id and p.user_id = auth.uid() for update of q;
  if not found or public.utente_bloccato() then raise exception 'Richiesta non trovata' using errcode = '42501'; end if;
  if p_accetta is null then raise exception 'Risposta mancante'; end if;
  -- Si accettano le date che si sono lette: se intanto la proposta è cambiata, si rilegge.
  if r.stato <> 'in_attesa' or r.proposta_stato is distinct from 'in_attesa' or r.proposta_inizio is distinct from p_dal or r.proposta_fine is distinct from p_al then
    raise exception 'La proposta nel frattempo è cambiata: rileggila';
  end if;
  if p_accetta then
    v_ruolo := private.hr_puo_decidere(r.proposta_da, r.company_id, r.profilo_id);
    if v_ruolo is null then raise exception 'Chi ha proposto le date non può più approvarle: chiedi all''ufficio'; end if;
    update public.hr_richieste set data_inizio = p_dal, data_fine = p_al, proposta_stato = 'accettata' where id = r.id;
    perform private.hr_decidi_richiesta(r.id, 'approvata', r.proposta_nota, r.proposta_da);
  else
    update public.hr_richieste set proposta_stato = 'rifiutata', updated_at = now() where id = r.id;
  end if;
  begin
    select btrim(concat_ws(' ', nome, cognome)) into v_nome from public.hr_profili where id = r.profilo_id;
    perform public.create_notification(r.company_id, r.proposta_da, 'hr_richiesta', v_nome || case when p_accetta then ' ha accettato le date' else ' non può in quelle date' end,
      private.hr_periodo_it(p_dal, p_al) || case when p_accetta then ' · richiesta approvata' else ' · la richiesta resta da decidere' end, 'hr_richiesta', r.id,
      case when public.has_permission_for_company(r.proposta_da, 'can_edit_persone', r.company_id) then '/azienda/personale?tab=richieste&hr_richiesta=' || r.id else '/campo/ferie' end);
  exception when others then null; end;
  return case when p_accetta then 'approvata' else 'in_attesa' end;
end $$;

-- ── Le richieste che decide un responsabile ────────────────────────────────
-- Motivo e allegato di malattia, infortunio, 104 e congedi di famiglia non passano: li vede solo l'amministrazione.
create or replace function private.hr_tipo_riservato(p_tipo text) returns boolean language sql immutable set search_path = '' as
  $$ select p_tipo in ('malattia', 'infortunio', 'legge_104', 'maternita', 'paternita', 'lutto') $$;

create or replace function public.hr_richieste_da_decidere() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_company uuid; v_esito jsonb;
begin
  select company_id into v_company from public.profiles where id = auth.uid() and not coalesce(is_blocked, false);
  -- Gli amministratori hanno già la loro pagina.
  if v_company is null or public.e_amministratore_di(v_company)
    or not exists (select 1 from public.hr_richieste_regole where company_id = v_company and (responsabile_ufficio or responsabile_squadra)) then return '[]'::jsonb; end if;
  with miei as materialized (
    select p.id, btrim(concat_ws(' ', p.nome, p.cognome)) nome from public.hr_profili p
     where p.company_id = v_company and p.attivo and auth.uid() in (select private.hr_responsabili_di(v_company, p.id)))
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'nome', m.nome, 'tipo', r.tipo, 'data_inizio', r.data_inizio, 'data_fine', r.data_fine,
      'ore_richieste', r.ore_richieste, 'motivo', case when private.hr_tipo_riservato(r.tipo) then null else r.motivo end, 'riservato', private.hr_tipo_riservato(r.tipo),
      'rettifica_entrata', r.rettifica_entrata, 'rettifica_uscita', r.rettifica_uscita,
      'proposta_stato', r.proposta_stato, 'proposta_inizio', r.proposta_inizio, 'proposta_fine', r.proposta_fine, 'created_at', r.created_at,
      'assenti', (select coalesce(jsonb_agg(jsonb_build_object('nome', m2.nome, 'dal', a.data_inizio, 'al', a.data_fine)), '[]'::jsonb)
        from public.hr_richieste a join miei m2 on m2.id = a.profilo_id
       where a.company_id = v_company and a.stato = 'approvata' and a.profilo_id <> r.profilo_id and a.data_inizio <= r.data_fine and a.data_fine >= r.data_inizio
         and a.tipo in ('ferie', 'permesso', 'rol', 'malattia', 'infortunio', 'legge_104', 'maternita', 'paternita', 'lutto', 'congedo_studio', 'sciopero')))
      order by r.data_inizio, r.id), '[]'::jsonb) into v_esito
    from public.hr_richieste r join miei m on m.id = r.profilo_id where r.company_id = v_company and r.stato = 'in_attesa';
  return v_esito;
end $$;

-- L'avviso di una richiesta nuova arriva anche ai responsabili, senza il motivo quando è riservato.
do $migrazione$
declare v_def text := pg_get_functiondef('public.notify_hr_richiesta()'::regprocedure); v_vecchio text := '  EXCEPTION WHEN OTHERS THEN'; v_trovati integer;
begin
  if position('hr_responsabili_di' in v_def) > 0 then return; end if;
  v_trovati := (length(v_def) - length(replace(v_def, v_vecchio, ''))) / length(v_vecchio);
  if v_trovati <> 1 then raise exception 'notify_hr_richiesta diversa da quella attesa (% trovati)', v_trovati; end if;
  execute replace(v_def, v_vecchio, '    PERFORM create_notification(NEW.company_id, resp.uid, ''hr_richiesta'', v_nome || '' — '' || v_tipo_label,
      CASE WHEN private.hr_tipo_riservato(NEW.tipo) THEN coalesce(v_periodo, v_tipo_label) ELSE v_body END, ''hr_richiesta'', NEW.id, ''/campo/ferie'')
    FROM private.hr_responsabili_di(NEW.company_id, NEW.profilo_id) AS resp(uid)
    WHERE NOT EXISTS (SELECT 1 FROM user_roles a WHERE a.user_id = resp.uid AND a.role = ''company_admin'');
' || v_vecchio);
end $migrazione$;

-- ── Promemoria ─────────────────────────────────────────────────────────────
create or replace function public.hr_richieste_promemoria() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_oggi date := (now() at time zone 'Europe/Rome')::date; n integer;
begin
  insert into public.notifications (company_id, user_id, type, title, body, entity_type, entity_id, action_url)
  select r.company_id, d.uid, 'hr_richiesta_promemoria',
    'Da decidere: ' || btrim(concat_ws(' ', p.nome, p.cognome)) || case when r.data_inizio = v_oggi + 1 then ', da domani' else ', fra 3 giorni' end,
    'La richiesta per ' || private.hr_periodo_it(r.data_inizio, r.data_fine) || ' aspetta ancora una risposta.', 'hr_richiesta', r.id,
    case when d.amministratore then '/azienda/personale?tab=richieste&hr_richiesta=' || r.id else '/campo/ferie' end
  from public.hr_richieste r
  join public.hr_profili p on p.id = r.profilo_id
  cross join lateral (
    select x.uid, bool_or(x.amministratore) amministratore from (
      select pr.id uid, true amministratore from public.profiles pr join public.user_roles ur on ur.user_id = pr.id and ur.role::text = 'company_admin'
       where pr.company_id = r.company_id and not coalesce(pr.is_blocked, false)
      union all select resp, false from private.hr_responsabili_di(r.company_id, r.profilo_id) resp) x
    where x.uid is distinct from p.user_id group by x.uid) d
  where r.stato = 'in_attesa' and r.data_inizio in (v_oggi + 1, v_oggi + 3)
    and (r.created_at at time zone 'Europe/Rome')::date < v_oggi
    -- Con altre date proposte la risposta la deve il dipendente.
    and r.proposta_stato is distinct from 'in_attesa'
    and not exists (select 1 from public.notifications g where g.user_id = d.uid and g.entity_id = r.id and g.type = 'hr_richiesta_promemoria'
      and (g.created_at at time zone 'Europe/Rome')::date = v_oggi);
  get diagnostics n = row_count;
  return n;
end $$;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('hr-richieste-promemoria', '47 6 * * *', 'select public.hr_richieste_promemoria()');
  end if;
end $$;

-- ── Allegati ───────────────────────────────────────────────────────────────
-- Percorso: azienda/persona/file. Li aprono la persona e chi gestisce il personale; un responsabile no.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('hr-richieste', 'hr-richieste', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.hr_richieste_file_consentito(p_percorso text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_company uuid; v_profilo uuid;
begin
  if auth.uid() is null or public.utente_bloccato() or p_percorso !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[^/]+$' then return false; end if;
  v_company := split_part(p_percorso, '/', 1)::uuid; v_profilo := split_part(p_percorso, '/', 2)::uuid;
  return exists (select 1 from public.hr_profili where id = v_profilo and company_id = v_company
    and (user_id = auth.uid() or public.puo_modificare_persone(v_company)));
exception when invalid_text_representation then return false;
end $$;
drop policy if exists hr_richieste_file_leggi on storage.objects;
create policy hr_richieste_file_leggi on storage.objects for select to authenticated
  using (case when bucket_id = 'hr-richieste' then public.hr_richieste_file_consentito(name) else false end);
drop policy if exists hr_richieste_file_carica on storage.objects;
create policy hr_richieste_file_carica on storage.objects for insert to authenticated
  with check (case when bucket_id = 'hr-richieste' then public.hr_richieste_file_consentito(name) else false end);

-- Il certificato spesso arriva il giorno dopo: si aggiunge anche a richiesta già decisa. Si cambia solo finché è in attesa.
create or replace function public.hr_richiesta_allega(p_id uuid, p_percorso text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.hr_richieste%rowtype;
begin
  select * into r from public.hr_richieste where id = p_id for update;
  if not found or r.profilo_id is null or p_percorso is null or not public.hr_richieste_file_consentito(p_percorso)
    or p_percorso not like r.company_id::text || '/' || r.profilo_id::text || '/%' then
    raise exception 'Non puoi allegare file a questa richiesta' using errcode = '42501';
  end if;
  if r.stato not in ('in_attesa', 'approvata') then raise exception 'La richiesta è chiusa: non si allegano più file'; end if;
  if r.allegato_url is not null and r.stato <> 'in_attesa' then raise exception 'C''è già un allegato'; end if;
  update public.hr_richieste set allegato_url = p_percorso, updated_at = now() where id = r.id;
end $$;

-- ── Permessi ───────────────────────────────────────────────────────────────
revoke all on function private.hr_richieste_campi_riservati(), private.hr_responsabili_di(uuid, uuid), private.hr_puo_decidere(uuid, uuid, uuid),
  private.hr_proietta_richieste_interna(uuid, uuid, jsonb), private.hr_leggi_registro_interno(uuid, uuid, boolean), private.hr_decidi_richiesta(uuid, text, text, uuid),
  private.hr_applica_rettifica(uuid, uuid), private.hr_ripristina_rettifica(uuid), private.hr_periodo_it(date, date), private.hr_tipo_riservato(text)
  from public, anon, authenticated;
revoke all on function public.hr_richieste_promemoria() from public, anon, authenticated;
revoke all on function public.hr_update_richiesta_stato(uuid, text, text), public.hr_richiesta_proponi_date(uuid, date, date, text), public.hr_richiesta_rispondi_proposta(uuid, boolean, date, date),
  public.hr_richieste_da_decidere(), public.hr_richieste_file_consentito(text), public.hr_richiesta_allega(uuid, text) from public, anon;
grant execute on function public.hr_update_richiesta_stato(uuid, text, text), public.hr_richiesta_proponi_date(uuid, date, date, text), public.hr_richiesta_rispondi_proposta(uuid, boolean, date, date),
  public.hr_richieste_da_decidere(), public.hr_richieste_file_consentito(text), public.hr_richiesta_allega(uuid, text) to authenticated, service_role;
