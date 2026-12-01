-- Chi l'ha mandata: il mittente nella riga della comunicazione (01/12/2026).
--
-- «Posso vedere tutto il messaggio, da chi è inviato?»: il destinatario c'era, il
-- mittente no, e con più caselle in azienda («no-reply@notifiche…» per le notifiche,
-- l'indirizzo dell'azienda per i documenti) sapere da dove è uscita cambia la lettura
-- della riga. Il testo del messaggio, invece, nel registro degli invii non c'è: ci
-- sono oggetto, esito e allegati. Dove serve il corpo si apre il documento collegato.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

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
  collegamento_id  uuid,
  mittente         text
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
           ),
           -- Da quale casella è uscita: la colonna, o l'indirizzo che il mittente
           -- comune ha scritto nei metadati quando la colonna è rimasta vuota.
           coalesce(nullif(btrim(r.from_email), ''), nullif(btrim(r.metadata->>'from_address'), ''))
      from righe r
     order by r.sent_at desc;
end;
$$;

comment on function public.scheda_email_inviate(text, uuid, integer) is
  'Le email spedite al contatto o al cliente: area, esito, allegati e il documento che aprono. Ciascuna solo a chi ha il permesso della sua area (il titolare le vede tutte).';

revoke all on function public.scheda_email_inviate(text, uuid, integer) from public, anon;
grant execute on function public.scheda_email_inviate(text, uuid, integer) to authenticated, service_role;
