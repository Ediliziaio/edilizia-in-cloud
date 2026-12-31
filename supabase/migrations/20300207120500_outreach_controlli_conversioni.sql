-- Ultima verifica dopo la prenotazione delle quote. Solo il dispatcher può invocarla.
create or replace function public.outreach_verifica_spedizione(
  p_id uuid, p_casella uuid, p_email text, p_contatto uuid, p_iscrizione uuid
) returns text language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  q outreach_send_queue%rowtype;
  e outreach_enrollments%rowtype;
  c marketing_contacts%rowtype;
  indirizzo text := lower(trim(p_email));
begin
  select * into q from outreach_send_queue where id=p_id and status='sending'
    and company_id='00000000-0000-0000-0000-000000000001' and channel='email' and kind='send' and last_error is distinct from 'HANDOFF_PENDING' for update;
  if not found or q.to_email is distinct from p_email or q.contact_id is distinct from p_contatto
    or q.enrollment_id is distinct from p_iscrizione then return 'modificato'; end if;
  if not exists (select 1 from outreach_sender_accounts a where a.id=p_casella and a.company_id=q.company_id
      and a.status in ('active','warming') and a.brand_id is not distinct from q.brand_id)
    or (q.brand_id is not null and not exists (select 1 from outreach_brands b
      where b.id=q.brand_id and b.company_id=q.company_id and b.status='active')) then return 'pausa'; end if;

  if q.enrollment_id is not null then
    select * into e from outreach_enrollments where id=q.enrollment_id and company_id=q.company_id;
    if not found or e.contact_id is distinct from q.contact_id then return 'modificato'; end if;
    if e.status='paused' then return 'pausa'; end if;
    if e.status <> 'active' then return 'terminato'; end if;
    if not exists (select 1 from outreach_sequences s where s.id=e.sequence_id and s.company_id=q.company_id
      and s.status='active' and s.brand_id is not distinct from q.brand_id) then return 'pausa'; end if;
    -- Durante la classificazione può ancora trattarsi di un'autorisposta.
    if exists (select 1 from outreach_replies r where r.company_id=q.company_id and r.enrollment_id=e.id
        and r.intent is distinct from 'auto_reply') then return 'risposta'; end if;
  end if;
  if q.contact_id is not null then
    select * into c from marketing_contacts where id=q.contact_id and company_id=q.company_id;
    if not found or c.deleted_at is not null or lower(trim(c.email)) is distinct from indirizzo then return 'contatto'; end if;
    if c.optout_email or c.unsubscribed or c.opt_out then return 'escluso'; end if;
  end if;
  -- Un secondo record della stessa rubrica non deve riabilitare l'indirizzo.
  if exists (select 1 from marketing_contacts mc where mc.company_id=q.company_id
      and (mc.optout_email or mc.unsubscribed or mc.opt_out) and lower(trim(mc.email))=indirizzo)
    or exists (select 1 from email_suppressions s where (s.company_id=q.company_id or s.company_id is null)
      and s.email_normalized=indirizzo)
    or exists (select 1 from outreach_suppression where scope='domain' and value=split_part(indirizzo,'@',2))
    then return 'escluso'; end if;
  -- Da qui in poi un timeout può nascondere una consegna avvenuta.
  update outreach_send_queue set last_error='HANDOFF_PENDING', sender_account_id=p_casella where id=q.id;
  return 'ok';
