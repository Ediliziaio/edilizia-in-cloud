-- «Vedi come»: l'amministratore vede il gestionale come una persona della sua azienda, in sola lettura.
--
-- Applicata in produzione il 30/12/2026. Prima questa, poi 20300202100100 (l'interruttore). Da rilanciare solo fuori
-- dalla fascia 07:00-09:30 UTC: i CREATE POLICY tengono un lock su auth per la durata della transazione.
--
-- Come funziona. L'amministratore continua a usare il SUO token. Ogni richiesta porta l'intestazione `x-visita`
-- (numero e segreto della visita). Prima di eseguirla il database controlla che la visita sia aperta, sua e verso
-- una persona consentita; poi, solo per quella transazione, mette la persona al posto suo in `request.jwt.claims`
-- e rende la transazione di sola lettura. Regole di riga e funzioni rispondono quindi come alla persona.
-- Nessun token della persona viene mai creato: una edge function o lo storage non possono scambiarli.

set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- ── Registro ────────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.visite_persona (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  -- Niente chiave verso profiles: il registro resta anche se uno dei due account viene cancellato.
  admin_id uuid not null,
  admin_nome text not null,
  persona_id uuid not null,
  persona_nome text not null,
  sessione_id uuid not null,
  segreto_hash text not null,
  iniziata_il timestamptz not null default now(),
  scade_il timestamptz not null,
  finita_il timestamptz,
  motivo_fine text check (motivo_fine in ('uscita', 'sostituita')),
  check (scade_il > iniziata_il),
  check ((finita_il is null) = (motivo_fine is null))
);
create index if not exists visite_persona_azienda_idx on public.visite_persona (company_id, iniziata_il desc);
create index if not exists visite_persona_aperte_idx on public.visite_persona (admin_id) where finita_il is null;

alter table public.visite_persona enable row level security;
revoke all on public.visite_persona from public, anon, authenticated;
-- Senza segreto e sessione: un select("*") dal browser fallisce per tutti. Si scrive solo dalle funzioni.
grant select (id, company_id, admin_id, admin_nome, persona_id, persona_nome, iniziata_il, scade_il, finita_il, motivo_fine)
  on public.visite_persona to authenticated;
grant all on public.visite_persona to service_role;

drop policy if exists visite_persona_amministratori on public.visite_persona;
create policy visite_persona_amministratori on public.visite_persona for select to authenticated
  using (public.e_amministratore_di(company_id));

-- ── Chi può vedere chi ──────────────────────────────────────────────────────────────────────────────────────
-- Vuoto = consentito. Altrimenti il motivo, in parole semplici: lo legge l'amministratore.
create or replace function private.visita_rifiuto(p_admin uuid, p_company uuid, p_persona uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare v_ruoli text[]; v_profilo record;
begin
  if p_admin is null or p_company is null or p_persona is null then return 'Persona non trovata.'; end if;

  -- Chi guarda: amministratore di QUESTA azienda, non bloccato. Il superadmin ha già il suo ingresso.
  if exists (select 1 from public.user_roles r where r.user_id = p_admin and r.role = 'super_admin')
     or not exists (
       select 1 from public.profiles p
        where p.id = p_admin and not coalesce(p.is_blocked, false)
          and ((p.company_id = p_company and exists (
                 select 1 from public.user_roles r where r.user_id = p.id and r.role = 'company_admin'))
            or exists (select 1 from public.multi_company_access m
                        where m.user_id = p.id and m.company_id = p_company and m.access_role = 'company_admin'
                          and m.status = 'active' and (m.expires_at is null or m.expires_at > now())))) then
    return 'Solo un amministratore dell''azienda può vedere il gestionale come un''altra persona.';
  end if;
  if p_admin = p_persona then return 'Sei tu: stai già vedendo quello che vedi.'; end if;

  select p.company_id, coalesce(p.is_blocked, false) as bloccato into v_profilo
    from public.profiles p where p.id = p_persona;
  -- Una persona di un'altra azienda risponde come una che non esiste.
  if not found or v_profilo.company_id is distinct from p_company then return 'Persona non trovata.'; end if;
  if v_profilo.bloccato or not exists (
       select 1 from auth.users u where u.id = p_persona and u.deleted_at is null
          and (u.banned_until is null or u.banned_until <= now())) then
    return 'Questa persona non può entrare nel gestionale: l''accesso è bloccato.';
  end if;

  select coalesce(array_agg(r.role::text), '{}') into v_ruoli from public.user_roles r where r.user_id = p_persona;
  if v_ruoli && array['company_admin', 'super_admin']
     or exists (select 1 from public.multi_company_access m where m.user_id = p_persona and m.company_id = p_company
                 and m.access_role = 'company_admin' and m.status = 'active' and (m.expires_at is null or m.expires_at > now())) then
    return 'È un amministratore: vede già tutto quello che vedi tu.';
  end if;
  -- Elenco chiuso: un ruolo nuovo, o di piattaforma, resta fuori finché qualcuno non lo aggiunge qui.
  if cardinality(v_ruoli) = 0
     or not v_ruoli <@ array['company_staff', 'salesperson', 'call_center', 'employee', 'subcontractor', 'worker'] then
    return 'Funziona solo con le persone che lavorano in azienda.';
  end if;
  if exists (select 1 from public.multi_company_access m where m.user_id = p_persona and m.company_id <> p_company
              and m.status = 'active' and (m.expires_at is null or m.expires_at > now()))
     or exists (select 1 from public.accountant_firm_members f where f.user_id = p_persona and f.status = 'active')
     or exists (select 1 from public.employees e where e.user_id = p_persona and e.company_id <> p_company) then
    return 'Questa persona lavora anche per un''altra azienda: non si può vedere quello che vede.';
  end if;
  return null;
end $$;

-- ── La visita in corso ──────────────────────────────────────────────────────────────────────────────────────
-- `visita` nelle claims la scrive solo private.visita_applica: Supabase Auth non mette mai quel nome in un token.
create or replace function private.in_visita() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ? 'visita', false)
$$;

-- Funzioni che girano da proprietario e restituiscono posta, chat o conversazioni con Silvio: le regole di riga
-- qui sotto non le fermano, quindi non si chiamano durante una visita. Una nuova va aggiunta qui.
create or replace function private.visita_rpc_personale(p_nome text) returns boolean
language sql immutable set search_path = '' as $$
  select p_nome ~ '^(commercial_guard_rpc_|commercial_raw_rpc_|silvio_|email_imap_|email_oauth_|mcp_)'
      or p_nome = any (array[
        'get_internal_chat_sidebar_state', 'email_search_recipients', 'email_learning_dashboard',
        'email_ai_cascade_stats', 'bonifica_overview', 'controllo_documento_email', 'commercial_unresolved_replies',
        'commercial_email_uncertain', 'visita_inizia', 'graphql'])
$$;

create or replace function private.visita_applica(p_intestazione text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  v_admin uuid := auth.uid(); v public.visite_persona; v_utente record; v_pezzi text[] := string_to_array(p_intestazione, '.');
  v_percorso text := coalesce(current_setting('request.path', true), '');
begin
  -- Prima di tutto: da qui in poi la transazione non può più scrivere, e nessuno può riaprirla.
  perform set_config('transaction_read_only', 'on', true);

  if v_admin is null or v_claims ->> 'role' is distinct from 'authenticated'
     or cardinality(v_pezzi) <> 2 or v_pezzi[1] !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    raise exception 'VISITA_FINITA' using errcode = 'PT403';
  end if;
  select * into v from public.visite_persona x
   where x.id = v_pezzi[1]::uuid and x.admin_id = v_admin and x.finita_il is null and x.scade_il > now()
     and x.segreto_hash = encode(sha256(convert_to(v_pezzi[2], 'UTF8')), 'hex')
     and x.sessione_id::text = v_claims ->> 'session_id';
  -- Il controllo si rifà a ogni richiesta: una persona bloccata o un amministratore declassato chiudono la visita.
  if v.id is null
     or not exists (select 1 from auth.sessions s where s.id = v.sessione_id and s.user_id = v_admin)
     or private.visita_rifiuto(v_admin, v.company_id, v.persona_id) is not null then
    raise exception 'VISITA_FINITA' using errcode = 'PT403';
  end if;
  -- Il percorso arriva com'è scritto nell'indirizzo: «silvio%5Flista» è la stessa funzione. I nomi veri non hanno mai
  -- caratteri codificati, quindi un percorso che ne ha non passa.
  if position('%' in v_percorso) > 0
     or private.visita_rpc_personale(substring(v_percorso from '/rpc/+([^/?]+)')) then
    raise exception 'Parte personale: non si vede con «Vedi come».' using errcode = 'PT403', hint = 'VISITA_PERSONALE';
  end if;

  select u.id, u.email, u.phone, u.raw_app_meta_data, u.raw_user_meta_data into v_utente from auth.users u where u.id = v.persona_id;
  -- Le claims si riscrivono da zero: niente dell'amministratore deve restare.
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', jsonb_build_object(
    'sub', v_utente.id, 'role', 'authenticated', 'aud', 'authenticated', 'email', coalesce(v_utente.email, ''),
    'phone', coalesce(v_utente.phone, ''), 'app_metadata', coalesce(v_utente.raw_app_meta_data, '{}'),
    'user_metadata', coalesce(v_utente.raw_user_meta_data, '{}'), 'aal', coalesce(v_claims ->> 'aal', 'aal1'),
    'exp', v_claims -> 'exp', 'iat', v_claims -> 'iat',
    'visita', jsonb_build_object('id', v.id, 'admin', v.admin_id, 'scade', v.scade_il))::text, true);
