-- Notifiche sul telefono: gli avvisi che non arrivavano e i testi che non dicevano niente (01/01/2027).
--
-- 1. Il secondo messaggio della stessa persona, col primo ancora da leggere, non suonava: l'avviso in campanella
--    viene aggiornato (avvisa_messaggi_conversazioni) e la push partiva solo all'inserimento.
-- 2. Restavano solo in campanella: programma dei lavori, menzioni nelle attività, attività sbloccate, buste paga,
--    ticket, richieste di ferie, appuntamenti prenotati, contatti che si ripresentano.
-- 3. La chat tra colleghi suonava solo agli operai e solo nei canali di cantiere.
-- 4. «Apri la scheda», «Da Mario Rossi», «ha timbrato l'pausa_inizio»: adesso chi, cosa e il messaggio.
--
-- Malattia, infortunio, legge 104, maternità e lutto non si scrivono sullo schermo bloccato: la push dice solo che
-- c'è una richiesta. Il testo in campanella non cambia. Le attività riservate agli uffici restano coperte come oggi
-- (private.office_task_notification_guard): qui non si scrivono né il titolo né il commento.

set local lock_timeout = '3s';

-- ─── Nome di una persona ─────────────────────────────────────────────────────
create or replace function private.nome_per_avviso(p_user uuid)
returns text language sql stable security definer set search_path to '' as $$
  select nullif(btrim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), '')
    from public.profiles p where p.id = p_user;
$$;
revoke all on function private.nome_per_avviso(uuid) from public, anon, authenticated;

-- ─── Push dagli avvisi della campanella ──────────────────────────────────────
create or replace function public.tg_notifica_push()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_titolo text := new.title; v_testo text := coalesce(new.body, '');
begin
  if not public.utente_ha_dispositivi(new.user_id) or public.utente_in_silenzio(new.user_id) then
    return new;
  end if;
  begin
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
      -- Un'etichetta per cosa: due conversazioni non si sostituiscono a vicenda. Le menzioni non hanno
      -- un'entità: senza l'id dell'avviso la seconda cancellerebbe la prima.
      new.type || coalesce(':' || coalesce(new.entity_id, case when new.type = 'task_mention' then new.id end)::text, '')
    );
  exception when others then
    raise warning 'tg_notifica_push: %', sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function public.tg_notifica_push() from public, anon, authenticated;

drop trigger if exists trg_notifica_push on public.notifications;
create trigger trg_notifica_push
  after insert on public.notifications
  for each row
  when (new.type like 'campo_%' or new.type like 'quote_approval_%' or new.type in (
    'commessa_generale_avviso', 'conversazione_messaggio',
    'task_assigned', 'task_due', 'task_overdue', 'task_mention', 'task_sbloccata',
    'order_note',
    'quote_signed', 'quote_refused',
    'documento_firmato', 'documento_rifiutato',
    'lead_whatsapp_agente', 'meta_lead_assigned', 'lead_ripresentato', 'attesa_operatore', 'whatsapp_risposta',
    'prenotazione_pubblica', 'prenotazione_pubblica_modificata', 'prenotazione_pubblica_annullata',
    'ticket', 'busta_paga', 'hr_richiesta', 'hr_richiesta_esito', 'hr_scadenza_mia'
  -- I promemoria con una coda di consegna propria decidono da sé su quali canali andare.
  ) or (new.type = 'programmazione' and new.programmazione_consegne is null))
  execute function public.tg_notifica_push();

-- Stesso avviso, messaggio nuovo: il telefono suona di nuovo e mostra l'ultimo testo.
drop trigger if exists trg_notifica_push_messaggio on public.notifications;
create trigger trg_notifica_push_messaggio
  after update of title, body, created_at on public.notifications
  for each row
  when (new.type = 'conversazione_messaggio' and new.created_at > old.created_at
        and new.is_read is not true and new.is_dismissed is not true)
  execute function public.tg_notifica_push();

