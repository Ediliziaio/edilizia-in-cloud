-- Le email delle commesse generali partono solo a chi le ha accese (30/12/2026).
--
-- Nascevano accese per ogni amministratore e per chi gestisce una generale, e nessuno poteva
-- scegliere i destinatari. Ora nascono spente: le accende la persona (Impostazioni → Notifiche →
-- Avvisi) o l'amministratore per chi vuole (→ Messaggi all'azienda). La campanella resta com'è.
set local lock_timeout = '3s';

-- Una volta sola: rilanciandola non si spengono le scelte fatte dopo. Nessuno le aveva mai spente
-- (21 righe su 21 col valore di serie), quindi qui non si perde la decisione di nessuno.
do $$
begin
  if (select column_default from information_schema.columns
       where table_schema = 'public' and table_name = 'user_notification_preferences'
         and column_name = 'commesse_generali_email') = 'true' then
    update public.user_notification_preferences set commesse_generali_email = false where commesse_generali_email;
    alter table public.user_notification_preferences alter column commesse_generali_email set default false;
  end if;
end $$;

CREATE OR REPLACE FUNCTION public.generali_avvisi_contesto(p_generale_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_azienda uuid;
  v_gestore uuid;
  v_admin uuid;
  v_prima_sub text := current_setting('request.jwt.claim.sub', true);
  v_prima_claims text := current_setting('request.jwt.claims', true);
  v_prima_headers text := current_setting('request.headers', true);
  v_riepilogo jsonb;
  v_contratto jsonb;
  v_ids uuid[];
  v_destinatari jsonb;
begin
  select g.company_id, o.assigned_to into v_azienda, v_gestore
    from public.commesse_generali g
    join public.orders o on o.id = g.order_id and o.deleted_at is null
   where g.order_id = p_generale_id;
  if v_azienda is null then
    return null;
  end if;

  -- Chi riceve: chi gestisce la generale e gli amministratori dell'azienda, se possono vedere le commesse.
  with candidati as (
    select v_gestore as uid, false as amministratore where v_gestore is not null
    union all
    select p.id, true from public.profiles p
     where p.company_id = v_azienda
       and exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role = 'company_admin')
    union all
    select mca.user_id, true from public.multi_company_access mca
     where mca.company_id = v_azienda and mca.status = 'active'
       and (mca.expires_at is null or mca.expires_at > now())
       and mca.access_role::text = 'company_admin'
  ),
  uniti as (select uid, bool_or(amministratore) as amministratore from candidati group by uid)
  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', p.id,
           'email', p.email,
           'nome', p.first_name,
           'amministratore', c.amministratore,
           'importi', public.has_permission_for_company(p.id, 'can_view_order_amounts', v_azienda),
           'margini', public.has_permission_for_company(p.id, 'can_view_margins', v_azienda),
           'in_app', coalesce(np.commesse_generali_in_app, true),
           'email_attiva', coalesce(np.commesse_generali_email, false)
         ) order by p.id), '[]'::jsonb)
    into v_destinatari
    from uniti c
    join public.profiles p on p.id = c.uid
    left join public.user_notification_preferences np on np.user_id = p.id
   where coalesce(p.is_blocked, false) = false
     and p.deleted_at is null
     and public.has_permission_for_company(p.id, 'can_view_orders', v_azienda);

  -- L'identità con cui leggere: un amministratore che vede tutto (importi, costi, margini).
  select (d ->> 'user_id')::uuid into v_admin
    from jsonb_array_elements(v_destinatari) d
   where (d ->> 'amministratore')::boolean and (d ->> 'importi')::boolean and (d ->> 'margini')::boolean
   limit 1;
  if v_admin is null then
    return jsonb_build_object('generale_id', p_generale_id, 'company_id', v_azienda,
                              'destinatari', v_destinatari, 'riepilogo', null);
  end if;

  -- Le claims tornano com'erano; mai vuote: chiamante_anonimo() le legge come JSON.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  -- Il servizio lavora per conto di quell'amministratore: senza dirlo, nelle aziende con un
  -- calendario di prenotazione o risorse riservate ogni lettura annidata era rifiutata
  -- («Authenticated resource-aware reader required») e la generale restava senza avvisi.
  perform set_config('request.headers', (coalesce(nullif(v_prima_headers, ''), '{}')::jsonb
    || jsonb_build_object('x-commercial-actor', v_admin))::text, true);
  begin
    v_riepilogo := public.commessa_generale_riepilogo(p_generale_id);
    begin
      v_contratto := public.generale_contratto_leggi(p_generale_id);
    exception when others then
      v_contratto := null;   -- un appalto senza contratto, o un modello che non lo usa
    end;
  exception when others then
    perform set_config('request.jwt.claim.sub', coalesce(v_prima_sub, ''), true);
    perform set_config('request.jwt.claims', coalesce(nullif(v_prima_claims, ''), '{}'), true);
  perform set_config('request.headers', coalesce(nullif(v_prima_headers, ''), '{}'), true);
    raise;
  end;
  perform set_config('request.jwt.claim.sub', coalesce(v_prima_sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(nullif(v_prima_claims, ''), '{}'), true);
  perform set_config('request.headers', coalesce(nullif(v_prima_headers, ''), '{}'), true);

  select array_agg((f ->> 'id')::uuid) into v_ids
    from jsonb_array_elements(coalesce(v_riepilogo -> 'figlie', '[]'::jsonb)) f;
  v_ids := array_prepend(p_generale_id, coalesce(v_ids, '{}'::uuid[]));

  return jsonb_build_object(
    'generale_id', p_generale_id,
    'company_id', v_azienda,
    'destinatari', v_destinatari,
    'riepilogo', v_riepilogo,
    'contratto', v_contratto,
    'voci', (select coalesce(jsonb_agg(jsonb_build_object(
               'id', v.id, 'modello', v.modello, 'chiave', v.chiave, 'nome', v.nome, 'ambito', v.ambito,
               'obbligatoria', v.obbligatoria, 'con_scadenza', v.con_scadenza, 'tolta', v.tolta, 'posizione', v.posizione)), '[]'::jsonb)
               from public.commesse_generali_documenti_voci v where v.company_id = v_azienda),
    'allegati', (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', a.id, 'order_id', a.order_id, 'file_name', a.file_name, 'file_url', a.file_url,
                   'file_type', a.file_type, 'created_at', a.created_at)), '[]'::jsonb)
                   from public.order_attachments a where a.order_id = any (v_ids)),
    'segni', (select coalesce(jsonb_agg(jsonb_build_object(
                'id', s.id, 'order_id', s.order_id, 'voce', s.voce, 'tipo', s.tipo,
                'attachment_id', s.attachment_id, 'scadenza', s.scadenza)), '[]'::jsonb)
                from public.commesse_generali_documenti s where s.order_id = any (v_ids))
  );