end $$;

-- La chiama PostgREST prima di OGNI richiesta, dopo averla accesa con 20300202100100. Senza intestazione non fa
-- niente e non legge tabelle: è la strada di tutti gli altri.
create or replace function public.prima_della_richiesta() returns void
language plpgsql set search_path = '' as $$
begin
  if position('"x-visita"' in coalesce(current_setting('request.headers', true), '')) = 0 then return; end if;
  if current_user <> 'authenticated' then raise exception 'VISITA_FINITA' using errcode = 'PT403'; end if;
  perform private.visita_applica(coalesce(current_setting('request.headers', true)::json ->> 'x-visita', ''));
end $$;

-- ── Entrare, uscire, sapere dove si è ───────────────────────────────────────────────────────────────────────
create or replace function public.visita_inizia(p_company uuid, p_persona uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_admin uuid := auth.uid(); v_rifiuto text; v_id uuid; v_scade timestamptz := now() + interval '30 minutes';
  v_segreto text := encode(extensions.gen_random_bytes(32), 'hex'); v_sessione uuid; v_utente jsonb; v_nome text;
begin
  if v_admin is null or private.in_visita() then raise exception 'Non consentito.' using errcode = '42501'; end if;
  v_rifiuto := private.visita_rifiuto(v_admin, p_company, p_persona);
  if v_rifiuto is not null then raise exception '%', v_rifiuto using errcode = '42501'; end if;
  begin v_sessione := (auth.jwt() ->> 'session_id')::uuid; exception when others then v_sessione := null; end;
  if v_sessione is null then raise exception 'Esci e rientra nel gestionale, poi riprova.' using errcode = '42501'; end if;

  -- Una visita alla volta per amministratore.
  perform pg_advisory_xact_lock(hashtextextended('visita:' || v_admin, 0));
  update public.visite_persona set finita_il = now(), motivo_fine = 'sostituita'
   where admin_id = v_admin and finita_il is null and scade_il > now();

  select coalesce(nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), p.email, 'Persona') into v_nome
    from public.profiles p where p.id = p_persona;
  insert into public.visite_persona (company_id, admin_id, admin_nome, persona_id, persona_nome, sessione_id, segreto_hash, scade_il)
  select p_company, v_admin, coalesce(nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), p.email, 'Amministratore'),
         p_persona, v_nome, v_sessione, encode(sha256(convert_to(v_segreto, 'UTF8')), 'hex'), v_scade
    from public.profiles p where p.id = v_admin
  returning id into v_id;

  select jsonb_build_object('id', u.id, 'aud', 'authenticated', 'role', 'authenticated', 'email', u.email, 'phone', u.phone,
           'app_metadata', coalesce(u.raw_app_meta_data, '{}'), 'user_metadata', coalesce(u.raw_user_meta_data, '{}'),
           'created_at', u.created_at, 'email_confirmed_at', u.email_confirmed_at) into v_utente
    from auth.users u where u.id = p_persona;
  return jsonb_build_object('id', v_id, 'segreto', v_segreto, 'scade_il', v_scade, 'nome', v_nome, 'utente', v_utente,
    'ruoli', (select jsonb_agg(r.role) from public.user_roles r where r.user_id = p_persona));
