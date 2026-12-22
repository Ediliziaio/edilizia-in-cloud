-- «Tutto, ma proprio tutto» (22/12/2026): l'archivio completo dell'azienda, dati e file,
-- preparato dal server. NON applicata: va applicata insieme al deploy di `esporta-tutto`.
--
-- Che cosa esce lo decide il catalogo del backup (admin_catalogo_backup): una tabella nuova
-- entra da sola. Si tolgono, col motivo scritto in private.esporta_tutto_esclusa():
--   · credenziali e codici dei link; · note e lavoro interno della piattaforma;
--   · ciò che un amministratore non vede nemmeno nell'app (caselle personali, chat fra
--     colleghi, conversazioni private con l'AI). L'archivio non deve aggirare quei limiti.
-- Il browser non tocca niente di tutto questo: passa dalla edge function, che ricontrolla
-- a ogni richiesta che chi chiede sia amministratore di QUELL'azienda.

create table if not exists public.esportazioni_azienda (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies(id) on delete cascade,
  richiesta_da uuid,
  stato        text not null default 'in_corso'
               check (stato in ('in_corso', 'pronta', 'errore', 'annullata', 'scaduta')),
  creata_il    timestamptz not null default now(),
  finita_il    timestamptz,
  scade_il     timestamptz,
  piano        jsonb not null default '[]'::jsonb,
  lavoro       jsonb not null default '{}'::jsonb,
  tabelle      jsonb not null default '{}'::jsonb,
  parti        jsonb not null default '[]'::jsonb,
  mancanti     jsonb not null default '[]'::jsonb,
  file_attesi  bigint,
  byte_attesi  bigint,
  presa        uuid,
  presa_fino   timestamptz,
  tentativi    integer not null default 0,
  file_tolti   boolean not null default false
);
create unique index if not exists esportazioni_azienda_una_in_corso
  on public.esportazioni_azienda (company_id) where stato = 'in_corso';
create index if not exists esportazioni_azienda_recenti
  on public.esportazioni_azienda (company_id, creata_il desc);

-- Nessuna regola di proposito: la legge e la scrive solo il server.
alter table public.esportazioni_azienda enable row level security;
revoke all on public.esportazioni_azienda from public, anon, authenticated;
grant select, insert, update, delete on public.esportazioni_azienda to service_role;

insert into storage.buckets (id, name, public, file_size_limit)
values ('esportazioni-azienda', 'esportazioni-azienda', false, 157286400)
on conflict (id) do nothing;

-- ── Chi ─────────────────────────────────────────────────────────────────────
create or replace function private.esporta_tutto_amministra(p_utente uuid, p_azienda uuid)
returns boolean language sql stable security definer set search_path to '' as $f$
  select exists (
    select 1 from public.profiles p
     where p.id = p_utente and not coalesce(p.is_blocked, false)
       and (
         public.has_role(p.id, 'super_admin'::public.app_role)
         or (p.company_id = p_azienda and public.has_role(p.id, 'company_admin'::public.app_role))
         or exists (select 1 from public.multi_company_access m
                     where m.user_id = p.id and m.company_id = p_azienda
                       and m.access_role::text = 'company_admin' and m.status = 'active'
                       and (m.expires_at is null or m.expires_at > now()))));
$f$;