-- ─── Chat tra colleghi: anche l'ufficio, anche i messaggi diretti ───────────
create or replace function public.tg_campo_chat_push()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  c record; v_mittente text; v_titolo text; v_testo text; v_campo uuid[]; v_ufficio uuid[]; v_link text;
begin
  -- Le risposte di Silvio non suonano: chi le ha chieste le sta aspettando sullo schermo.
  if new.last_model_id is not null then return new; end if;
  select ch.name, ch.order_id, ch.is_dm, ch.type, ch.company_id, o.order_code into c
    from public.internal_chat_channels ch left join public.orders o on o.id = ch.order_id
   where ch.id = new.channel_id;
  if not found or c.name like 'silvio-%' then return new; end if;

  select array_agg(d.id) filter (where d.campo), array_agg(d.id) filter (where not d.campo) into v_campo, v_ufficio
    from (
      select distinct p.id, public.utente_solo_campo(p.id) as campo
        from public.internal_chat_members m
        join public.profiles p on p.id = m.user_id and p.deleted_at is null and not coalesce(p.is_blocked, false)
       where m.channel_id = new.channel_id and m.user_id <> new.sender_id and not coalesce(m.is_muted, false)
         -- Chi è menzionato in una commessa riceve già «Nota commessa» (notify_order_channel_mentions).
         and not (c.order_id is not null and m.user_id = any(coalesce(new.mentions, '{}')))
         and public.utente_ha_dispositivi(p.id) and not public.utente_in_silenzio(p.id)
    ) d;
  if v_campo is null and v_ufficio is null then return new; end if;

  v_mittente := coalesce(private.nome_per_avviso(new.sender_id), 'Nuovo messaggio');
  v_titolo := v_mittente || case when coalesce(c.is_dm, false) then '' else ' · ' || coalesce(c.order_code, c.name) end;
  v_testo := coalesce(nullif(btrim(new.content), ''),
    case new.message_type when 'image' then 'Ha mandato una foto' else 'Ha mandato un file' end
      || coalesce(': ' || nullif(new.attachment_name, ''), ''));
  v_link := case
    when c.company_id = '00000000-0000-0000-0000-000000000001' then '/admin/chat?channel=' || new.channel_id::text
    when c.type = 'order' and c.order_id is not null then '/azienda/ordini/' || c.order_id::text
    else '/azienda/chat?channel=' || new.channel_id::text end;
  begin
    if v_campo is not null then
      perform public.campo_push_invia(v_campo, v_titolo, left(v_testo, 240), '/campo/chat/' || new.channel_id::text,
        'campo_chat:' || new.channel_id::text);
    end if;
    if v_ufficio is not null then
      perform public.campo_push_invia(v_ufficio, v_titolo, left(v_testo, 240), v_link,
        'campo_chat:' || new.channel_id::text);
    end if;
  exception when others then
    raise warning 'tg_campo_chat_push: %', sqlerrm;
  end;
  return new;
end $$;
revoke all on function public.tg_campo_chat_push() from public, anon, authenticated;

-- ─── Timbratura lontana: la frase giusta per ogni timbratura ────────────────
create or replace function public.tg_campo_timbratura_geofence()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_lat double precision; v_lng double precision; v_code text; v_d double precision; v_nome text; r record;
begin
  if new.gps_lat is null or new.gps_lng is null or new.order_id is null then return new; end if;
  select o.work_lat, o.work_lng, o.order_code into v_lat, v_lng, v_code from public.orders o where o.id = new.order_id;
  if v_lat is null or v_lng is null then return new; end if;
  v_d := public.campo_distanza_metri(new.gps_lat::double precision, new.gps_lng::double precision, v_lat, v_lng);
  -- 500 m: sotto è il cantiere (GPS del telefono, palazzi, parcheggio), sopra è un'altra cosa.
  if v_d <= 500 then return new; end if;
  v_nome := private.nome_per_avviso(new.user_id);
  for r in
    select p.id from public.profiles p join public.user_roles ur on ur.user_id = p.id
    where p.company_id = new.company_id and ur.role in ('company_admin', 'company_staff')
  loop
    perform public.campo_notifica(new.company_id, r.id, 'campo_geofence',
      'Timbratura lontana dal cantiere',
      coalesce(v_nome, 'Un operaio') || ' ha timbrato ' ||
        case new.tipo when 'entrata' then 'l''entrata' when 'uscita' then 'l''uscita'
                      when 'pausa_inizio' then 'l''inizio della pausa' when 'pausa_fine' then 'la fine della pausa'
                      else 'una presenza' end || ' a ' ||
        case when v_d >= 1000 then replace(round((v_d / 1000)::numeric, 1)::text, '.', ',') || ' km' else round(v_d)::text || ' m' end ||
        ' da ' || coalesce(v_code, 'un cantiere') || '.',
      'campo_timbratura', new.id, '/azienda/ordini/' || new.order_id::text);
  end loop;
  return new;
end $$;

