-- Allarme «servizio email fermo» e «funzione ferma» (22/12/2026): strutture.
-- DA APPLICARE PRIMA del deploy di ops-canarino. Il cron sta nel file
-- 20300109090000 e si applica solo DOPO il deploy.
-- Richiede public.ai_allarme_intervallo (20281005224500). Idempotente.

create table if not exists public.ops_guasti_allarmi (
  id                    uuid primary key default gen_random_uuid(),
  tipo                  text not null check (tipo in ('email', 'funzione')),
  servizio              text not null,
  -- Per le email «marketing» o «transactional»: uno può essere fermo e l'altro no.
  stream                text not null default '',
  motivo                text not null check (motivo in ('non_spedisce', 'ferma')),
  causa                 text,
  aperto_il             timestamptz not null default now(),
  -- L'ultimo fallimento visto: il rientro vale solo con una riuscita successiva.
  ultima_vista          timestamptz not null,
  conteggio             integer not null default 0,
  -- Senza indirizzi in chiaro: lo maschera chi scrive.
  ultimo_dettaglio      text,
  -- Email: l'ultima partita davvero, i tentativi andati a vuoto e il prossimo.
  ultima_notifica       timestamptz,
  notifiche_inviate     integer not null default 0,
  tentativi_falliti     integer not null default 0,
  prossimo_tentativo    timestamptz,
  -- Campanella e push hanno la loro cadenza: un'email che non parte non li ripete.
  campanella_ultima     timestamptz,
  campanella_inviate    integer not null default 0,
  risolto_da_inviare    boolean not null default false,
  risolto_inviato_il    timestamptz,
  chiuso_il             timestamptz,
  chiuso_nota           text
);

create unique index if not exists ops_guasti_allarmi_uno_aperto
  on public.ops_guasti_allarmi (tipo, servizio, stream, motivo)
  where chiuso_il is null;

alter table public.ops_guasti_allarmi enable row level security;
revoke all on public.ops_guasti_allarmi from public, anon, authenticated;
grant select on public.ops_guasti_allarmi to authenticated;
grant all on public.ops_guasti_allarmi to service_role;

drop policy if exists ops_guasti_allarmi_super_admin_select on public.ops_guasti_allarmi;
create policy ops_guasti_allarmi_super_admin_select on public.ops_guasti_allarmi
  for select to authenticated
  using ((select public.has_role((select auth.uid()), 'super_admin'::public.app_role)));

-- I conteggi delle ultime p_ore ore: per provider email e per funzione.
-- Le regole (cosa è un guasto) stanno in ops-canarino/guastiRegole.ts.
create or replace function public.ops_guasti_dati(p_ore integer default 72)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with posta as (
    select provider, coalesce(stream, '') as stream, status, sent_at,
           left(error_message, 600) as errore, coalesce(company_id::text, 'piattaforma') as azienda
      from public.email_delivery_log
     where sent_at > now() - make_interval(hours => p_ore)
       -- Solo i servizi di piattaforma: le caselle SMTP/OAuth sono del singolo.
       and provider in ('elastic_email', 'resend', 'sendgrid', 'brevo')
       and status <> 'queued'
  ),
  posta_ok as (
    select provider, stream, max(sent_at) as ultimo from posta where status <> 'failed' group by provider, stream
  ),
  posta_ko as (
    select p.provider, p.stream, p.errore,
           count(*) as n,
           -- Ne bastano tre per sapere se è un'azienda sola o più d'una.
           (array_agg(distinct p.azienda))[1:3] as aziende,
           min(p.sent_at) as primo,
           max(p.sent_at) as ultimo
      from posta p left join posta_ok o on o.provider = p.provider and o.stream = p.stream
     where p.status = 'failed' and p.sent_at > coalesce(o.ultimo, '-infinity'::timestamptz)
     group by p.provider, p.stream, p.errore
  ),
  chiamate as (
    select function_name, status_code, recorded_at, error_message
      from public.system_health_metrics
     where metric_type = 'edge_function_call'
       and recorded_at > now() - make_interval(hours => p_ore)
       and function_name is not null
  ),
  riuscite as (
    select function_name, max(recorded_at) as ultimo from chiamate where status_code < 400 group by function_name
  ),
  -- I 4xx sono richieste sbagliate: non contano né come guasto né come prova.
  fallite as (
    select c.function_name,
           count(*) as n,
           min(c.recorded_at) as primo,
           max(c.recorded_at) as ultimo,
           (array_agg(c.status_code order by c.recorded_at desc))[1] as status,
           left((array_agg(c.error_message order by c.recorded_at desc))[1], 300) as errore
      from chiamate c left join riuscite r using (function_name)
     where c.status_code >= 500 and c.recorded_at > coalesce(r.ultimo, '-infinity'::timestamptz)
     group by c.function_name
  )
  select jsonb_build_object(
    'email', coalesce((
      select jsonb_agg(jsonb_build_object(
        'provider', s.provider,
        'stream', s.stream,
        'ultimo_riuscito', o.ultimo,
        'falliti', coalesce((
          select jsonb_agg(jsonb_build_object('errore', k.errore, 'n', k.n, 'aziende', k.aziende, 'primo', k.primo, 'ultimo', k.ultimo))
            from posta_ko k where k.provider = s.provider and k.stream = s.stream), '[]'::jsonb)))
        from (select distinct provider, stream from posta) s
        left join posta_ok o on o.provider = s.provider and o.stream = s.stream
    ), '[]'::jsonb),
    'funzioni', coalesce((
      select jsonb_agg(jsonb_build_object(
        'funzione', function_name,
        'falliti', coalesce(f.n, 0),
        'primo_fallito', f.primo,
        'ultimo_fallito', f.ultimo,
        'ultimo_riuscito', r.ultimo,
        'ultimo_status', f.status,
        'ultimo_errore', f.errore))
        from riuscite r full join fallite f using (function_name)
    ), '[]'::jsonb)
  )