end $$;
revoke all on function public.outreach_verifica_spedizione(uuid,uuid,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.outreach_verifica_spedizione(uuid,uuid,text,uuid,uuid) to service_role;

create index if not exists outreach_blocchi_contatto_idx on public.marketing_contacts(company_id,lower(trim(email)))
  where optout_email or unsubscribed or opt_out;
create index if not exists outreach_risposte_iscrizione_idx on public.outreach_replies(enrollment_id,received_at)
  where enrollment_id is not null;
create index if not exists outreach_vinte_contatto_idx on public.marketing_opportunities(company_id,contact_id,won_at)
  where deleted_at is null and source='outreach_email' and status='won';
create index if not exists outreach_email_coorte_idx on public.outreach_send_queue(company_id,sent_at,contact_id)
  where status='sent' and channel='email' and enrollment_id is not null;

create or replace function public.outreach_esiti(p_company uuid, p_sequence uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if p_company is distinct from '00000000-0000-0000-0000-000000000001'::uuid
    or auth.uid() is null or not coalesce(public.is_platform_staff(auth.uid()),false) or public.utente_bloccato() then
    raise exception 'Accesso riservato' using errcode='42501';
  end if;
  return (
    with invii as materialized (
      select q.contact_id, q.enrollment_id, e.sequence_id, q.sent_at, q.id, lower(trim(q.to_email)) email
      from outreach_send_queue q join outreach_enrollments e on e.id=q.enrollment_id and e.company_id=q.company_id
      where q.company_id=p_company and q.channel='email' and q.status='sent' and q.kind='send' and q.enrollment_id is not null
        and q.contact_id is not null and q.sent_at between now()-interval '90 days' and now()
    ), ultimi as (
      select distinct on (contact_id) * from invii order by contact_id,sent_at desc,id desc
    ), coorte as (
      select u.contact_id,u.sequence_id,u.enrollment_id,u.email,min(i.sent_at) dal
      from ultimi u join invii i on i.contact_id=u.contact_id and i.enrollment_id=u.enrollment_id
      where p_sequence is null or u.sequence_id=p_sequence
      group by u.contact_id,u.sequence_id,u.enrollment_id,u.email
    ), esiti as (
      select c.*, r.risposta,r.interesse,r.uscita, s.reclamo,s.bounce,s.disiscritto,
        exists (select 1 from appointments a where a.company_id=p_company and a.contact_id=c.contact_id
          and a.created_at between c.dal and now() and a.cancelled_at is null and a.status not in ('cancelled','canceled','no_show') and not a.is_blocked_slot) appuntamento,
        exists (select 1 from marketing_opportunities o where o.company_id=p_company and o.contact_id=c.contact_id
          and o.deleted_at is null and o.source='outreach_email' and o.status='won' and o.won_at between c.dal and now()) vinta
      from coorte c
      left join lateral (select bool_or(coalesce(intent,'') not in ('auto_reply','bounce','unsubscribe')) risposta,
        bool_or(intent in ('interested','question')) interesse, bool_or(intent='unsubscribe') uscita
        from outreach_replies where company_id=p_company and enrollment_id=c.enrollment_id and received_at between c.dal and now()) r on true
      left join lateral (select bool_or(reason='spam_complaint') reclamo, bool_or(reason='hard_bounce') bounce,
        bool_or(reason='unsubscribe') disiscritto from email_suppressions where (company_id=p_company or company_id is null)
          and email_normalized=c.email and suppressed_at between c.dal and now()) s on true
    ), problemi as (
      select case
        when q.last_error like 'DELIVERY_UNKNOWN%' then 'Consegna incerta · verifica il provider prima di riprovare'
        when q.status='failed' then 'Invio fallito · controlla il registro della casella'
        when q.status='sending' then 'Invio in corso da oltre 30 minuti · verifica il provider'
        when q.brand_id is not null and b.id is null then 'Brand mancante · controlla il mittente'
        when e.status='paused' or s.status='paused' or b.status='paused' then 'In pausa · verifica sequenza e brand'
        when q.last_error like 'rimandato: quota oraria%' then 'Quota oraria · attendi il rinnovo'
        when q.last_error like 'rimandato: cap%' then 'Limite giornaliero · controlla la capacità'
        when q.last_error='verifica: risposta' then 'Risposta da classificare · controlla la posta'
        when q.last_error='verifica: non disponibile' then 'Controllo non disponibile · verifica il servizio di invio'
        when q.last_error like 'verifica:%' then 'Verifica finale sospesa · controlla contatto e stato'
        when q.enrollment_id is not null and (e.id is null or s.id is null or e.status<>'active') then 'Iscrizione non attiva · controlla il flusso'
        when q.contact_id is not null and (c.id is null or c.deleted_at is not null or lower(trim(c.email)) is distinct from lower(trim(q.to_email))) then 'Contatto mancante o modificato · verifica la rubrica'
        else 'Arretrato oltre 24 ore · controlla orari e caselle' end motivo,
        case when q.status='queued' then q.scheduled_for else q.updated_at end dal
      from outreach_send_queue q left join outreach_enrollments e on e.id=q.enrollment_id and e.company_id=q.company_id
      left join outreach_sequences s on s.id=e.sequence_id and s.company_id=q.company_id
      left join outreach_brands b on b.id=q.brand_id and b.company_id=q.company_id
      left join marketing_contacts c on c.id=q.contact_id and c.company_id=q.company_id
      where q.company_id=p_company and q.channel='email' and q.kind='send' and (p_sequence is null or e.sequence_id=p_sequence)
        and ((q.status='queued' and q.scheduled_for<now()-interval '24 hours')
          or (q.status='sending' and q.updated_at<now()-interval '30 minutes')
          or (q.status='failed' and q.updated_at>=now()-interval '7 days'))
    )
    select jsonb_build_object('raggiunti',count(*),'risposte',count(*) filter(where risposta),
      'interessati',count(*) filter(where interesse),'appuntamenti',count(*) filter(where appuntamento),
      'vinti',count(*) filter(where vinta),'reclami',count(*) filter(where reclamo),
      'rimbalzi',count(*) filter(where bounce),'disiscritti',count(*) filter(where disiscritto or uscita),
      'problemi',coalesce((select jsonb_agg(x order by x.dal) from
        (select motivo,count(*) totale,min(dal) dal from problemi group by motivo) x),'[]'::jsonb))
    from esiti
  );
end $$;
revoke all on function public.outreach_esiti(uuid,uuid) from public,anon,service_role;
grant execute on function public.outreach_esiti(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
