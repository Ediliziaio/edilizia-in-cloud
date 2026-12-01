-- Le comunicazioni della scheda, ciascuna a chi le può vedere (01/12/2026).
--
-- «Tutto dipende dall'autorizzazione che uno ha»: chi non ha Fatturazione non deve
-- vedere, nella scheda del cliente, che gli abbiamo mandato la fattura; chi ha
-- Preventivi vede i preventivi mandati da chiunque, non solo i suoi; il titolare
-- vede tutto. Finora `scheda_email_inviate` controllava solo che si potesse aprire
-- la scheda, e poi mostrava ogni invio.
--
-- La classificazione vive nel database, non nel codice: `email_aree_invio` dice, per
-- ogni modello di email, a quale area appartiene e quale permesso serve per vederla.
-- Il criterio è un LIKE e vince il più lungo, così `quote_signature` passa da
-- 'quote\_%' e un modello nuovo di quell'area non resta scoperto. Permesso nullo =
-- la vede chiunque possa aprire la scheda (gli appuntamenti sono di tutti).

set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- Anche questi sono invii che non riguardano il destinatario come cliente: sono
-- quelli che la piattaforma manda all'azienda (abbonamento, inviti, blocchi).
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
    or p_tipo like 'dunning\_%'
    or p_tipo like 'prova\_%'
    or p_tipo like '%\_invite'
    or p_tipo like 'mattino%'
    or p_tipo in ('internal_alert', 'clienti_marketing_mattino', 'attese_operatore',
                  'staff_invite', 'task_assigned', 'setup_incomplete', 'auto_topup_failed',
                  'whatsapp_canale_fermo', 'casella_scollegata', 'test_email', 'terms_accepted',
                  'welcome', 'appuntamento_consulente_nuovo', 'lead_agente_avviso',
                  'account_locked', 'plan_changed', 'renewal_upcoming', 'purchase_confirmed')
  );
$$;

create table if not exists public.email_aree_invio (
  criterio  text primary key,
  area      text not null,
  permesso  text,
  motivo    text not null
);

comment on table public.email_aree_invio is
  'Per ogni modello di email (criterio LIKE), l''area e il permesso che serve per vederla nella scheda del contatto o del cliente. Permesso nullo = basta poter aprire la scheda.';

alter table public.email_aree_invio enable row level security;

drop policy if exists email_aree_invio_lettura on public.email_aree_invio;
create policy email_aree_invio_lettura on public.email_aree_invio
  for select to authenticated using (true);

insert into public.email_aree_invio (criterio, area, permesso, motivo) values
  ('documento\_send',   'Fatturazione', 'can_view_billing',            'La fattura o il documento mandato al cliente'),
  ('invoice\_send',     'Fatturazione', 'can_view_billing',            'La fattura importata mandata al cliente'),
  ('payment\_received', 'Fatturazione', 'can_view_billing',            'La conferma di pagamento'),
  ('scadenza%',         'Fatturazione', 'can_view_billing',            'Scadenze e solleciti di pagamento'),
  ('sollecito%',        'Fatturazione', 'can_view_billing',            'Scadenze e solleciti di pagamento'),
  ('quote\_%',          'Preventivi',   'can_view_preventivi',         'Il preventivo mandato a firmare, e la sua scadenza'),
  ('fea\_%',            'Preventivi',   'can_view_preventivi',         'Firma elettronica: invito, codice, copia firmata'),
  ('commesse%',         'Commesse',     'can_view_orders',             'Gli avvisi di cantiere mandati al cliente'),
  ('automation\_send',  'Marketing',    'can_view_marketing_contacts', 'Le email di un''automazione'),
  ('campaign\_send',    'Marketing',    'can_view_marketing_contacts', 'Le email di una campagna'),
  ('appuntamento%',     'Appuntamenti', null,                          'Conferme e promemoria: li vede chiunque apra la scheda'),
  ('public\_booking%',  'Appuntamenti', null,                          'Prenotazioni dal sito: come gli appuntamenti'),
  ('cliente\_notifica', 'Assistenza',   'can_view_tickets',            'Le notifiche del portale al cliente')
on conflict (criterio) do update
  set area = excluded.area, permesso = excluded.permesso, motivo = excluded.motivo;

-- L'area di un invio: vince il criterio più lungo (il più specifico). Senza modello
-- è un invio di una sequenza outreach, e sta col marketing.
create or replace function public.email_area_invio(p_tipo text)
returns table (area text, permesso text)
language sql
stable
set search_path = public
as $$
  select coalesce(a.area, case when p_tipo is null then 'Marketing' else 'Generale' end),
         case when a.criterio is not null then a.permesso
              when p_tipo is null then 'can_view_marketing_contacts'
              else null end
    from (select 1) z
    left join lateral (
      select * from public.email_aree_invio x
       where p_tipo is not null and p_tipo like x.criterio
       order by length(x.criterio) desc
       limit 1
    ) a on true;
$$;

revoke all on function public.email_area_invio(text) from public, anon;
grant execute on function public.email_area_invio(text) to authenticated, service_role;

-- Gli invii alla scheda, filtrati per quello che chi guarda può vedere.
-- Il risultato guadagna la colonna `area`: cambia la firma, quindi si ricrea.
drop function if exists public.scheda_email_inviate(text, uuid, integer);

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
  tipo_invio    text,
  area          text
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

  -- I permessi d'area che chi guarda ha davvero: il titolare e il super admin
  -- vedono tutte le aree, come chiede chi risponde al cliente al telefono.
  if v_super or (v_titolare and v_azienda = v_mia) then
    v_miei := null;  -- nessun filtro
  else
    select coalesce(array_agg(distinct a.permesso), '{}'::text[])
      into v_miei
      from public.email_aree_invio a
     where a.permesso is not null
       and v_azienda = any(public.aziende_con_uno_dei_permessi(array[a.permesso]));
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
           l.template_type,
           ar.area
      from public.email_delivery_log l
      cross join lateral public.email_area_invio(l.template_type) ar
     where l.company_id = v_azienda
       and lower(l.recipient) = v_email
       and not public.email_template_interno(l.template_type)
       and (v_miei is null or ar.permesso is null or ar.permesso = any(v_miei))
     order by l.sent_at desc
     limit greatest(1, least(coalesce(p_limite, 50), 200));
end;
$$;

comment on function public.scheda_email_inviate(text, uuid, integer) is
  'Le email spedite al contatto o al cliente, ciascuna solo a chi ha il permesso della sua area (il titolare le vede tutte).';

revoke all on function public.scheda_email_inviate(text, uuid, integer) from public, anon;
grant execute on function public.scheda_email_inviate(text, uuid, integer) to authenticated, service_role;
