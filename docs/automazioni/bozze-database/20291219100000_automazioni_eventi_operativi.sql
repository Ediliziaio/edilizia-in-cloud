-- BOZZA — NON APPLICATA. Sta fuori da supabase/migrations di proposito: un file in
-- quella cartella va in produzione al primo push (vedi CLAUDE.md). Per applicarla:
-- provarla, poi apply_migration, riallineare la versione e solo allora copiarla in
-- supabase/migrations con lo stesso numero.
--
-- Cosa fa: collega alle automazioni gli avvisi operativi che oggi finiscono solo in
-- campanella. È tutta ADDITIVA: nuove funzioni e nuovi trigger AFTER, più la
-- sostituzione di UNA funzione (fire_hr_assenza_automation). Non riscrive nessuna
-- delle funzioni grandi esistenti (fire_marketing_automation, campo_promemoria,
-- mezzi_segnalazione_avvisa, sottofasi_ritardo_avvisa…): si aggancia accanto.
--
-- Ogni emissione passa da automazione_evento_operativo(), che non lancia mai:
-- un errore nell'evento non blocca il salvataggio del rapportino, della variante, ecc.
--
-- Provata in locale con un Postgres di prova (schema ridotto): vedi
-- docs/automazioni/simulazioni/README.md. NON provata sul database vero.