-- ─── Risposta a un ticket: si legge la risposta ─────────────────────────────
create or replace function public.notify_ticket_reply()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  v_ticket record;
  v_sender_name text;
  v_testo text := nullif(left(btrim(regexp_replace(coalesce(new.message, ''), '\s+', ' ', 'g')), 160), '');
begin
  select company_id, assigned_to, customer_id, subject into v_ticket from tickets where id = new.ticket_id;
  if v_ticket is null then return new; end if;
  select coalesce(first_name || ' ' || last_name, email) into v_sender_name from profiles where id = new.sender_id;

  -- Se il sender non è l'assegnatario, notifica l'assegnatario
  if v_ticket.assigned_to is not null and new.sender_id != v_ticket.assigned_to then
    perform create_notification(v_ticket.company_id, v_ticket.assigned_to, 'ticket',
      'Risposta su: ' || v_ticket.subject,
      coalesce(coalesce(v_sender_name, 'Utente') || ': ' || v_testo, 'Da ' || coalesce(v_sender_name, 'Utente')),
      'ticket', new.ticket_id, '/azienda/assistenza/' || new.ticket_id);
  end if;

  -- Se il sender non è il cliente, notifica il cliente
  if new.sender_id != v_ticket.customer_id then
    perform create_notification(v_ticket.company_id, v_ticket.customer_id, 'ticket',
      'Risposta su: ' || v_ticket.subject,
      coalesce(coalesce(v_sender_name, 'Supporto') || ': ' || v_testo, 'Da ' || coalesce(v_sender_name, 'Supporto')),
      'ticket', new.ticket_id, '/azienda/assistenza/' || new.ticket_id);
  end if;
  return new;
end;
$$;

-- ─── Attività: chi ti ha cercato, su cosa, e cosa ha scritto ────────────────
create or replace function private.testo_attivita_per_avviso(p_task uuid, p_commento text default null)
returns text language sql stable security definer set search_path to '' as $$
  -- Attività di un ufficio: i dettagli si vedono solo nella scheda, secondo i permessi.
  select case when t.ufficio_id is not null then 'Apri la scheda per i dettagli.'
              else left(t.title, 90) || coalesce(': ' || nullif(left(btrim(regexp_replace(coalesce(p_commento, ''), '\s+', ' ', 'g')), 140), ''), '') end
    from public.tasks t where t.id = p_task;
$$;
revoke all on function private.testo_attivita_per_avviso(uuid, text) from public, anon, authenticated;

create or replace function public.task_action_notify()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
 if new.kind in ('invite','watch','review','request','approve','reject','answer') and new.recipient<>new.actor
 and exists(select from public.profiles where id=new.recipient and company_id=new.company_id and deleted_at is null and not coalesce(is_blocked,false)) then
 insert into public.notifications(company_id,user_id,type,title,body,action_url)
 values(new.company_id,new.recipient,'task_mention',
  coalesce(private.nome_per_avviso(new.actor),'Un collega')||case new.kind
   when 'invite' then ' ti ha aggiunto a un’attività' when 'watch' then ' ti fa seguire un’attività'
   when 'review' then ' ti chiede di controllare un’attività' when 'request' then ' ti ha fatto una richiesta'
   when 'approve' then ' ha approvato la tua attività' when 'reject' then ' ha rimandato la tua attività'
   else ' ti ha risposto' end,
  coalesce(private.testo_attivita_per_avviso(new.task_id,new.subject),'Apri la scheda'),
  '/azienda/attivita?tab=posta&scheda='||new.task_id);
 end if;
 return new;
end $$;

