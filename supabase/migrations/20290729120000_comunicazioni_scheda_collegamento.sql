-- Dalla comunicazione al documento che la riguarda (01/12/2026).
--
-- Nella scheda la riga diceva «Preventivo da firmare — Offerta PREV-2026-0999» e
-- finiva lì: per aprire il preventivo bisognava andarlo a cercare. Il registro degli
-- invii però l'aggancio ce l'ha già nei metadati (`quote_id`, `documento_id`,
-- `invoice_id`, `order_id`, `appointment_id`): basta restituirlo, e la riga diventa
-- un collegamento. È anche il modo giusto di «aprire l'allegato»: il PDF vero sta sul
-- documento, nel registro c'è solo il nome del file.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- Un testo che forse è un uuid: senza questa, un metadato sporco farebbe fallire
-- tutta la lettura con «invalid input syntax for type uuid».
create or replace function public.uuid_o_null(p_testo text)
returns uuid
language sql
immutable
set search_path = public
as $$
  select case when p_testo ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
              then p_testo::uuid end;
$$;

revoke all on function public.uuid_o_null(text) from public, anon;
grant execute on function public.uuid_o_null(text) to authenticated, service_role;

drop function if exists public.scheda_email_inviate(text, uuid, integer);

create or replace function public.scheda_email_inviate(
  p_tipo   text,
  p_id     uuid,
  p_limite integer default 50
)
returns table (
  id               uuid,
  inviata_il       timestamptz,
  destinatario     text,
  oggetto          text,
  stato            text,
  consegnata_il    timestamptz,
  aperta_il        timestamptz,
  errore           text,
  allegati         text[],
  tipo_invio       text,
  area             text,
  collegamento     text,
  collegamento_id  uuid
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
  v_titolare  boolean := (select public.has_role(auth.uid(), 'company_admin'::app_role));
  v_permessi  text[];
  v_miei      text[];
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

  if v_super or (v_titolare and v_azienda = v_mia) then
    v_miei := null;
  else
    select coalesce(array_agg(distinct a.permesso), '{}'::text[])
      into v_miei
      from public.email_aree_invio a
     where a.permesso is not null
       and v_azienda = any(public.aziende_con_uno_dei_permessi(array[a.permesso]));
  end if;

  return query
    with righe as (
      select l.*, ar.area, ar.permesso
        from public.email_delivery_log l
        cross join lateral public.email_area_invio(l.template_type) ar
       where l.company_id = v_azienda
         and lower(l.recipient) = v_email
         and not public.email_template_interno(l.template_type)
         and (v_miei is null or ar.permesso is null or ar.permesso = any(v_miei))
       order by l.sent_at desc
       limit greatest(1, least(coalesce(p_limite, 50), 200))
    )
    select r.id,
           r.sent_at,
           r.recipient,
           r.subject,
           r.status,
           r.delivered_at,
           r.opened_at,
           r.error_message,
           coalesce(
             (select array_agg(value::text order by ordinality)
                from jsonb_array_elements_text(coalesce(r.metadata->'allegati', '[]'::jsonb)) with ordinality),
             '{}'::text[]
           ),
           r.template_type,
           r.area,
           -- Il primo aggancio che c'è: il documento vale più dell'appuntamento.
           (case
              when public.uuid_o_null(r.metadata->>'documento_id') is not null then 'documento'
              when public.uuid_o_null(r.metadata->>'invoice_id')   is not null then 'fattura_importata'
              when public.uuid_o_null(r.metadata->>'quote_id')     is not null then 'preventivo'
              when public.uuid_o_null(r.metadata->>'order_id')     is not null then 'commessa'
            end),
           coalesce(
             public.uuid_o_null(r.metadata->>'documento_id'),
             public.uuid_o_null(r.metadata->>'invoice_id'),
             public.uuid_o_null(r.metadata->>'quote_id'),
             public.uuid_o_null(r.metadata->>'order_id')
           )
      from righe r
     order by r.sent_at desc;
end;
$$;

comment on function public.scheda_email_inviate(text, uuid, integer) is
  'Le email spedite al contatto o al cliente: area, esito, allegati e il documento che aprono. Ciascuna solo a chi ha il permesso della sua area (il titolare le vede tutte).';

revoke all on function public.scheda_email_inviate(text, uuid, integer) from public, anon;
grant execute on function public.scheda_email_inviate(text, uuid, integer) to authenticated, service_role;