-- ─────────────────────────────────────────────────────────────────────────────
-- 0. Un solo punto di scrittura, che non lancia mai e non crea doppioni
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.automazione_evento_operativo(
  p_company uuid, p_event text, p_entity_id text, p_entity_type text,
  p_payload jsonb, p_dedup text default null
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_company is null or p_entity_id is null or p_event is null then return; end if;
  insert into public.automation_trigger_events (company_id, trigger_event, entity_id, entity_type, payload, dedup_key)
  values (p_company, p_event, p_entity_id, p_entity_type, coalesce(p_payload, '{}'::jsonb),
          case when p_dedup is null then null else md5(p_company::text || '|' || p_event || '|' || p_dedup) end)
  on conflict (dedup_key) where dedup_key is not null do nothing;
exception when others then
  raise log 'automazione_evento_operativo(%) error: %', p_event, sqlerrm;
end $$;
revoke all on function public.automazione_evento_operativo(uuid, text, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.automazione_evento_operativo(uuid, text, text, text, jsonb, text) to service_role;

-- Il mezzo come record che può entrare in un flusso (guasti e scadenze dei mezzi).
-- Si conserva la regola esistente e si aggiunge soltanto il tipo nuovo.
do $$ declare rule text; begin
  select pg_get_expr(conbin, conrelid) into rule from pg_constraint
   where conrelid = 'public.automation_enrollments'::regclass
     and conname = 'automation_enrollments_entity_type_check';
  if rule is not null and position('''mezzo''' in rule) = 0 then
    alter table public.automation_enrollments drop constraint automation_enrollments_entity_type_check;
    execute 'alter table public.automation_enrollments add constraint automation_enrollments_entity_type_check check ((' || rule || ') or entity_type in (''mezzo''))';
  end if;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Ferie e permessi: la richiesta vera sta in hr_richieste
-- ─────────────────────────────────────────────────────────────────────────────
-- Il tipo di assenza è un dato personale (malattia, infortunio…): nei flussi entra
-- solo una categoria non sensibile. Tutto ciò che non è ferie o permesso è «altro».
create or replace function public.automazione_categoria_assenza(p_tipo text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case lower(coalesce(p_tipo, ''))
    when 'ferie' then 'ferie'
    when 'permesso' then 'permesso'
    when 'rol' then 'permesso'
    else 'altro' end
$$;
revoke all on function public.automazione_categoria_assenza(text) from public, anon, authenticated;
grant execute on function public.automazione_categoria_assenza(text) to service_role;

create or replace function public.fire_hr_richiesta_automation() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  _nome text; _cognome text; _evento text; _payload jsonb;
begin
  -- Solo le richieste di assenza. Straordinari, rimborsi, trasferte, cambio turno,
  -- smart working, rettifiche e segnalazioni non sono ferie.
  if lower(coalesce(new.tipo, '')) in ('straordinario', 'cambio_turno', 'rimborso', 'smart_working', 'trasferta', 'rettifica', 'segnalazione') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if coalesce(new.stato, 'in_attesa') <> 'in_attesa' then return new; end if;
    _evento := 'leave_requested';
  elsif new.stato is distinct from old.stato and new.stato in ('approvata', 'rifiutata') then
    _evento := 'leave_request_decided';
  else
    return new;
  end if;

  select nome, cognome into _nome, _cognome from public.hr_profili where id = new.profilo_id;
  _payload := jsonb_build_object(
    'richiesta_id', new.id,
    'hr_profilo_id', new.profilo_id,
    'first_name', coalesce(_nome, ''),
    'last_name', coalesce(_cognome, ''),
    'dipendente.nome', trim(coalesce(_nome, '') || ' ' || coalesce(_cognome, '')),
    'tipo', public.automazione_categoria_assenza(new.tipo),
    'data_inizio', new.data_inizio,
    'data_fine', new.data_fine,
    'giorni', (new.data_fine - new.data_inizio) + 1,
    'stato', new.stato,
    -- «status» è la chiave che legge il filtro «Solo quando diventa» del trigger
    'status', new.stato,
    -- chiavi col punto = variabili {{richiesta.X}} / {{dipendente.X}} nei messaggi
    'richiesta.id', new.id,
    'richiesta.tipo', public.automazione_categoria_assenza(new.tipo),
    'richiesta.data_inizio', to_char(new.data_inizio, 'DD/MM/YYYY'),
    'richiesta.data_fine', to_char(new.data_fine, 'DD/MM/YYYY'),
    'richiesta.giorni', (new.data_fine - new.data_inizio) + 1,
    'richiesta.stato', new.stato,
    'dipendente.first_name', coalesce(_nome, ''),
    'dipendente.last_name', coalesce(_cognome, '')
  );
  perform public.automazione_evento_operativo(
    new.company_id, _evento, new.id::text, 'leave_request', _payload,
    'hr_richiesta:' || new.id::text || ':' || coalesce(new.stato, 'in_attesa'));
  return new;
exception when others then
  raise log 'fire_hr_richiesta_automation error: %', sqlerrm;
  return new;
end $$;

drop trigger if exists trg_hr_richiesta_automation on public.hr_richieste;
create trigger trg_hr_richiesta_automation
  after insert or update of stato on public.hr_richieste
  for each row execute function public.fire_hr_richiesta_automation();

-- L'assenza che l'ufficio registra a calendario NON è una richiesta: evento suo,
-- con la sola categoria. Prima usciva come «ferie richieste» con il tipo in chiaro
-- (malattia, infortunio, maternità…).
create or replace function public.fire_hr_assenza_automation() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare _nome text;
begin
  if new.company_id is null then return new; end if;
  select trim(coalesce(nome, '') || ' ' || coalesce(cognome, '')) into _nome
    from public.hr_profili where id = new.hr_profilo_id;
  perform public.automazione_evento_operativo(
    new.company_id, 'absence_registered', new.hr_profilo_id::text, 'employee',
    jsonb_build_object(
      'assenza_id', new.id,
      'dipendente.nome', coalesce(_nome, ''),
      'tipo', public.automazione_categoria_assenza(new.tipo),
      'data_inizio', new.data_inizio,
      'data_fine', new.data_fine,
      'giorni', new.giorni),
    'hr_assenza:' || new.id::text);
  return new;
exception when others then
  raise log 'fire_hr_assenza_automation error: %', sqlerrm;
  return new;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Appuntamenti senza contatto: oggi non fanno partire niente
-- ─────────────────────────────────────────────────────────────────────────────
-- fire_marketing_automation esce subito se manca il contatto. Qui si copre solo
-- quel caso, con lo stesso dato dell'evento e l'appuntamento come record.
-- I passi che scrivono al cliente non troveranno un destinatario; attività e
-- avvisi interni funzionano.
create or replace function public.fire_appointment_senza_contatto_automation() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare _evento text;
begin
  if new.contact_id is not null or new.company_id is null then return new; end if;
  if tg_op = 'INSERT' then
    _evento := 'appointment_booked';
  elsif old.status is distinct from new.status then
    _evento := case
      when new.status in ('cancelled', 'canceled', 'annullato') then 'appointment_canceled'
      when new.status in ('confirmed', 'confermato') then 'appointment_confirmed'
      when new.status in ('completed', 'completato') then 'appointment_completed'
      when new.status in ('no_show', 'no-show', 'noshow') then 'appointment_no_show'
      else 'appointment_status_changed' end;
  else
    return new;
  end if;
  perform public.automazione_evento_operativo(
    new.company_id, _evento, new.id::text, 'appointment',
    jsonb_build_object(
      'appointment_id', new.id, 'title', new.title, 'status', new.status,
      'old_status', case when tg_op = 'UPDATE' then old.status else null end,
      'appointment_type', new.appointment_type,
      'date', new.appointment_date, 'time', left(new.appointment_time::text, 5),
      'calendar_id', new.calendar_id, 'senza_contatto', true));
  return new;
exception when others then
  raise log 'fire_appointment_senza_contatto_automation error: %', sqlerrm;
  return new;
end $$;

drop trigger if exists trg_appointment_senza_contatto_automation on public.appointments;
create trigger trg_appointment_senza_contatto_automation
  after insert or update of status on public.appointments
  for each row execute function public.fire_appointment_senza_contatto_automation();

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Rapportini: inviato, approvato, rifiutato, corretto dopo l'approvazione
-- ─────────────────────────────────────────────────────────────────────────────
-- Il record del flusso è la commessa (come per «fase completata»). Nel dato non
-- entrano costi né presenze: solo ciò che serve a riconoscere il rapportino.
create or replace function public.fire_campo_rapportino_automation() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare _evento text;
begin
  if new.annullato_at is not null then return new; end if;
  if tg_op = 'UPDATE' and new.stato is not distinct from old.stato then return new; end if;
  _evento := case new.stato
    when 'inviato' then 'report_submitted'
    when 'approvato' then 'report_approved'
    when 'rifiutato' then 'report_rejected'
    else null end;
  if _evento is null then return new; end if;
  perform public.automazione_evento_operativo(
    new.company_id, _evento, new.order_id::text, 'order',
    jsonb_build_object(
      'rapportino_id', new.id, 'order_id', new.order_id,
      'data_lavoro', new.data_lavoro, 'stato', new.stato,
      'motivo_rifiuto', case when new.stato = 'rifiutato' then new.motivo_rifiuto else null end,
      'ore_lavorate', new.ore_lavorate,
      'lavoro_completato', coalesce(new.lavoro_completato, false),
      'autore_user_id', new.user_id,
      'rapportino.id', new.id,
      'rapportino.data', to_char(new.data_lavoro, 'DD/MM/YYYY'),
      'rapportino.stato', new.stato,
      'rapportino.motivo_rifiuto', case when new.stato = 'rifiutato' then coalesce(new.motivo_rifiuto, '') else '' end),
    'rapportino:' || new.id::text || ':' || new.stato || ':' || coalesce(new.updated_at::text, ''));
  return new;
exception when others then
  raise log 'fire_campo_rapportino_automation error: %', sqlerrm;
  return new;
end $$;

drop trigger if exists trg_campo_rapportino_automation on public.campo_rapportini;
create trigger trg_campo_rapportino_automation
  after insert or update of stato on public.campo_rapportini
  for each row execute function public.fire_campo_rapportino_automation();

create or replace function public.fire_rapportino_corretto_automation() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.automazione_evento_operativo(
    new.company_id, 'report_corrected', new.order_id::text, 'order',
    jsonb_build_object(
      'rapportino_id', new.rapportino_id, 'order_id', new.order_id,
      'motivo', new.motivo, 'corretto_da', new.fatta_da_nome, 'corretto_il', new.fatta_il,
      -- solo i NOMI dei campi cambiati: i valori possono contenere ore e costi
      'campi_cambiati', (select coalesce(jsonb_agg(k order by k), '[]'::jsonb) from jsonb_object_keys(coalesce(new.dopo, '{}'::jsonb)) k),
      'rapportino.id', new.rapportino_id,
      'rapportino.motivo_correzione', coalesce(new.motivo, ''),
      'rapportino.corretto_da', coalesce(new.fatta_da_nome, '')),
    'rapportino_modifica:' || new.id::text);
  return new;
exception when others then
  raise log 'fire_rapportino_corretto_automation error: %', sqlerrm;
  return new;
end $$;

drop trigger if exists trg_rapportino_corretto_automation on public.rapportino_modifiche;
create trigger trg_rapportino_corretto_automation
  after insert on public.rapportino_modifiche
  for each row execute function public.fire_rapportino_corretto_automation();

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Varianti: nasce, viene mandata al cliente, approvata, rifiutata, annullata
-- ─────────────────────────────────────────────────────────────────────────────
-- Senza importo nel dato dell'evento: chi ha il permesso lo legge dalla variante.
create or replace function public.fire_ordine_variazione_automation() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return new; end if;
  perform public.automazione_evento_operativo(
    new.company_id, 'variation_status_changed', new.order_id::text, 'order',
    jsonb_build_object(
      'ordini_variazione_id', new.id, 'order_id', new.order_id,
      'numero_odv', new.numero_odv, 'titolo', new.titolo,
      'status', new.status,
      'old_status', case when tg_op = 'UPDATE' then old.status else null end,
      'impatto_giorni', new.impatto_giorni,
      'link_expires_at', new.link_expires_at,
      'approval_channel', new.approval_channel,
      'variante.id', new.id,
      'variante.numero', new.numero_odv,
      'variante.titolo', new.titolo,
      'variante.stato', new.status,
      'variante.stato_precedente', coalesce(case when tg_op = 'UPDATE' then old.status end, ''),
      'variante.giorni', new.impatto_giorni),
    'variante:' || new.id::text || ':' || new.status || ':' || coalesce(case when tg_op = 'UPDATE' then old.status end, 'nuova'));
  return new;
exception when others then
  raise log 'fire_ordine_variazione_automation error: %', sqlerrm;
  return new;
end $$;

drop trigger if exists trg_ordine_variazione_automation on public.ordini_variazione;
create trigger trg_ordine_variazione_automation
  after insert or update of status on public.ordini_variazione
  for each row execute function public.fire_ordine_variazione_automation();

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Misure cambiate DOPO la conferma (l'ordine al fornitore può essere già partito)
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.fire_misure_cambiate_automation() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.evento <> 'modificato' or coalesce(new.stato_prima, '') <> 'confermato' then return new; end if;
  perform public.automazione_evento_operativo(
    new.company_id, 'measures_changed_after_confirmation', new.order_id::text, 'order',
    jsonb_build_object(
      'order_id', new.order_id, 'order_item_id', new.order_item_id,
      'survey_id', new.survey_id,
      'misure_prima', new.misure_prima, 'misure_dopo', new.misure_dopo,
      'stato_dopo', new.stato_dopo, 'cambiate_il', new.created_at),
    'misure:' || new.id::text);
  return new;
exception when others then
  raise log 'fire_misure_cambiate_automation error: %', sqlerrm;
  return new;
end $$;

drop trigger if exists trg_misure_cambiate_automation on public.order_item_misure_storico;
create trigger trg_misure_cambiate_automation
  after insert on public.order_item_misure_storico
  for each row execute function public.fire_misure_cambiate_automation();

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. Collaudo / verbale di consegna: chiuso, e firmato dal cliente
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.fire_collaudo_automation() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare _evento text;
begin
  if old.finalized_at is null and new.finalized_at is not null then
    _evento := 'acceptance_report_finalized';
  elsif old.firma_cliente_at is null and new.firma_cliente_at is not null then
    _evento := 'acceptance_report_signed';
  else
    return new;
  end if;
  perform public.automazione_evento_operativo(
    new.company_id, _evento, new.order_id::text, 'order',
    jsonb_build_object(
      'verbale_id', new.id, 'order_id', new.order_id,
      -- positive | reserves | negative
      'esito', new.content ->> 'outcome',
      'versione', new.version,
      'chiuso_il', new.finalized_at,
      'firmato_il', new.firma_cliente_at,
      'firmato_da', new.firma_cliente_nome,
      'collaudo.id', new.id,
      'collaudo.esito', coalesce(new.content ->> 'outcome', ''),
      'collaudo.firmato_da', coalesce(new.firma_cliente_nome, '')),
    'collaudo:' || new.id::text || ':' || _evento);
  return new;
exception when others then
  raise log 'fire_collaudo_automation error: %', sqlerrm;
  return new;
end $$;

drop trigger if exists trg_collaudo_automation on public.order_acceptance_reports;
create trigger trg_collaudo_automation
  after update of finalized_at, firma_cliente_at on public.order_acceptance_reports
  for each row execute function public.fire_collaudo_automation();

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. Mezzi: guasto o danno segnalato
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.fire_mezzo_segnalazione_automation() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare _nome text; _targa text;
begin
  if new.tipo not in ('guasto', 'danno') then return new; end if;
  select nome, targa into _nome, _targa from public.mezzi where id = new.mezzo_id;
  perform public.automazione_evento_operativo(
    new.company_id, 'vehicle_fault_reported', new.mezzo_id::text, 'mezzo',
    jsonb_build_object(
      'segnalazione_id', new.id, 'mezzo_id', new.mezzo_id,
      'mezzo.nome', coalesce(_nome, ''), 'mezzo.targa', coalesce(_targa, ''),
      'tipo', new.tipo, 'descrizione', new.descrizione,
      'contatore', new.contatore, 'segnalato_il', new.created_at,
      'segnalazione.tipo', new.tipo,
      'segnalazione.descrizione', coalesce(new.descrizione, '')),
    'mezzo_segnalazione:' || new.id::text);
  return new;
exception when others then
  raise log 'fire_mezzo_segnalazione_automation error: %', sqlerrm;
  return new;
end $$;

drop trigger if exists trg_mezzo_segnalazione_automation on public.mezzi_segnalazioni;
create trigger trg_mezzo_segnalazione_automation
  after insert on public.mezzi_segnalazioni
  for each row execute function public.fire_mezzo_segnalazione_automation();

-- ─────────────────────────────────────────────────────────────────────────────
-- 8. Lavorazione in ritardo
-- ─────────────────────────────────────────────────────────────────────────────
-- sottofasi_ritardo_avvisa() segna ritardo_avvisato_il quando manda la campanella:
-- lo stesso momento fa partire l'evento, una volta per ritardo.
create or replace function public.fire_sottofase_ritardo_automation() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare _fase record;
begin
  if not (old.ritardo_avvisato_il is null and new.ritardo_avvisato_il is not null) then return new; end if;
  select f.company_id, f.order_id, f.name into _fase from public.order_work_phases f where f.id = new.phase_id;
  if _fase.order_id is null then return new; end if;
  perform public.automazione_evento_operativo(
    _fase.company_id, 'site_subphase_overdue', _fase.order_id::text, 'order',
    jsonb_build_object(
      'order_id', _fase.order_id, 'fase_id', new.phase_id, 'sottofase_id', new.id,
      'phase_name', _fase.name, 'nome', new.name,
      'data_fine', new.data_fine, 'percentuale', new.percentuale,
      'lavorazione.nome', new.name,
      'lavorazione.fase', _fase.name,
      'lavorazione.data_fine', to_char(new.data_fine, 'DD/MM/YYYY'),
      'lavorazione.percentuale', new.percentuale),
    'sottofase_ritardo:' || new.id::text || ':' || coalesce(new.data_fine::text, ''));
  return new;
exception when others then
  raise log 'fire_sottofase_ritardo_automation error: %', sqlerrm;
  return new;
end $$;

drop trigger if exists trg_sottofase_ritardo_automation on public.order_work_subphases;
create trigger trg_sottofase_ritardo_automation
  after update of ritardo_avvisato_il on public.order_work_subphases
  for each row execute function public.fire_sottofase_ritardo_automation();