CREATE OR REPLACE FUNCTION public.task_replies_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t public.tasks; u uuid;
begin
 if tg_op='UPDATE' and new.notify_ids is distinct from old.notify_ids then raise insufficient_privilege;end if;
 if new.reply_to is not null and not exists(select from public.task_comments c where c.id=new.reply_to and c.task_id=new.task_id) then raise insufficient_privilege;end if;
 if tg_op='INSERT' and cardinality(new.notify_ids)>0 then
 select * into t from public.tasks where id=new.task_id;
 if auth.uid() is distinct from new.user_id or auth.uid() is null or t.company_id is distinct from public.get_effective_company_id() or cardinality(new.notify_ids)>10 then raise insufficient_privilege;end if;
 for u in select distinct unnest(new.notify_ids) loop
 if not exists(select from public.profiles where id=u and company_id=t.company_id and deleted_at is null and not coalesce(is_blocked,false))
 or (u is distinct from t.assigned_to and u is distinct from t.created_by and not exists(select from public.task_comments c where c.user_id=u and c.task_id=t.id)
 and coalesce((select a.kind from public.task_actions a where a.task_id=t.id and a.recipient=u
 and a.kind in ('invite','watch','remove') order by a.created_at desc limit 1),'remove')='remove') then raise insufficient_privilege;end if;
 if u<>auth.uid() and u is distinct from new.mention_user_id then
 insert into public.notifications(company_id,user_id,type,title,body,action_url)
 values(t.company_id,u,'task_mention',coalesce(private.nome_per_avviso(auth.uid()),'Un collega')||' ti ha menzionato',coalesce(private.testo_attivita_per_avviso(t.id,new.content),'Apri l’attività'),'/azienda/attivita?tab=posta&scheda='||t.id);
 end if;
 end loop;
 end if;return new;
end $function$;

CREATE OR REPLACE FUNCTION public.task_office_mention()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare company uuid:=public.get_effective_company_id();
begin
 if tg_op='UPDATE' then
  if new.notify_office_id is distinct from old.notify_office_id then raise insufficient_privilege;end if;
  return new;
 end if;
 if new.notify_office_id is null then return new; end if;
 if new.user_id is distinct from auth.uid() or auth.uid() is null or public.utente_bloccato() is not false
 or public.utente_sola_lettura(company) is not false or public.utente_e_cliente_esterno() is not false
 or not exists(select from public.tasks t join public.company_uffici u on u.id=t.ufficio_id and u.company_id=t.company_id
  where t.company_id=company and t.id=new.task_id and u.attivo and u.id=new.notify_office_id)
 or not (coalesce(public.e_amministratore_di(company),false) or exists(select from public.ufficio_membri where company_id=company and ufficio_id=new.notify_office_id and profile_id=auth.uid()))
 then raise insufficient_privilege; end if;
 insert into public.task_office_mentions(comment_id,user_id)
 select distinct new.id,m.profile_id from public.ufficio_membri m join public.profiles p on p.id=m.profile_id and p.company_id=m.company_id
 where m.ufficio_id=new.notify_office_id and m.company_id=company and p.deleted_at is null and not coalesce(p.is_blocked,false) and p.id<>auth.uid();
 insert into public.notifications(company_id,user_id,type,title,body,action_url)
 select company,m.user_id,'task_mention',coalesce(private.nome_per_avviso(auth.uid()),'Un collega')||' ha scritto al tuo ufficio','Apri la scheda per i dettagli.','/azienda/attivita?tab=posta&scheda='||new.task_id
 from public.task_office_mentions m where comment_id=new.id and m.user_id is distinct from new.mention_user_id and not(m.user_id=any(new.notify_ids));
 return new;
end $function$;

CREATE OR REPLACE FUNCTION public.task_collaboration_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r jsonb; c uuid; k uuid; a uuid; m uuid; n text;
begin
 if auth.uid() is null then return null; end if;
 r:=case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
 if tg_table_name='task_projects' then
 c:=(r->>'company_id')::uuid;k:=(r->>'id')::uuid;n:=left(r->>'name',90);
 else
 k:=(r->>'task_id')::uuid;
 select company_id,assigned_to,left(title,200) into c,a,n from public.tasks where id=k;
 if c is null then return null; end if;
 if tg_table_name='task_comments' and tg_op='INSERT' and r->>'mention_user_id' is not null then
 m:=(r->>'mention_user_id')::uuid;
 if m is distinct from a or auth.uid() is distinct from (r->>'user_id')::uuid or
 not exists(select 1 from public.profiles p where p.id=m and p.company_id=c and p.deleted_at is null and not coalesce(p.is_blocked,false)) then raise insufficient_privilege;end if;
 if m<>auth.uid() then
 insert into public.notifications(company_id,user_id,type,title,body,action_url)
 values(c,m,'task_mention',coalesce(private.nome_per_avviso(auth.uid()),'Un collega')||' ti ha menzionato in una tua attività',coalesce(private.testo_attivita_per_avviso(k,r->>'content'),'Apri la conversazione'),'/azienda/attivita?vista=progetti&commenti='||k);
 end if;
 end if;
 end if;
 insert into public.user_action_log(company_id,user_id,tabella,record_id,azione,etichetta)
 values(c,auth.uid(),tg_table_name,k::text,lower(tg_op),n);
 return null;
end $function$;
