-- Manutenzioni: riparazioni della tappa 1 (docs/piano-nuovi-tipi-di-commessa.md).
-- IN ATTESA: non applicata. Si applica con apply_migration e si riallinea la versione.
--
-- 1. Il rinnovo non nasce più acceso da solo: era una scelta che nessuno aveva fatto.
-- 2. «Prepara la visita da sola»: scelta su ogni ricorrenza, spenta di base. Ogni mattina
--    il database crea l'intervento delle visite vicine. Niente edge function e niente pg_net.
-- 3. Silvio non propone più di rinnovare i contratti cessati («terminato» nel database).
-- 4. La scheda della commessa dice perché un intervento è gratuito (garanzia, cortesia, contratto).
set local lock_timeout = '3s';
set local statement_timeout = '60s';

alter table public.contratti_manutenzione alter column rinnovo_automatico set default false;

alter table public.piani_manutenzione
  add column if not exists prepara_intervento boolean not null default false,
  add column if not exists giorni_anticipo smallint not null default 14;
alter table public.piani_manutenzione drop constraint if exists piani_manutenzione_anticipo;
alter table public.piani_manutenzione add constraint piani_manutenzione_anticipo
  check (giorni_anticipo between 1 and 90);

-- search_path = public e non vuoto: i trigger di tickets che scattano da qui lo ereditano.
-- Registrata la visita, l'intervento rimasto aperto non è più «la prossima»: senza questo
-- l'indice visita_aperta_per_piano impedirebbe per sempre di preparare quelle dopo.
-- L'intervento resta aperto in Assistenza: chiuderlo tocca a una persona.
create or replace function private.manutenzione_visita_registrata() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.tickets set piano_visita_id = null
   where company_id = new.company_id and piano_visita_id = new.id
     and status not in ('risolto', 'chiuso', 'annullato', 'preventivo_rifiutato', 'da_fatturare');
  return null;
end $$;
revoke all on function private.manutenzione_visita_registrata() from public, anon, authenticated;
drop trigger if exists manutenzione_visita_registrata on public.piani_manutenzione;
create trigger manutenzione_visita_registrata
  after update of ultima_esecuzione on public.piani_manutenzione
  for each row when (new.ultima_esecuzione is distinct from old.ultima_esecuzione and new.ultima_esecuzione is not null)
  execute function private.manutenzione_visita_registrata();

create or replace function private.manutenzione_prepara_visite(
  p_oggi date default (now() at time zone 'Europe/Rome')::date
) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r record;
  v_ticket uuid;
  v_creati integer := 0;
begin
  for r in
    select p.id, p.company_id, p.titolo, p.prossima_scadenza, p.tecnico_preferito, p.impianto_id,
           i.customer_id
      from public.piani_manutenzione p
      join public.impianti_cliente i on i.id = p.impianto_id and i.company_id = p.company_id
      left join public.contratti_manutenzione c on c.id = p.contratto_id and c.company_id = p.company_id
     where p.prepara_intervento and p.attivo and i.attivo
       and i.customer_id is not null
       and (c.id is null or (c.stato = 'attivo'
            and (c.data_scadenza is null or c.rinnovo_automatico or c.data_scadenza >= p.prossima_scadenza)))
       -- Gli arretrati non si creano da soli: restano «in ritardo» nell'elenco, decide una persona.
       and p.prossima_scadenza between p_oggi and p_oggi + p.giorni_anticipo
       and not exists (
         select 1 from public.tickets t
          where t.company_id = p.company_id
            and case
              -- preparata per questa scadenza, comunque sia finita: non rinasce
              when t.piano_visita_id = p.id and t.serve_entro = p.prossima_scadenza then true
              when t.status in ('annullato', 'preventivo_rifiutato') then false
              -- la visita di questa ricorrenza è ancora aperta
              when t.piano_visita_id = p.id and t.status not in ('risolto', 'chiuso', 'da_fatturare') then true
              -- pianificata a mano e chiusa da poco senza segnarla: è quella di questa scadenza
              when t.piano_visita_id = p.id then t.serve_entro is null
                and t.created_at::date > coalesce(p.ultima_esecuzione, '-infinity'::date)
                and coalesce(t.data_intervento_prevista, t.created_at)::date >= p.prossima_scadenza - 45
              -- un intervento già in agenda sulla stessa cosa, negli stessi giorni
              else t.piano_visita_id is null and t.impianto_id = p.impianto_id
                and t.status not in ('risolto', 'chiuso', 'da_fatturare')
                and t.data_intervento_prevista::date between p.prossima_scadenza - 7 and p.prossima_scadenza + 7
            end
       )
     order by p.prossima_scadenza, p.id
     for update of p skip locked
  loop
    begin
      insert into public.tickets (company_id, customer_id, subject, tipo, status, priority,
                                  assigned_to, impianto_id, piano_visita_id, serve_entro)
      values (r.company_id, r.customer_id, 'Manutenzione programmata: ' || r.titolo, 'intervento',
              'aperto', 'normale',
              (select s.user_id from public.staff_permissions s
                where s.company_id = r.company_id and s.user_id = r.tecnico_preferito limit 1),
              r.impianto_id, r.id, r.prossima_scadenza)
      on conflict do nothing
      returning id into v_ticket;
      if v_ticket is null then
        raise warning 'manutenzione_prepara_visite (%): visita già aperta', r.id;
        continue;
      end if;
      -- Le automazioni «nuovo intervento» possono scrivere al cliente: valgono per quelli aperti da
      -- una persona, non per una preparazione interna. Stessa transazione: nessuno le ha ancora viste.
      delete from public.automation_trigger_events
       where entity_type = 'ticket' and entity_id = v_ticket::text and trigger_event = 'ticket_created';
      delete from public.internal_automation_queue where entity_type = 'ticket' and entity_id = v_ticket;
      delete from public.internal_automation_enrollments where entity_type = 'ticket' and entity_id = v_ticket;
      v_creati := v_creati + 1;
    exception when others then
      -- Una manutenzione con dati rotti non deve fermare quelle delle altre aziende.
      raise warning 'manutenzione_prepara_visite (%): %', r.id, sqlerrm;
    end;
  end loop;
  return v_creati;
end $$;
revoke all on function private.manutenzione_prepara_visite(date) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('manutenzione-prepara-visite', '20 6 * * *',
                          'select private.manutenzione_prepara_visite()');
  end if;
end $$;

do $$
declare
  f record;
  v_def text;
begin
  for f in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'private') and p.prokind = 'f'
       and p.prosrc like '%contratti_manutenzione%'
       and p.prosrc like '%NOT IN (''cessato'', ''annullato'', ''disdetto'', ''chiuso'')%'
  loop
    v_def := replace(pg_get_functiondef(f.oid),
      'NOT IN (''cessato'', ''annullato'', ''disdetto'', ''chiuso'')',
      'NOT IN (''terminato'', ''cessato'', ''annullato'', ''disdetto'', ''chiuso'')');
    execute v_def;
  end loop;
end $$;

do $$
declare
  f record;
begin
  for f in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'scheda_commessa' and p.prokind = 'f'
       and p.prosrc like '%''merce_richiesta'', t.merce_richiesta)%'
  loop
    execute replace(pg_get_functiondef(f.oid), '''merce_richiesta'', t.merce_richiesta)',
      '''merce_richiesta'', t.merce_richiesta, ''motivo_gratuito'', t.motivo_gratuito)');
  end loop;
end $$;