end;
$function$;
revoke all on function public.generali_avvisi_contesto(uuid) from public, anon, authenticated;
grant execute on function public.generali_avvisi_contesto(uuid) to service_role;

create or replace function public.generali_avvisi_email_da_mandare(p_limite integer default 25)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  with pendenti as (
    select i.user_id, i.company_id, a.id, a.generale_id, a.tipo, a.urgente, a.titolo, a.testo, a.link, a.creato_il,
           coalesce(nullif(o.order_code, ''), nullif(o.description, ''), 'Commessa generale') as generale
      from public.commesse_generali_avvisi_invii i
      join public.commesse_generali_avvisi a on a.id = i.avviso_id
      join public.orders o on o.id = a.generale_id and o.deleted_at is null
     where i.email_dovuta and i.email_il is null
       and a.risolto_il is null
       -- Solo a chi le ha accese (30/12/2026).
       and coalesce((select np.commesse_generali_email from public.user_notification_preferences np
                      where np.user_id = i.user_id), false)
       and a.creato_il > now() - interval '21 days'
  ),
  persone as (
    select p.user_id, p.company_id
      from pendenti p
     where not exists (
             select 1 from public.commesse_generali_avvisi_invii j
              where j.user_id = p.user_id and j.company_id = p.company_id
                and (j.email_il at time zone 'Europe/Rome')::date = (now() at time zone 'Europe/Rome')::date)
     group by p.user_id, p.company_id
     order by bool_or(p.urgente) desc, min(p.creato_il)
     limit greatest(1, least(coalesce(p_limite, 25), 100))
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', pe.user_id, 'company_id', pe.company_id, 'email', pr.email, 'nome', pr.first_name,
           'avvisi', (select jsonb_agg(jsonb_build_object(
                        'id', x.id, 'generale_id', x.generale_id, 'generale', x.generale, 'tipo', x.tipo,
                        'urgente', x.urgente, 'titolo', x.titolo, 'testo', x.testo, 'link', x.link,
                        'creato_il', x.creato_il) order by x.generale, x.urgente desc, x.creato_il)
                        from pendenti x where x.user_id = pe.user_id and x.company_id = pe.company_id))), '[]'::jsonb)
    from persone pe
    join public.profiles pr on pr.id = pe.user_id
   where coalesce(pr.email, '') <> '' and coalesce(pr.is_blocked, false) = false and pr.deleted_at is null;
