-- Ognuno sceglie quali avvisi ricevere, e dove (01/01/2027).
--
-- Una settantina di funzioni scrive in `notifications`; le preferenze le guardavano quattro. Scadenze dei mezzi e del
-- personale, pagamenti, fatture, rapportini, timbrature lontane, ticket non si potevano spegnere.
--
-- Invece di toccare settanta funzioni, la scelta vale nel punto in cui passano tutte:
-- 1. prima dell'inserimento (zz_avviso_scelto): se il gruppo è spento l'avviso nasce letto e archiviato. La riga
--    resta, perché molte funzioni la cercano per non ripetersi: scartarla le farebbe riprovare a ogni giro;
-- 2. prima della push (tg_notifica_push, e campo_push_invia per la chat): conta la scelta «Telefono» del gruppo.
--    Senza campanella non suona.
-- Chi non ha scelto niente riceve quello che riceveva. Un tipo che non sta in nessun gruppo (guasti, accesso,
-- approvazioni) arriva sempre. Il catalogo per le schermate è src/lib/notifiche/gruppiAvvisi.ts: si cambiano insieme,
-- `avvisiSceltiPerGruppo.test.ts` li confronta. Va applicata dopo 20300215090000_notifiche_telefono_complete.

set local lock_timeout = '3s';

alter table public.user_notification_preferences
  add column if not exists avvisi_gruppi jsonb not null default '{}'::jsonb;
comment on column public.user_notification_preferences.avvisi_gruppi is
  'Scelte per gruppo di avvisi, solo quelle cambiate: {"pagamenti": {"app": false, "push": true}}. Gruppi in private.gruppo_avviso.';

-- ─── Di che cosa parla un avviso ─────────────────────────────────────────────
create or replace function private.gruppo_avviso(p_tipo text, p_testo text default null)
returns text language sql immutable set search_path to '' as $$
  select case
    -- Le email dei contatti hanno lo stesso tipo dei messaggi: le distingue l'inizio del testo.
    when p_tipo = 'conversazione_messaggio' and p_testo like 'Email: %' then 'email'
    when p_tipo in ('conversazione_messaggio', 'whatsapp_risposta') then 'messaggi'
    when p_tipo in ('ticket', 'ticket_new', 'ticket_reply') then 'ticket'
    when p_tipo in ('task_assigned', 'task_sbloccata', 'task_area', 'generic') then 'attivita'
    when p_tipo in ('task_mention', 'order_note') then 'menzioni'
    when p_tipo in ('task_due') then 'attivita_scadenza'
    when p_tipo in ('task_overdue') then 'attivita_ritardo'
    when p_tipo in ('meta_lead_assigned', 'lead_ripresentato', 'lead_whatsapp_agente', 'attesa_operatore', 'prenotazione_pubblica', 'prenotazione_pubblica_modificata', 'prenotazione_pubblica_annullata') then 'contatti'
    when p_tipo in ('quote_signed', 'quote_refused', 'quote_expiring', 'quote_approval_requested', 'quote_approval_approved', 'quote_approval_rejected', 'quote_approval_counter_proposed', 'documento_firmato', 'documento_rifiutato', 'odv_approvato', 'odv_rifiutato', 'sal_firmato', 'verbale_firmato_cantiere') then 'preventivi'
    when p_tipo in ('programmazione', 'campo_assegnazione', 'campo_domani', 'campo_nota', 'campo_materiale', 'campo_rapportino_esito', 'campo_correzione_timbratura_esito', 'campo_spesa_esito') then 'lavoro'
    when p_tipo in ('campo_promemoria', 'campo_digest') then 'promemoria'
    when p_tipo in ('campo_rapportino_da_approvare', 'rapportino_inviato', 'campo_correzione_timbratura', 'campo_autoassegnazione', 'campo_spesa', 'campo_acquisto', 'mezzo_segnalazione', 'mezzo_al_volo', 'sicurezza_evento', 'intervento_finito') then 'cantiere'
    when p_tipo in ('campo_geofence', 'geofence_breach') then 'timbrature'
    when p_tipo in ('order', 'order_status_changed', 'margine_commessa', 'sottofase_in_ritardo') then 'commesse'
    when p_tipo in ('commessa_generale_avviso') then 'generali'
    when p_tipo in ('uscita_scaduta', 'uscita_preavviso', 'rata_scaduta', 'rata_preavviso', 'riba_in_arrivo', 'installment_due', 'due_date_approaching', 'ritenuta_garanzia_matura', 'cashflow_alert') then 'pagamenti'
    when p_tipo in ('fattura_ricevuta', 'warning') then 'fatture'
    when p_tipo in ('mezzo_scadenza') then 'mezzi'
    when p_tipo in ('hr_scadenza', 'hr_contratto_scadenza', 'hr_documento_operaio') then 'personale'
    when p_tipo in ('documento_azienda', 'sicurezza_scadenza', 'durc_expiry') then 'documenti'
    when p_tipo in ('hr_richiesta', 'hr_richiesta_promemoria') then 'richieste'
    when p_tipo in ('busta_paga', 'hr_richiesta_esito', 'hr_scadenza_mia') then 'mie_carte'
    when p_tipo in ('cron_failure', 'cron_effetto_mancante', 'outreach_poll_errore', 'outreach_risposta_email', 'outreach_riepilogo_giornaliero', 'outreach_casella_errore', 'outreach_casella_in_pausa', 'outreach_casella_reputazione', 'outreach_freno_rimbalzi') then 'tecnici'
  end;
