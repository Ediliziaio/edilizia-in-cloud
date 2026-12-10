-- Nella scheda del contatto e in quella del cliente, anche le email che gli abbiamo
-- mandato (01/12/2026).
--
-- «Aggiungi qui tutte le comunicazioni»: la scheda del contatto e quella del cliente
-- raccontano la storia della persona, ma le email in uscita che contavano davvero non
-- c'erano. Il filo delle conversazioni legge `email_logs` (solo le campagne),
-- `email_outbox` (solo le caselle collegate) e, dal 20/09/2026, `email_delivery_log`
-- ma per il solo `template_type = 'automation_send'` e per il solo contatto. Tutto il
-- resto — il preventivo mandato a firmare, la fattura, il promemoria
-- dell'appuntamento, il sollecito, le email di una sequenza outreach — esce dal
-- provider, finisce in `email_delivery_log` e di lì non lo vedeva nessuno: la scheda
-- del cliente diceva «Email (0)» anche quando gli avevamo appena spedito tre fatture.
--
-- `email_delivery_log` non porta né il contatto né il cliente (li ha solo
-- `automation_send`): l'unico aggancio è l'indirizzo, ed è quello giusto, perché
-- un'email che è arrivata a quell'indirizzo è una comunicazione con quella persona.
-- Al 01/12/2026, sui 120 giorni, sono 30.608 invii che tornano a un contatto e 2.612
-- a un profilo.
--
-- Fuori restano le email che l'azienda manda a se stessa (avvisi al team, inviti,
-- password, rapporti del mattino, canarino): arrivano a un utente che può essere
-- anche un contatto, e nella sua scheda non raccontano niente di lui.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

create index if not exists email_delivery_log_destinatario_idx
  on public.email_delivery_log (company_id, lower(recipient), sent_at desc);

-- Gli invii che riguardano chi lavora in azienda, non il destinatario come persona.
create or replace function public.email_template_interno(p_tipo text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select p_tipo is not null and (
       p_tipo like 'ops\_%'
    or p_tipo like 'auth\_%'
    or p_tipo like 'admin\_%'
    or p_tipo like 'avviso\_%'
    or p_tipo like 'password\_reset%'
    or p_tipo like 'automation\_internal%'
    or p_tipo like 'public\_booking\_avviso%'
    or p_tipo in ('internal_alert', 'mattino', 'clienti_marketing_mattino', 'attese_operatore',
                  'staff_invite', 'task_assigned', 'setup_incomplete', 'auto_topup_failed',
                  'whatsapp_canale_fermo', 'casella_scollegata', 'test_email', 'terms_accepted',
                  'welcome', 'appuntamento_consulente_nuovo', 'lead_agente_avviso')
  );
$$;

comment on function public.email_template_interno(text) is
  'True per i modelli di email che l''azienda manda a se stessa: fuori dalle schede di contatti e clienti.';

-- Le email spedite a una scheda (contatto o cliente), agganciate per indirizzo.
create or replace function public.scheda_email_inviate(
  p_tipo   text,
  p_id     uuid,
  p_limite integer default 50
)
returns table (
  id            uuid,
  inviata_il    timestamptz,
  destinatario  text,
  oggetto       text,
  stato         text,
  consegnata_il timestamptz,
  aperta_il     timestamptz,
  errore        text,
  allegati      text[],
  tipo_invio    text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_azienda   uuid;
  v_email     text;
  v_mia       uuid := (select public.get_my_company_id());
  v_super     boolean := (select public.has_role(auth.uid(), 'super_admin'::app_role));
  v_permessi  text[];
begin
  if p_tipo not in ('contatto', 'cliente') or p_id is null then
    return;
  end if;
  if (select public.utente_e_cliente_esterno()) then
    return;
  end if;

  if p_tipo = 'contatto' then
    select c.company_id, lower(nullif(btrim(c.email), ''))
      into v_azienda, v_email
      from public.marketing_contacts c
     where c.id = p_id
       -- La riga deve essere visibile a chi chiede: stessa regola della policy di
       -- lettura, «solo assegnati» compreso.
       and (
         v_super
         or not (select public.solo_assegnati_attivo())
         or c.assigned_to = auth.uid()
         or c.call_center_id = auth.uid()
         or c.follower_id = auth.uid()
         or c.assigned_to in (select unnest(public.membri_mie_squadre()))
         or c.id in (select public.contatti_seguiti_da_me())
       );
    v_permessi := array['can_view_marketing_contacts', 'can_view_orders'];
  else
    select p.company_id, lower(nullif(btrim(p.email), ''))
      into v_azienda, v_email
      from public.profiles p
     where p.id = p_id;
    v_permessi := array['can_view_customers', 'can_view_orders', 'can_view_preventivi', 'can_view_tickets'];
  end if;

  if v_azienda is null or v_email is null or v_email not like '%@%' then
    return;
  end if;
  if not v_super and (v_azienda is distinct from v_mia
                      or v_azienda <> all(public.aziende_con_uno_dei_permessi(v_permessi))) then
    return;
  end if;

  return query
    select l.id,
           l.sent_at,
           l.recipient,
           l.subject,
           l.status,
           l.delivered_at,
           l.opened_at,
           l.error_message,
           coalesce(
             (select array_agg(value::text order by ordinality)
                from jsonb_array_elements_text(coalesce(l.metadata->'allegati', '[]'::jsonb)) with ordinality),
             '{}'::text[]
           ),
           l.template_type
      from public.email_delivery_log l
     where l.company_id = v_azienda
       and lower(l.recipient) = v_email
       and not public.email_template_interno(l.template_type)
     order by l.sent_at desc
     limit greatest(1, least(coalesce(p_limite, 50), 200));
end;
$$;

comment on function public.scheda_email_inviate(text, uuid, integer) is
  'Le email spedite al contatto o al cliente, agganciate per indirizzo: oggetto, esito, allegati.';

revoke all on function public.scheda_email_inviate(text, uuid, integer) from public, anon;
grant execute on function public.scheda_email_inviate(text, uuid, integer) to authenticated, service_role;
revoke all on function public.email_template_interno(text) from public, anon;
grant execute on function public.email_template_interno(text) to authenticated, service_role;