$$;

-- Apre l'allarme o aggiorna quello aperto. Se lo stesso è stato chiuso da meno
-- di 6 ore si riapre quello: la cadenza degli avvisi continua, non ricomincia.
create or replace function public.ops_guasti_registra(
  p_tipo text, p_servizio text, p_stream text, p_motivo text, p_causa text,
  p_dettaglio text, p_ultimo timestamptz, p_conteggio integer
) returns uuid
language sql
security definer
set search_path = public
as $$
  update public.ops_guasti_allarmi
     set chiuso_il = null, chiuso_nota = null, risolto_da_inviare = false,
         -- Chi ha già letto «Risolto» deve sapere presto della ricaduta: promemoria
         -- a 2 ore al massimo dall'ultimo avviso, non a 6.
         notifiche_inviate = case when risolto_inviato_il is null then notifiche_inviate else least(notifiche_inviate, 2) end,
         campanella_inviate = case when risolto_inviato_il is null then campanella_inviate else least(campanella_inviate, 2) end,
         -- I tentativi a vuoto erano del «Risolto»: non devono ritardare l'urgente.
         tentativi_falliti = case when risolto_da_inviare then 0 else tentativi_falliti end,
         prossimo_tentativo = case when risolto_da_inviare then null else prossimo_tentativo end
   where id = (
           select id from public.ops_guasti_allarmi
            where tipo = p_tipo and servizio = p_servizio and stream = p_stream and motivo = p_motivo
              and chiuso_il > now() - interval '6 hours'
            order by chiuso_il desc limit 1)
     and not exists (
           select 1 from public.ops_guasti_allarmi
            where tipo = p_tipo and servizio = p_servizio and stream = p_stream and motivo = p_motivo
              and chiuso_il is null);

  insert into public.ops_guasti_allarmi as a
    (tipo, servizio, stream, motivo, causa, ultimo_dettaglio, ultima_vista, conteggio)
  values (p_tipo, p_servizio, p_stream, p_motivo, p_causa, left(p_dettaglio, 400), p_ultimo, greatest(p_conteggio, 1))
  on conflict (tipo, servizio, stream, motivo) where chiuso_il is null
  do update set
    ultima_vista = greatest(a.ultima_vista, excluded.ultima_vista),
    -- La finestra dei conteggi scorre: si tiene il massimo, «almeno».
    conteggio = greatest(a.conteggio, excluded.conteggio),
    causa = excluded.causa,
    ultimo_dettaglio = excluded.ultimo_dettaglio
  returning id
$$;