$$;
revoke all on function public.generali_avvisi_email_da_mandare(integer) from public, anon, authenticated;
grant execute on function public.generali_avvisi_email_da_mandare(integer) to service_role;

-- Chi può ricevere: gli stessi di generali_avvisi_contesto, su tutte le generali dell'azienda.
create or replace function private.generali_email_candidati(p_company uuid)
returns table (user_id uuid, amministratore boolean)
language sql stable security definer set search_path = ''
as $fn$
  select c.uid, bool_or(c.amministratore)
    from (
      select o.assigned_to as uid, false as amministratore
        from public.commesse_generali g
        join public.orders o on o.id = g.order_id and o.deleted_at is null
       where g.company_id = p_company and o.assigned_to is not null
      union all
      select p.id, true from public.profiles p
       where p.company_id = p_company
         and exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role::text = 'company_admin')
      union all
      select mca.user_id, true from public.multi_company_access mca
       where mca.company_id = p_company and mca.status = 'active'
         and (mca.expires_at is null or mca.expires_at > now())
         and mca.access_role::text = 'company_admin'
    ) c
    join public.profiles p on p.id = c.uid
   where coalesce(p.is_blocked, false) = false and p.deleted_at is null
     and public.has_permission_for_company(p.id, 'can_view_orders', p_company)
   group by c.uid;
$fn$;
revoke all on function private.generali_email_candidati(uuid) from public, anon, authenticated, service_role;

create or replace function public.generali_email_persone(p_company uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $fn$
begin
  if auth.uid() is null or not coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_settings_people', p_company), false) then
    raise exception 'Solo chi gestisce le persone può scegliere chi riceve queste email.' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'user_id', p.id,
             'nome', coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), p.email),
             'email', p.email,
             'amministratore', c.amministratore,
             'attiva', coalesce(np.commesse_generali_email, false)
           ) order by lower(coalesce(p.first_name, '')), p.id), '[]'::jsonb)
      from private.generali_email_candidati(p_company) c
      join public.profiles p on p.id = c.user_id
      left join public.user_notification_preferences np on np.user_id = p.id
     where coalesce(p.email, '') <> '');
end;
$fn$;
revoke all on function public.generali_email_persone(uuid) from public, anon;
grant execute on function public.generali_email_persone(uuid) to authenticated;

create or replace function public.generali_email_imposta(p_company uuid, p_user uuid, p_attiva boolean)
returns boolean
language plpgsql security definer set search_path = ''
as $fn$
begin
  if auth.uid() is null or not coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_settings_people', p_company), false) then
    raise exception 'Solo chi gestisce le persone può scegliere chi riceve queste email.' using errcode = '42501';
  end if;
  if not exists (select 1 from private.generali_email_candidati(p_company) c where c.user_id = p_user) then
    raise exception 'Questa persona non può ricevere gli avvisi delle commesse generali.' using errcode = '42501';
  end if;
  insert into public.user_notification_preferences as np (user_id, company_id, commesse_generali_email)
  values (p_user, p_company, coalesce(p_attiva, false))
  on conflict (user_id) do update set commesse_generali_email = excluded.commesse_generali_email, updated_at = now();
  return coalesce(p_attiva, false);
end;
$fn$;
revoke all on function public.generali_email_imposta(uuid, uuid, boolean) from public, anon;
grant execute on function public.generali_email_imposta(uuid, uuid, boolean) to authenticated;
