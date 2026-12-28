-- 28/12/2026. Tre cose piccole, nessuna riga di dati aziendali toccata.
--
-- 1. Sofia, Marco e Giorgio chiamavano silvio_admin_enqueue_action, che non è mai esistita: la bozza
--    scritta dall'AI si perdeva in silenzio. Ora finisce nella coda, SEMPRE in attesa: il runner prende
--    solo le righe 'queued', quindi da qui non parte mai un'email.
-- 2. Sei funzioni aperte ad anon non servono a chi non ha fatto l'accesso: chiuse.
--    Altre sei servono alle pagine pubbliche: motivate.
-- 3. calendar_private_import è classificata: provata il 28/12 con un insert ... returning vero.

create or replace function public.silvio_admin_enqueue_action(
  p_action_type text,
  p_target_company_id uuid,
  p_payload jsonb default '{}'::jsonb
) returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_id uuid;
begin
  if coalesce(btrim(p_action_type), '') = '' then
    raise exception 'Tipo di azione mancante' using errcode = '22023';
  end if;
  insert into public.silvio_action_queue (action_type, payload, status, requires_approval, initiated_by)
  values (
    p_action_type,
    coalesce(p_payload, '{}'::jsonb) || jsonb_build_object('target_company_id', p_target_company_id),
    'awaiting_approval', true, 'workflow'
  )
  returning id into v_id;
  return v_id;
end $function$;

revoke all on function public.silvio_admin_enqueue_action(text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.silvio_admin_enqueue_action(text, uuid, jsonb) to service_role;

-- Funzioni di trigger: allo scatto il privilegio non viene controllato.
revoke all on function public.campo_rapportino_avanzamento_regole() from public, anon, authenticated;
revoke all on function public.cf_proteggi_definizione() from public, anon, authenticated;
revoke all on function public.cf_registra_definizione() from public, anon, authenticated;
revoke all on function public.manutenzione_assegna_codice() from public, anon, authenticated;

-- Date delle rate e numero della manutenzione: solo da dentro l'app. Il corpo protetto di una funzione
-- si chiama commercial_guard_rpc_<oid>: il numero cambia da un database all'altro, quindi si calcola.
do $chiudi$
declare f regprocedure;
begin
  for f in
    select g.oid::regprocedure
      from pg_catalog.pg_proc p
      join pg_catalog.pg_proc g
        on g.pronamespace = p.pronamespace
       and g.proname in (p.proname, 'commercial_guard_rpc_' || p.oid::oid::text)
     where p.pronamespace = 'public'::regnamespace
       and p.proname in ('data_attesa_rata', 'prossimo_numero_manutenzione')
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $chiudi$;

insert into public.funzioni_pubbliche_di_proposito (nome, motivo)
select v.nome, v.motivo
  from (
    select 'authorization_resolve_public_qr'::text as nome,
           'Chi inquadra un QR pubblico non ha un account: dal token esce solo nome e destinazione, e solo se il codice è pubblico, attivo e non scaduto.'::text as motivo
    union all
    select g.proname::text, m.motivo
      from (values
        ('pos_verifica_pubblica', 'Corpo di pos_verifica_pubblica, la pagina aperta dal QR stampato sul POS: gira coi permessi di chi chiama, quindi serve anche qui.'),
        ('internal_chat_is_order_channel', 'Corpo di internal_chat_is_order_channel, usata nelle regole della chat: a chi è anonimo risponde sempre falso.'),
        ('sal_view_by_token', 'Corpo di sal_view_by_token: il cliente apre il SAL dal link con token.'),
        ('sal_sign_with_token', 'Corpo di sal_sign_with_token: il cliente firma il SAL dal link con token.'),
        ('slot_occupati_pubblici', 'Corpo di slot_occupati_pubblici: la prenotazione pubblica riceve solo inizio e fine degli orari occupati.')
      ) as m(funzione, motivo)
      join pg_catalog.pg_proc p on p.pronamespace = 'public'::regnamespace and p.proname = m.funzione
      join pg_catalog.pg_proc g on g.pronamespace = p.pronamespace and g.proname = 'commercial_guard_rpc_' || p.oid::oid::text
  ) as v
 where not exists (select 1 from public.funzioni_pubbliche_di_proposito f where f.nome = v.nome);

insert into public.regole_riga_appena_creata_consentite (tabella, regola, motivo)
select 'appointments', 'calendar_private_import',
       'private.google_calendar_hidden cerca l''id fra gli eventi importati da Google e non rilegge appointments: un appuntamento appena creato non è fra quelli, quindi passa. Provato il 28/12/2026 con insert ... returning da utente vero.'
 where not exists (
   select 1 from public.regole_riga_appena_creata_consentite r
    where r.tabella::text = 'appointments' and r.regola = 'calendar_private_import');