$$;

-- ─── La scelta della persona ─────────────────────────────────────────────────
create or replace function private.avviso_scelto(p_user uuid, p_gruppo text, p_canale text)
returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce(
    (select case
        when p_canale = 'push' then (p.avvisi_gruppi -> p_gruppo ->> 'push')::boolean
        -- Il lavoro della persona resta in campanella; la chat ha il suo contatore.
        when p_gruppo in ('lavoro', 'chat') then true
        when p_gruppo = 'messaggi' then p.message_whatsapp_in_app
        when p_gruppo = 'email' then p.message_email_received_in_app
        when p_gruppo = 'attivita' then p.task_assigned_in_app
        when p_gruppo = 'attivita_scadenza' then p.task_due_soon_in_app
        when p_gruppo = 'attivita_ritardo' then p.task_overdue_in_app
        when p_gruppo = 'generali' then p.commesse_generali_in_app
        else (p.avvisi_gruppi -> p_gruppo ->> 'app')::boolean
      end
      from public.user_notification_preferences p where p.user_id = p_user),
    -- Di serie: in campanella tutto; sul telefono non le scadenze amministrative, che arrivano a decine.
    p_canale = 'app' or p_gruppo not in ('commesse', 'pagamenti', 'fatture', 'mezzi', 'personale', 'documenti', 'tecnici'));
$$;

revoke all on function private.gruppo_avviso(text, text) from public, anon, authenticated;
revoke all on function private.avviso_scelto(uuid, text, text) from public, anon, authenticated;

-- ─── Campanella ──────────────────────────────────────────────────────────────
create or replace function private.avviso_scelto_guardia()
returns trigger language plpgsql security definer set search_path to '' as $$
declare v_gruppo text := private.gruppo_avviso(new.type, new.body);
begin
  if v_gruppo is not null and not private.avviso_scelto(new.user_id, v_gruppo, 'app') then
    new.is_read := true;
    new.is_dismissed := true;
  end if;
  return new;
exception when others then
  -- Una preferenza illeggibile non deve far perdere l'avviso, né fermare chi lo crea.
  raise warning 'avviso_scelto_guardia: %', sqlerrm;
  return new;
end $$;
revoke all on function private.avviso_scelto_guardia() from public, anon, authenticated;

