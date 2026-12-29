-- Avvisi delle commesse generali nelle aziende con un calendario di prenotazione o risorse
-- riservate: il calcolo leggeva come amministratore solo nelle claims, ma il controllo
-- commerciale, per una richiesta del servizio, guarda x-commercial-actor. Senza, 42501 a ogni
-- giro (28/12/2026: 14 su 14 sulla Demo 2). La funzione resta chiusa: la chiama solo il servizio.
-- Idempotente.
SET LOCAL lock_timeout = '3s';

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
           'email_attiva', coalesce(np.commesse_generali_email, true)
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

REVOKE ALL ON FUNCTION public.generali_avvisi_contesto(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generali_avvisi_contesto(uuid) TO service_role;