-- ── Che cosa ────────────────────────────────────────────────────────────────
create or replace function private.esporta_tutto_esclusa(p_tabella text)
returns text language sql immutable set search_path to '' as $f$
  select case
    when p_tabella ~ '(_tokens|_vectors|_embeddings|_connections|_credentials)$'
      or p_tabella ~ '^(integration|bank_saltedge|cassa_in_cloud_(webhooks|punti_vendita)|webhook)'
      or p_tabella in ('api_keys', 'billing_integrations', 'sms_provider_config', 'sms_telnyx_accounts',
        'telegram_bot_configs', 'messaging_whatsapp_config', 'ai_elevenlabs_config', 'campo_link_accesso',
        'tesserini_codici', 'commessa_qr_cantiere', 'automation_webhook_endpoints', 'mcp_oauth_grants',
        'public_chatbot_settings', 'meta_conversion_pixel', 'giornale_invii_dl', 'push_subscriptions')
      then 'accessi e codici'
    when p_tabella ~ '^(admin_|agenzia_|aedix_|outreach_|referral_|sa_|cs_|mkt_|distyra_|internal_(a|call|outbound)|lifecycle_|superadmin_|subscription_|esportazioni_)'
      or p_tabella in ('company_notes', 'company_status_events', 'company_tags', 'company_addons_log',
        'company_billing_overrides', 'company_feature_overrides', 'dunning_attempts', 'feature_bundles',
        'health_score_history', 'customer_health_history', 'nps_surveys', 'topup_outbox', 'whatsapp_credit_topups',
        'wa_routing_errors', 'sdi_provider_responses', 'plan_feature_defaults', 'playbook_executions',
        'render_economics_alerts', 'onboarding_task', 'modulo_richieste_attivazione', 'free_signup_audit',
        'ops_completezza_storico', 'demo_scenario_eventi', 'quote_demo_memory', 'ai_kb_external_sources',
        'ai_crediti_illimitati', 'product_events', 'support_conversations', 'ad_spend_guard',
        'openapi_document_requests', 'commercial_resource_audit', 'campaign_events', 'listino_modelli_installazioni')
      then 'lavoro interno della piattaforma'
    when p_tabella ~ '^(ai_persona_|ai_memory|ai_brain_chat|internal_chat_|apple_calendar|google_calendar|outlook_calendar|commessa_bozze|silvio_(user|folders|reminders|canali|memory|correzioni))'
      or p_tabella in ('email_outbox', 'email_threads', 'email_labels', 'email_inbox_labels', 'email_attachments',
        'email_message_activity', 'email_documento_estratto', 'email_evento_bozza', 'email_opportunita_bozza',
        'email_scadenza_bozza', 'email_accessi', 'email_correzioni', 'email_regole', 'chat_notifications',
        'notifiche_preferenze', 'task_saved_views', 'task_office_mentions', 'gare_saved_searches',
        'gare_tender_preferences', 'reporting_preferences', 'preventivo_copy_requests', 'user_messaging_channels',
        'arrivi_posizione', 'computo_modelli_lavoro', 'sync_ricevute')
      or p_tabella ~ '^company_openwa_'
      then 'personale: non la vede nemmeno un amministratore'
    when p_tabella ~ '(_queue|_jobs|_leases|_locks|_tentativi|_tombstones|_event_keys|_rate_limit|_lock_resets|_reminders_sent)$'
      or p_tabella in ('ai_provider_requests', 'system_email_sends', 'bulk_scheduler_deliveries',
        'bulk_scheduler_runs', 'ticket_read_status', 'note_cantiere_letture', 'ai_attivita_live',
        'ai_fish_events', 'ai_fish_rates', 'ai_fish_tool_results')
      then 'coda o registro tecnico'
  end;
$f$;

create or replace function private.esporta_tutto_riservata(p_colonna text, p_tipo text)
returns boolean language sql immutable set search_path to '' as $f$
  select p_tipo in ('bytea', 'tsvector', 'vector', 'halfvec', 'extensions.vector', 'public.vector')
      or p_colonna ~* 'embedding'
      or (p_tipo !~ '^(smallint|integer|bigint|numeric|real|double|boolean|date|timestamp|time)'
          and p_colonna ~* '(token|secret|passw|api_?key|key_hash|private_key|encrypted|credential|_enc$|(^|_)nonce(_|$)|(^|_)otp(_|$)|(^|_)pin(_|$)|sessione_firma)');
$f$;