drop trigger if exists zz_avviso_scelto on public.notifications;
create trigger zz_avviso_scelto
  before insert on public.notifications
  for each row
  -- I promemoria con una coda propria hanno già i loro canali, scelti dalla persona.
  when (new.programmazione_consegne is null and new.is_dismissed is not true)
  execute function private.avviso_scelto_guardia();

-- ─── Telefono ────────────────────────────────────────────────────────────────
create or replace function public.tg_notifica_push()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  v_titolo text := new.title; v_testo text := coalesce(new.body, '');
  v_gruppo text := private.gruppo_avviso(new.type, new.body);
begin
  if not public.utente_ha_dispositivi(new.user_id) or public.utente_in_silenzio(new.user_id) then
    return new;
  end if;
  begin
    if v_gruppo is null then
      if new.type not like 'campo_%' then return new; end if;
    elsif not private.avviso_scelto(new.user_id, v_gruppo, 'push') then
      return new;
    end if;
    if new.type in ('hr_richiesta', 'hr_richiesta_esito') and coalesce(
         (select private.hr_tipo_riservato(r.tipo) from public.hr_richieste r where r.id = new.entity_id), true) then
      v_titolo := case new.type when 'hr_richiesta' then 'Nuova richiesta del personale' else 'Risposta alla tua richiesta' end;
      v_testo := 'Apri l''app per i dettagli.';
    end if;
    perform public.campo_push_invia(
      array[new.user_id],
      v_titolo,
      v_testo,
      public.link_notifica_per_utente(new.user_id, new.action_url),
      -- Un'etichetta per cosa: due conversazioni non si sostituiscono a vicenda. Le menzioni non hanno un'entità:
      -- senza l'id dell'avviso la seconda cancellerebbe la prima. Le scadenze che uno accende arrivano a decine nello
      -- stesso giro: un'etichetta sola, sullo schermo resta l'ultima.
      case when v_gruppo in ('commesse', 'pagamenti', 'fatture', 'mezzi', 'personale', 'documenti', 'tecnici') then 'gruppo:' || v_gruppo
           else new.type || coalesce(':' || coalesce(new.entity_id, case when new.type = 'task_mention' then new.id end)::text, '') end
    );
  exception when others then
    raise warning 'tg_notifica_push: %', sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function public.tg_notifica_push() from public, anon, authenticated;

-- Tutti i tipi: quali suonano lo decide la scelta della persona, non più un elenco nel trigger.
drop trigger if exists trg_notifica_push on public.notifications;
create trigger trg_notifica_push
  after insert on public.notifications
  for each row
  when (new.is_dismissed is not true and new.programmazione_consegne is null)
  execute function public.tg_notifica_push();

-- La chat non passa dalla campanella: la scelta si applica qui, dove si conoscono i destinatari.
create or replace function public.campo_push_invia(p_user_ids uuid[], p_title text, p_body text, p_url text, p_tag text default 'campo')
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_secret text; v_ids uuid[] := p_user_ids;
begin
  if p_tag like 'campo_chat:%' then
    select array_agg(x) into v_ids from unnest(p_user_ids) x where private.avviso_scelto(x, 'chat', 'push');
  end if;
  if v_ids is null or array_length(v_ids, 1) is null then return; end if;
  -- Stesso segreto che usano gli altri cron per parlare con le edge (INTERNAL_CRON_SECRET).
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'silvio_internal_cron_secret' limit 1;
  if v_secret is null then return; end if;
  perform net.http_post(
    url := 'https://rsbrguhkodgnqfomrevo.supabase.co/functions/v1/push-notifica',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    body := jsonb_build_object('user_ids', to_jsonb(v_ids), 'title', p_title, 'body', coalesce(p_body, ''), 'url', coalesce(p_url, '/campo'), 'tag', p_tag),
    timeout_milliseconds := 8000
  );
exception when others then
  raise notice 'campo_push_invia: %', sqlerrm;
end $$;
revoke all on function public.campo_push_invia(uuid[], text, text, text, text) from public, anon, authenticated;