end $$;

create or replace function public.visita_termina(p_visita uuid) returns void
language sql security definer set search_path = '' as $$
  update public.visite_persona set finita_il = now(), motivo_fine = 'uscita'
   where id = p_visita and admin_id = auth.uid() and finita_il is null and scade_il > now()
$$;

-- L'app la chiama appena entrata: se non risponde con la persona giusta e in sola lettura, esce subito.
create or replace function public.visita_stato() returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('persona', auth.uid(), 'in_visita', private.in_visita(),
    'sola_lettura', current_setting('transaction_read_only') = 'on')
$$;

-- Per spegnere il pulsante prima del clic, con il motivo.
create or replace function public.visita_possibile(p_company uuid, p_persona uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when public.e_amministratore_di(p_company)
    then private.visita_rifiuto(auth.uid(), p_company, p_persona) else 'Non consentito.' end
$$;

-- I file: lo storage non passa da PostgREST e risponderebbe all'amministratore. L'app chiede prima qui, con le
-- regole di storage applicate alla persona, quali file lei può aprire.
create or replace function public.visita_file_leggibili(p_bucket text, p_percorsi text[]) returns setof text
language sql stable set search_path = '' as $$
  select o.name from storage.objects o
   where o.bucket_id = p_bucket and o.name = any (p_percorsi[1:500])
     and p_bucket not in ('email-attachments', 'silvio-uploads', 'mcp-pdf-chat')
$$;

revoke all on function private.visita_rifiuto(uuid, uuid, uuid), private.visita_applica(text),
  private.in_visita(), private.visita_rpc_personale(text) from public, anon;
grant execute on function private.visita_applica(text), private.in_visita() to authenticated, service_role;
revoke all on function public.visita_inizia(uuid, uuid), public.visita_termina(uuid), public.visita_stato(),
  public.visita_possibile(uuid, uuid), public.visita_file_leggibili(text, text[]) from public, anon;
grant execute on function public.visita_inizia(uuid, uuid), public.visita_termina(uuid), public.visita_stato(),
  public.visita_possibile(uuid, uuid), public.visita_file_leggibili(text, text[]) to authenticated;
-- Questa deve poterla eseguire ogni ruolo con cui PostgREST lavora, anche anon: non è SECURITY DEFINER, non
-- restituisce niente e ad anon rifiuta l'intestazione.
revoke all on function public.prima_della_richiesta() from public;
grant execute on function public.prima_della_richiesta() to anon, authenticated, service_role;

-- ── Le cose personali ───────────────────────────────────────────────────────────────────────────────────────
-- Regole restrittive che valgono solo durante una visita: per tutti gli altri il controllo è una costante vera,
-- calcolata una volta per lettura. HR e cedolini non ci sono: un amministratore li vede già dalla sua utenza.
do $$
declare v_tab text; v_regola text;
begin
  foreach v_tab in array array[
    'email_attachments', 'email_labels', 'email_inbox_labels', 'email_threads', 'email_outbox', 'email_oauth_connections',
    'email_studio_items', 'email_message_activity', 'internal_chat_channels', 'internal_chat_messages',
    'internal_chat_members', 'chat_notifications', 'ai_persona_sessions', 'ai_persona_messages', 'ai_brain_chat_summaries',
    'lucia_conversations', 'silvio_tool_steps', 'silvio_folders', 'silvio_morning_briefings', 'silvio_user_preferences',
    'totp_secrets', 'totp_backup_codes', 'push_tokens', 'push_subscriptions', 'mcp_oauth_grants',
    'google_calendar_settings', 'outlook_calendar_connections', 'outlook_calendar_events', 'outlook_calendars_cache',
    'apple_calendar_settings', 'apple_calendar_event_map', 'email_inbox', 'notifications']
  loop
    -- L'unica nata in produzione senza un file: ricostruendo il database da zero non c'è, e non c'è niente da proteggere.
    if v_tab = 'email_message_activity' and to_regclass('public.email_message_activity') is null then continue; end if;
    if to_regclass('public.' || v_tab) is null then raise exception 'Tabella personale non trovata: %', v_tab; end if;
    v_regola := case v_tab
      -- La casella condivisa dell'azienda si vede; la posta della persona no.
      when 'email_inbox' then '(not (select private.in_visita())) or user_id is null'
      when 'notifications' then '(not (select private.in_visita())) or type <> ''email_alert'''
      else 'not (select private.in_visita())' end;
    execute format('drop policy if exists visita_parte_personale on public.%I', v_tab);
    execute format('create policy visita_parte_personale on public.%I as restrictive for select to authenticated using (%s)', v_tab, v_regola);
  end loop;
end $$;