-- Una cella di CSV: niente formule che Excel eseguirebbe, niente firme nei link temporanei.
create or replace function private.esporta_tutto_cella(p text)
returns text language sql immutable parallel safe set search_path to '' as $f$
  select case when v ~ '[";\n\r]' then '"' || replace(v, '"', '""') || '"' else v end
    from (select case when t ~ '^[=@\t\r]' or (t ~ '^[+-]' and t !~ '^[+-]?[0-9.,\s]+$') then '''' || t else t end v
            from (select case when strpos(p, 'token=') > 0
                              then regexp_replace(p, '([?&]token=)[A-Za-z0-9._-]+', '\1riservato', 'g')
                              else coalesce(p, '') end t) a) b;
$f$;

create or replace function private.esporta_tutto_json(p text)
returns text language sql immutable parallel safe set search_path to '' as $f$
  select case when p ~* '(token|secret|passw|api_?key|private_key|credential)'
    then regexp_replace(p, '("[^"]*(?:token|secret|passw|api_?key|private_key|credential)[^"]*"\s*:\s*)"(?:[^"\\]|\\.)*"', '\1"riservato"', 'gi')
    else p end;
$f$;

-- ── La richiesta ────────────────────────────────────────────────────────────
create or replace function public.esporta_tutto_consentita(p_azienda uuid, p_utente uuid)
returns boolean language sql stable security definer set search_path to '' as $f$
  select private.esporta_tutto_amministra(p_utente, p_azienda);
$f$;

create or replace function public.esporta_tutto_avvia(p_azienda uuid, p_utente uuid)
returns uuid language plpgsql security definer set search_path to '' as $f$
declare v_id uuid; v_piano jsonb; v_nome text;
begin
  if not private.esporta_tutto_amministra(p_utente, p_azienda) then
    raise exception 'Solo un amministratore dell''azienda può preparare l''archivio completo' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('esporta-tutto:' || p_azienda::text, 0));
  select e.id into v_id from public.esportazioni_azienda e where e.company_id = p_azienda and e.stato = 'in_corso';
  if v_id is not null then return v_id; end if;

  select jsonb_agg(jsonb_build_object('tabella', k.tabella, 'filtro',
           '(' || k.filtro || ')' || case k.tabella
             when 'email_inbox' then ' and t.user_id is null and not coalesce(t.is_personale, false)'
             when 'email_folders' then ' and t.user_id is null' else '' end) order by k.tabella)
    into v_piano
    from (select c.tabella, c.filtro from public.admin_catalogo_backup() c
          union all
          -- Fuori dal backup, ma un amministratore li legge nell'app.
          select r.t, 't.company_id = $1' from (values ('company_activity_log'), ('user_audit_log')) r(t)
           where not exists (select 1 from public.admin_catalogo_backup() c where c.tabella = r.t)) k
   where private.esporta_tutto_esclusa(k.tabella) is null;

  -- Un archivio alla volta: quello di prima lascia il posto (i file li toglie il giro).
  update public.esportazioni_azienda set stato = 'scaduta' where company_id = p_azienda and stato = 'pronta';
  insert into public.esportazioni_azienda (company_id, richiesta_da, piano)
  values (p_azienda, p_utente, coalesce(v_piano, '[]'::jsonb)) returning id into v_id;

  insert into public.user_audit_log (company_id, actor_id, action, details, is_impersonated)
  values (p_azienda, p_utente, 'crm_exported',
          jsonb_build_object('oggetto', 'archivio_azienda', 'formato', 'zip', 'righe', 0,
                             'filtri', jsonb_build_object('completo', true, 'esportazione', v_id)),
          public.has_role(p_utente, 'super_admin'::public.app_role));

  select coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), 'Un amministratore')
    into v_nome from public.profiles p where p.id = p_utente;
  insert into public.notifications (company_id, user_id, type, title, body, action_url)
  select distinct p_azienda, a.utente, 'esporta_tutto', 'Richiesto l''archivio completo dell''azienda',
         v_nome || ' sta preparando una copia di tutti i dati e i file.', '/azienda/impostazioni/esporta-dati'
    from (select p.id utente from public.profiles p
           where p.company_id = p_azienda and public.has_role(p.id, 'company_admin'::public.app_role)
          union select m.user_id from public.multi_company_access m where m.company_id = p_azienda) a
   where a.utente <> p_utente and private.esporta_tutto_amministra(a.utente, p_azienda)
     and not public.has_role(a.utente, 'super_admin'::public.app_role);
  return v_id;
end $f$;

-- Prende in carico il lavoro: due giri sovrapposti non preparano lo stesso zip.
create or replace function public.esporta_tutto_prendi(p_id uuid)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare r public.esportazioni_azienda;
begin
  update public.esportazioni_azienda e
     set presa = gen_random_uuid(), presa_fino = now() + interval '7 minutes', tentativi = e.tentativi + 1
   where e.id = p_id and e.stato = 'in_corso' and (e.presa_fino is null or e.presa_fino < now())
  returning * into r;
  if r.id is null then return null; end if;
  if r.tentativi > 5 then
    update public.esportazioni_azienda set stato = 'errore', finita_il = now(), presa = null, presa_fino = null where id = p_id;
    insert into public.notifications (company_id, user_id, type, title, body, action_url)
    select r.company_id, r.richiesta_da, 'esporta_tutto', 'Archivio completo non riuscito',
           'La preparazione si è fermata. Puoi riprovare dalla pagina Esporta i dati.', '/azienda/impostazioni/esporta-dati'
     where r.richiesta_da is not null;
    return null;
  end if;
  return jsonb_build_object('presa', r.presa, 'company_id', r.company_id, 'lavoro', r.lavoro, 'creata_il', r.creata_il,
    'tabelle', (select coalesce(jsonb_agg(x->>'tabella'), '[]'::jsonb) from jsonb_array_elements(r.piano) x),
    'parti', jsonb_array_length(r.parti), 'esiti', r.tabelle, 'mancanti', jsonb_array_length(r.mancanti),
    'file_attesi', r.file_attesi, 'azienda', (select c.name from public.companies c where c.id = r.company_id));
end $f$;

-- Salva un passo già caricato. false: annullata, o presa da un altro giro.
create or replace function public.esporta_tutto_salva(
  p_id uuid, p_presa uuid, p_lavoro jsonb, p_parte jsonb, p_tabelle jsonb, p_mancanti jsonb, p_finita boolean)
returns boolean language plpgsql security definer set search_path to '' as $f$
declare r public.esportazioni_azienda;
begin
  update public.esportazioni_azienda e
     set lavoro = p_lavoro, tentativi = 0, presa = null, presa_fino = null,
         parti = case when p_parte is null then e.parti else e.parti || jsonb_build_array(p_parte) end,
         tabelle = e.tabelle || coalesce(p_tabelle, '{}'::jsonb),
         mancanti = e.mancanti || coalesce(p_mancanti, '[]'::jsonb),
         stato = case when p_finita then 'pronta' else e.stato end,
         finita_il = case when p_finita then now() end,
         scade_il = case when p_finita then now() + interval '7 days' end
   where e.id = p_id and e.presa = p_presa and e.stato = 'in_corso'
  returning * into r;
  if r.id is null then return false; end if;
  if p_finita and r.richiesta_da is not null then
    insert into public.notifications (company_id, user_id, type, title, body, action_url)
    values (r.company_id, r.richiesta_da, 'esporta_tutto', 'Archivio completo pronto',
            'Puoi scaricarlo per 7 giorni dalla pagina Esporta i dati.', '/azienda/impostazioni/esporta-dati');
  end if;
  return true;
end $f$;

-- Un blocco di una tabella, già in CSV: il testo passa nello zip senza riaprirlo.
create or replace function public.esporta_tutto_blocco(p_id uuid, p_tabella text, p_dopo text, p_limite integer)
returns jsonb language plpgsql stable security definer set search_path to 'public' set timezone to 'Europe/Rome' as $f$
declare v_azienda uuid; v_filtro text; v_tipo_id text; v_testa text; v_celle text; v_ordine text; r jsonb; v_attese bigint;
begin
  select e.company_id, x->>'filtro' into v_azienda, v_filtro
    from public.esportazioni_azienda e, jsonb_array_elements(e.piano) x
   where e.id = p_id and e.stato = 'in_corso' and x->>'tabella' = p_tabella;
  if v_filtro is null then raise exception 'Tabella % fuori dal piano', p_tabella; end if;

  select string_agg(private.esporta_tutto_cella(a.attname::text), ';' order by a.attnum),
         string_agg(format(case when format_type(a.atttypid, null) in ('json', 'jsonb')
                                then 'private.esporta_tutto_cella(private.esporta_tutto_json(b.%I::text))'
                                else 'private.esporta_tutto_cella(b.%I::text)' end, a.attname), ',' order by a.attnum),
         max(format_type(a.atttypid, a.atttypmod)) filter (where a.attname = 'id')
    into v_testa, v_celle, v_tipo_id
    from pg_attribute a
   where a.attrelid = format('public.%I', p_tabella)::regclass and a.attnum > 0 and not a.attisdropped
     and not private.esporta_tutto_riservata(a.attname::text, format_type(a.atttypid, null));
  if v_testa is null then return jsonb_build_object('n', 0, 'attese', 0, 'finito', true, 'testo', ''); end if;

  if p_dopo is null then
    execute format('select count(*) from public.%I t where %s', p_tabella, v_filtro) into v_attese using v_azienda;
    if v_attese = 0 then return jsonb_build_object('n', 0, 'attese', 0, 'finito', true, 'testo', ''); end if;
  end if;

  v_ordine := case when v_tipo_id is null then 'b.n' else 'b.id' end;
  execute format($q$
    with b as (select t.*%5$s from public.%1$I t where (%2$s) %3$s)
    select jsonb_build_object('testo', string_agg(array_to_string(array[%4$s], ';'), E'\r\n' order by %6$s) || E'\r\n',
                              'n', count(*), 'ultimo', %7$s) from b $q$,
    p_tabella, v_filtro,
    case when v_tipo_id is null then '' else
      format('and ($2::text is null or t.id > $2::%s) order by t.id limit $3', v_tipo_id) end,
    v_celle, case when v_tipo_id is null then ', row_number() over () n' else '' end, v_ordine,
    case when v_tipo_id is null then 'null' else '(array_agg(b.id order by b.id desc))[1]::text' end)
  into r using v_azienda, p_dopo, greatest(1, least(p_limite, 5000));

  return r || jsonb_build_object('testa', v_testa, 'attese', v_attese,
                                 'finito', v_tipo_id is null or (r->>'n')::int < greatest(1, least(p_limite, 5000)));
end $f$;

-- ── I file ──────────────────────────────────────────────────────────────────
-- Contenitori che non escono: copie nostre, caselle e chat personali, passaggi temporanei.
create or replace function private.esporta_tutto_bucket_escluso(p_bucket text)
returns boolean language sql immutable set search_path to '' as $f$
  select p_bucket in ('company-exports', 'esportazioni-azienda', 'gdpr-exports', 'silvio-uploads', 'email-attachments',
    'openwa-media', 'company-openwa-media', 'outreach-attachments', 'mcp-pdf-chat', 'contacts-tmp', 'listini-tmp',
    'platform-support-files', 'controllo-gestione-exports', 'planimetria-video-demo');
$f$;

create or replace function private.esporta_tutto_oggetti(p_azienda uuid, p_fino timestamptz)
returns table (chiave text, bucket text, nome text, byte bigint)
language sql stable security definer set search_path to '' as $f$
  select (o.bucket_id || '/' || o.name) collate "C", o.bucket_id, o.name, coalesce((o.metadata->>'size')::bigint, 0)
    from storage.objects o
   where not private.esporta_tutto_bucket_escluso(o.bucket_id) and o.created_at <= p_fino
     and o.name !~ '(^|/)\.emptyFolderPlaceholder$'
     and (
       split_part(o.name, '/', 1) = p_azienda::text
       or (o.bucket_id = 'documenti-smart' and o.name like 'captures/' || p_azienda::text || '/%')
       or (o.bucket_id = 'quote-pdfs' and o.name like 'bagno/' || p_azienda::text || '/%')
       or split_part(o.name, '/', case when o.name like 'orders/%' then 2 else 1 end)
            in (select c.id::text from public.orders c where c.company_id = p_azienda)
       or (o.bucket_id = 'ticket-attachments'
           and split_part(o.name, '/', 1) in (select k.id::text from public.tickets k where k.company_id = p_azienda))
       or (o.bucket_id in ('campo-audio', 'campo-foto')
           and split_part(o.name, '/', 1) in (select p.id::text from public.profiles p where p.company_id = p_azienda))
     );
$f$;

create or replace function public.esporta_tutto_conta_file(p_id uuid)
returns bigint language plpgsql security definer set search_path to '' as $f$
declare v_n bigint; v_b bigint;
begin
  select count(*), coalesce(sum(f.byte), 0) into v_n, v_b
    from public.esportazioni_azienda e, lateral private.esporta_tutto_oggetti(e.company_id, e.creata_il) f where e.id = p_id;
  update public.esportazioni_azienda set file_attesi = v_n, byte_attesi = v_b where id = p_id;
  return v_n;
end $f$;

create or replace function public.esporta_tutto_file(p_id uuid, p_dopo text, p_limite integer)
returns jsonb language sql stable security definer set search_path to '' as $f$
  with e as (select company_id, creata_il from public.esportazioni_azienda where id = p_id and stato = 'in_corso'),
  f as (select x.* from e, lateral private.esporta_tutto_oggetti(e.company_id, e.creata_il) x
         where p_dopo is null or x.chiave > p_dopo collate "C" order by x.chiave limit greatest(1, least(p_limite, 1000)))
  select coalesce(jsonb_agg(jsonb_build_object('chiave', f.chiave, 'bucket', f.bucket, 'nome', f.nome, 'byte', f.byte,
           'commessa', c.etichetta) order by f.chiave), '[]'::jsonb)
    from f left join lateral (
      select concat_ws(' - ', nullif(o.order_code, ''), nullif(o.client_name, '')) etichetta
        from unnest(string_to_array(f.nome, '/')) s(v)
        join public.orders o on o.id = case when s.v ~ '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$' then s.v::uuid end
       where o.company_id = (select company_id from e) limit 1) c on true;
$f$;

-- ── Il giro: riprende chi si è fermato, toglie gli archivi scaduti ──────────
create or replace function public.esporta_tutto_da_fare()
returns jsonb language plpgsql security definer set search_path to '' as $f$
begin
  update public.esportazioni_azienda set stato = 'scaduta' where stato = 'pronta' and scade_il < now();
  return jsonb_build_object(
    'riprendere', (select coalesce(jsonb_agg(e.id), '[]'::jsonb) from public.esportazioni_azienda e
                    where e.stato = 'in_corso' and (e.presa_fino is null or e.presa_fino < now())),
    'togliere', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'company_id', x.company_id)), '[]'::jsonb)
                   from (select e.id, e.company_id from public.esportazioni_azienda e
                          where not e.file_tolti and e.stato in ('scaduta', 'annullata', 'errore')
                            and (e.presa_fino is null or e.presa_fino < now()) order by e.creata_il limit 5) x));
end $f$;

do $g$ declare f text; begin
  foreach f in array array[
    'private.esporta_tutto_amministra(uuid, uuid)', 'private.esporta_tutto_esclusa(text)',
    'private.esporta_tutto_riservata(text, text)', 'private.esporta_tutto_cella(text)', 'private.esporta_tutto_json(text)',
    'private.esporta_tutto_bucket_escluso(text)', 'private.esporta_tutto_oggetti(uuid, timestamptz)',
    'public.esporta_tutto_consentita(uuid, uuid)', 'public.esporta_tutto_avvia(uuid, uuid)', 'public.esporta_tutto_prendi(uuid)',
    'public.esporta_tutto_salva(uuid, uuid, jsonb, jsonb, jsonb, jsonb, boolean)',
    'public.esporta_tutto_blocco(uuid, text, text, integer)', 'public.esporta_tutto_conta_file(uuid)',
    'public.esporta_tutto_file(uuid, text, integer)', 'public.esporta_tutto_da_fare()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f like 'public.%' then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $g$;
