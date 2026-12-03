-- Company templates and individual dated overrides. Append-only snapshots.
create table if not exists public.hr_contratti_configurati (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
 profilo_id uuid references public.hr_profili(id), revisione integer not null check(revisione>0),
 valido_dal date not null, dati jsonb not null,
 richiesta_id uuid not null, created_by uuid not null default auth.uid(), created_at timestamptz not null default now(),
 unique(company_id,richiesta_id)
);
create unique index if not exists hr_contratti_revisioni_scope on public.hr_contratti_configurati(company_id,coalesce(profilo_id,'00000000-0000-0000-0000-000000000000'::uuid),revisione);
alter table public.hr_contratti_configurati enable row level security;
drop policy if exists hr_contratti_read on public.hr_contratti_configurati;
create policy hr_contratti_read on public.hr_contratti_configurati for select to authenticated using (public.puo_vedere_persone(company_id));
drop policy if exists hr_contratti_insert on public.hr_contratti_configurati;
create policy hr_contratti_insert on public.hr_contratti_configurati for insert to authenticated with check (
 public.puo_modificare_persone(company_id) and created_by=auth.uid()
 and (profilo_id is null or exists(select 1 from public.hr_profili p where p.id=profilo_id and p.company_id=hr_contratti_configurati.company_id))
);
grant select,insert on public.hr_contratti_configurati to authenticated;
revoke update,delete on public.hr_contratti_configurati from authenticated,anon;

create or replace function public.hr_valida_configurazione_contratto() returns trigger language plpgsql set search_path=public,pg_temp as $$
declare n jsonb; e record; giorno date; corrente integer;
begin
 new.created_at:=clock_timestamp();new.created_by:=auth.uid();
 perform pg_advisory_xact_lock(hashtextextended('hr-contratto:'||new.company_id::text||':'||coalesce(new.profilo_id::text,'azienda'),0));
 select coalesce(max(revisione),0) into corrente from public.hr_contratti_configurati where company_id=new.company_id and profilo_id is not distinct from new.profilo_id;
 if new.revisione<>corrente+1 then raise exception 'Revisione contrattuale non consecutiva';end if;
 if jsonb_typeof(new.dati->'ccnl') is distinct from 'string' or jsonb_typeof(new.dati->'versioneCcnl') is distinct from 'string' or jsonb_typeof(new.dati->'livello') is distinct from 'string' then raise exception 'Riferimenti contrattuali non validi';end if;
 if jsonb_typeof(new.dati) is distinct from 'object' or new.dati->>'ccnl' is null or length(btrim(new.dati->>'ccnl')) not between 1 and 200
 or length(coalesce(btrim(new.dati->>'versioneCcnl'),'')) not between 1 and 200
 or length(coalesce(btrim(new.dati->>'livello'),'')) not between 1 and 100
 or (new.dati->>'qualifica') is null or (new.dati->>'qualifica') not in ('operaio','impiegato')
 or jsonb_typeof(new.dati->'minutiSettimana') is distinct from 'array' then raise exception 'Configurazione contrattuale incompleta'; end if;
 if jsonb_array_length(new.dati->'minutiSettimana')<>7 then raise exception 'Configura sette giorni'; end if;
 for n in select value from jsonb_array_elements(new.dati->'minutiSettimana') loop
  if jsonb_typeof(n)<>'number' or (n::text)::numeric <> trunc((n::text)::numeric) or (n::text)::numeric not between 0 and 1440 then raise exception 'Minuti del calendario non validi'; end if;
 end loop;
 if new.dati ? 'eccezioni' and jsonb_typeof(new.dati->'eccezioni') is distinct from 'object' then raise exception 'Eccezioni di calendario non valide'; end if;
 for e in select key,value from jsonb_each(coalesce(new.dati->'eccezioni','{}'::jsonb)) loop
  if e.key !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Data eccezione non valida';end if;
  begin giorno:=e.key::date; exception when others then raise exception 'Data eccezione non valida';end;
  if to_char(giorno,'YYYY-MM-DD')<>e.key or jsonb_typeof(e.value)<>'number' then raise exception 'Eccezione di calendario non valida';end if;
  if (e.value::text)::numeric<>trunc((e.value::text)::numeric) or (e.value::text)::numeric not between 0 and 1440 then raise exception 'Minuti eccezione non validi';end if;
 end loop;
 if octet_length(new.dati::text)>32000 then raise exception 'Configurazione troppo estesa'; end if;
 return new;
end $$;
revoke all on function public.hr_valida_configurazione_contratto() from public,anon,authenticated;
drop trigger if exists hr_contratti_validazione on public.hr_contratti_configurati;
create trigger hr_contratti_validazione before insert on public.hr_contratti_configurati for each row execute function public.hr_valida_configurazione_contratto();

create or replace function public.hr_salva_configurazione_contratto(p_company uuid,p_profilo uuid,p_dal date,p_dati jsonb,p_attesa integer,p_richiesta uuid)
returns public.hr_contratti_configurati language plpgsql security invoker set search_path=public,pg_temp as $$
declare precedente public.hr_contratti_configurati; risultato public.hr_contratti_configurati; corrente integer;
begin
 if auth.uid() is null or public.puo_modificare_persone(p_company) is distinct from true then raise exception 'Operazione non consentita' using errcode='42501';end if;
 if p_richiesta is null or p_dal is null or p_attesa is null or p_attesa<0 then raise exception 'Configurazione non valida';end if;
 if p_profilo is not null and not exists(select 1 from public.hr_profili where id=p_profilo and company_id=p_company)then raise exception 'Persona non accessibile' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('hr-contratto:'||p_company::text||':'||coalesce(p_profilo::text,'azienda'),0));
 select * into precedente from public.hr_contratti_configurati where company_id=p_company and richiesta_id=p_richiesta;
 if found then
  if precedente.profilo_id is distinct from p_profilo or precedente.valido_dal<>p_dal or precedente.dati is distinct from p_dati then raise exception 'Richiesta già usata con dati diversi';end if;
  return precedente;
 end if;
 select coalesce(max(revisione),0) into corrente from public.hr_contratti_configurati where company_id=p_company and profilo_id is not distinct from p_profilo;
 if corrente<>p_attesa then raise exception 'Configurazione aggiornata da un altro utente: ricarica prima di salvare' using errcode='40001';end if;
 insert into public.hr_contratti_configurati(company_id,profilo_id,revisione,valido_dal,dati,richiesta_id,created_by)
 values(p_company,p_profilo,corrente+1,p_dal,p_dati,p_richiesta,auth.uid()) returning * into risultato;
 return risultato;
end $$;
revoke all on function public.hr_salva_configurazione_contratto(uuid,uuid,date,jsonb,integer,uuid) from public,anon;
grant execute on function public.hr_salva_configurazione_contratto(uuid,uuid,date,jsonb,integer,uuid) to authenticated;