-- Presa in carico atomica di ciò che va comunicato adesso. Ogni riga dice se
-- tocca all'email, alla campanella o a entrambe; i «risolto» non ancora partiti
-- tornano con chiuso_il valorizzato. Cadenza: subito, 30 minuti, 2 ore, poi ogni
-- 6; senza fallimenti nuovi da 24 ore niente promemoria.
-- L'email presa è prenotata per 10 minuti: l'esito la conferma o la rimanda.
create or replace function public.ops_guasti_da_notificare()
returns setof jsonb
language sql
security definer
set search_path = public
as $$
  with dovute as (
    select id,
      coalesce(prossimo_tentativo, '-infinity'::timestamptz) <= now()
        and case
          when chiuso_il is not null then risolto_da_inviare
          else ultima_notifica is null
            or (ultima_vista > now() - interval '24 hours'
                and ultima_notifica < now() - public.ai_allarme_intervallo(motivo, notifiche_inviate))
        end as email,
      case
        when chiuso_il is not null then
          risolto_da_inviare and tentativi_falliti = 0 and coalesce(prossimo_tentativo, '-infinity'::timestamptz) <= now()
        else campanella_ultima is null
          or (ultima_vista > now() - interval '24 hours'
              and campanella_ultima < now() - public.ai_allarme_intervallo(motivo, campanella_inviate))
      end as campanella
      from public.ops_guasti_allarmi
     where chiuso_il is null or risolto_da_inviare
       for update skip locked
  ),
  prese as (
    update public.ops_guasti_allarmi a
       set prossimo_tentativo = case when d.email then now() + interval '10 minutes' else a.prossimo_tentativo end,
           campanella_ultima = case when d.campanella and a.chiuso_il is null then now() else a.campanella_ultima end,
           campanella_inviate = a.campanella_inviate + case when d.campanella and a.chiuso_il is null then 1 else 0 end
      from dovute d
     where a.id = d.id and (d.email or d.campanella)
    returning a.*, d.email, d.campanella
  )
  select to_jsonb(p) from prese p
$$;

-- Com'è andata l'email. Se non è partita si ritenta dopo 15 minuti, poi 30,
-- un'ora, due, quattro e da lì ogni sei.
create or replace function public.ops_guasti_esito(p_ids uuid[], p_inviata boolean)
returns void
language sql
security definer
set search_path = public
as $$
  update public.ops_guasti_allarmi
     -- Il «risolto» non conta nella cadenza: se l'allarme si riapre, riprende da dov'era.
     set ultima_notifica = case when p_inviata and chiuso_il is null then now() else ultima_notifica end,
         notifiche_inviate = notifiche_inviate + case when p_inviata and chiuso_il is null then 1 else 0 end,
         risolto_da_inviare = risolto_da_inviare and not p_inviata,
         risolto_inviato_il = case when p_inviata and chiuso_il is not null then now() else risolto_inviato_il end,
         tentativi_falliti = case when p_inviata then 0 else tentativi_falliti + 1 end,
         prossimo_tentativo = case when p_inviata then null
           -- Un minuto in meno: il giro del cron non deve arrivare «un attimo prima».
           else now() + least(interval '15 minutes' * power(2, least(tentativi_falliti, 10)), interval '6 hours') - interval '1 minute'
         end
   where id = any(p_ids)
$$;

create or replace function public.ops_guasti_chiudi(p_id uuid, p_nota text default null)
returns boolean
language sql
security definer
set search_path = public
as $$
  with chiusa as (
    update public.ops_guasti_allarmi
       set chiuso_il = now(), chiuso_nota = left(p_nota, 300),
           -- Il «risolto» solo se c'è stato un avviso dopo l'ultimo «risolto».
           risolto_da_inviare = coalesce(
             greatest(ultima_notifica, campanella_ultima) > coalesce(risolto_inviato_il, '-infinity'::timestamptz), false),
           tentativi_falliti = 0, prossimo_tentativo = null
     where id = p_id and chiuso_il is null
    returning id
  )
  select exists (select 1 from chiusa)
$$;

revoke all on function public.ops_guasti_dati(integer) from public, anon, authenticated;
revoke all on function public.ops_guasti_registra(text, text, text, text, text, text, timestamptz, integer) from public, anon, authenticated;
revoke all on function public.ops_guasti_da_notificare() from public, anon, authenticated;
revoke all on function public.ops_guasti_esito(uuid[], boolean) from public, anon, authenticated;
revoke all on function public.ops_guasti_chiudi(uuid, text) from public, anon, authenticated;

grant execute on function public.ops_guasti_dati(integer) to service_role;
grant execute on function public.ops_guasti_registra(text, text, text, text, text, text, timestamptz, integer) to service_role;
grant execute on function public.ops_guasti_da_notificare() to service_role;
grant execute on function public.ops_guasti_esito(uuid[], boolean) to service_role;
grant execute on function public.ops_guasti_chiudi(uuid, text) to service_role;

comment on table public.ops_guasti_allarmi is
  'Allarmi «servizio email fermo» e «funzione ferma». Scrive ops-canarino (modo guasti).';
