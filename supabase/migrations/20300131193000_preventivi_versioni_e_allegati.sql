-- Preventivi: modificare un preventivo già vinto (nuova versione) e allegati interni (28/12/2026).
--
-- 1. `preventivi_versioni`: da quale preventivo nasce ogni versione, per tutti i tipi. La revisione esisteva solo per
--    il classico (quotes.parent_quote_id), i serramenti (parent_id) e il fotovoltaico (versione_padre_id): computi e
--    preventivatori non avevano legame. Quei tre si registrano qui da soli, con un trigger.
-- 2. `nuova_versione_preventivo`: la copia di sempre (duplica_preventivo_atomic) più il legame, in una transazione.
--    L'originale non viene toccato: contratto firmato, importo e data restano com'erano.
-- 3. Il documento del cliente di una versione porta `parent_quote_id`: così vale la regola che c'è già, una commessa
--    sola per tutte le versioni. Per i preventivatori la stessa regola la tiene un trigger su `ordine_id`.
-- 4. `preventivi_allegati` e il contenitore privato `preventivi-allegati`: file interni, mai nel PDF né al cliente.

set local lock_timeout = '3s';

create table if not exists public.preventivi_versioni (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  tipo text not null check (tipo in ('classico','computo','ristrutturazione','bagni','tetti','climatizzazione','elettrico','termoidraulico','pavimenti','piscine','fv','sr')),
  radice_id uuid not null,
  origine_id uuid not null,
  documento_id uuid not null,
  numero integer not null check (numero >= 2),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (company_id, documento_id),
  unique (company_id, radice_id, numero)
);
comment on table public.preventivi_versioni is 'Versioni dei preventivi: documento_id è la versione `numero` della serie che parte da radice_id (la versione 1). Le scrive il database.';

create table if not exists public.preventivi_allegati (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  tipo text not null check (tipo in ('classico','computo','ristrutturazione','bagni','tetti','climatizzazione','elettrico','termoidraulico','pavimenti','piscine','fv','sr')),
  documento_id uuid not null,
  file_name text not null check (length(file_name) between 1 and 200),
  storage_path text not null unique,
  mime_type text,
  size_bytes bigint check (size_bytes >= 0),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
comment on table public.preventivi_allegati is 'File interni di un preventivo: li vede solo l''ufficio, non entrano nel PDF né arrivano al cliente.';
create index if not exists preventivi_allegati_documento on public.preventivi_allegati (company_id, documento_id);

alter table public.preventivi_versioni enable row level security;
alter table public.preventivi_allegati enable row level security;
revoke all on public.preventivi_versioni, public.preventivi_allegati from public, anon, authenticated;
grant select, insert on public.preventivi_versioni to authenticated;
grant select, insert, delete on public.preventivi_allegati to authenticated;
grant all on public.preventivi_versioni, public.preventivi_allegati to service_role;

-- Il preventivo esiste, è dell'azienda e chi chiede lo vede: SECURITY INVOKER, decidono le regole della sua tabella.
create or replace function public.preventivo_visibile(p_azienda uuid, p_tipo text, p_documento uuid)
returns boolean language plpgsql stable set search_path to '' as $$
declare t text := public.preventivo_tabella_copia(p_tipo); si boolean;
begin
  if t is null or p_documento is null then return false; end if;
  execute format('select exists(select 1 from public.%I where id=$1 and company_id=$2)', t) into si using p_documento, p_azienda;
  return si;
end $$;
revoke all on function public.preventivo_visibile(uuid, text, uuid) from public, anon;
grant execute on function public.preventivo_visibile(uuid, text, uuid) to authenticated, service_role;

create or replace function public.preventivo_file_interno(p_azienda uuid, p_tipo text, p_documento uuid, p_modifica boolean)
returns boolean language sql stable set search_path to '' as $$
  select not (select public.utente_bloccato()) and not (select public.utente_e_cliente_esterno())
     and (((select public.has_role((select auth.uid()), 'super_admin'::public.app_role)) and p_azienda = (select public.get_my_company_id()))
          or p_azienda = any (public.aziende_con_permesso(case when p_modifica then 'can_edit_preventivi' else 'can_view_preventivi' end)))
     and (not p_modifica or not public.utente_sola_lettura(p_azienda))
     and public.preventivo_visibile(p_azienda, p_tipo, p_documento)
$$;
revoke all on function public.preventivo_file_interno(uuid, text, uuid, boolean) from public, anon;
grant execute on function public.preventivo_file_interno(uuid, text, uuid, boolean) to authenticated, service_role;

-- Percorso: <azienda>/<tipo>/<preventivo>/<file>. Un percorso scritto in altro modo non passa.
create or replace function public.preventivo_percorso_interno(p_percorso text, p_modifica boolean)
returns boolean language plpgsql stable set search_path to '' as $$
declare p text[];
begin
  p := regexp_match(p_percorso, '^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/([a-z]+)/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/[^/]+$');
  if p is null then return false; end if;
  return public.preventivo_file_interno(p[1]::uuid, p[2], p[3]::uuid, p_modifica);
end $$;
revoke all on function public.preventivo_percorso_interno(text, boolean) from public, anon;
grant execute on function public.preventivo_percorso_interno(text, boolean) to authenticated, service_role;

drop policy if exists preventivi_versioni_lettura on public.preventivi_versioni;
create policy preventivi_versioni_lettura on public.preventivi_versioni for select to authenticated
  using (not (select public.utente_bloccato()) and not (select public.utente_e_cliente_esterno())
         and (((select public.has_role((select auth.uid()), 'super_admin'::public.app_role)) and company_id = (select public.get_my_company_id()))
              or company_id in (select unnest(public.aziende_con_permesso('can_view_preventivi')))));
drop policy if exists preventivi_versioni_inserimento on public.preventivi_versioni;
create policy preventivi_versioni_inserimento on public.preventivi_versioni for insert to authenticated
  with check (created_by = (select auth.uid())
              and public.preventivo_file_interno(company_id, tipo, origine_id, true)
              and public.preventivo_visibile(company_id, tipo, documento_id));

drop policy if exists preventivi_allegati_lettura on public.preventivi_allegati;
create policy preventivi_allegati_lettura on public.preventivi_allegati for select to authenticated
  using (public.preventivo_file_interno(company_id, tipo, documento_id, false));
drop policy if exists preventivi_allegati_inserimento on public.preventivi_allegati;
create policy preventivi_allegati_inserimento on public.preventivi_allegati for insert to authenticated
  with check (created_by = (select auth.uid())
              and storage_path like company_id::text || '/' || tipo || '/' || documento_id::text || '/%'
              and public.preventivo_file_interno(company_id, tipo, documento_id, true));
drop policy if exists preventivi_allegati_eliminazione on public.preventivi_allegati;
create policy preventivi_allegati_eliminazione on public.preventivi_allegati for delete to authenticated
  using (public.preventivo_file_interno(company_id, tipo, documento_id, true));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('preventivi-allegati', 'preventivi-allegati', false, 20971520, array[
  'application/pdf','image/jpeg','image/png','image/webp','image/heic','image/heif','image/gif','text/plain','text/csv',
  'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/zip','application/octet-stream'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists preventivi_allegati_file_lettura on storage.objects;
create policy preventivi_allegati_file_lettura on storage.objects for select to authenticated
  using (bucket_id = 'preventivi-allegati' and public.preventivo_percorso_interno(name, false));
drop policy if exists preventivi_allegati_file_carica on storage.objects;
create policy preventivi_allegati_file_carica on storage.objects for insert to authenticated
  with check (bucket_id = 'preventivi-allegati' and public.preventivo_percorso_interno(name, true));
drop policy if exists preventivi_allegati_file_toglie on storage.objects;
create policy preventivi_allegati_file_toglie on storage.objects for delete to authenticated
  using (bucket_id = 'preventivi-allegati' and public.preventivo_percorso_interno(name, true));

-- Il numero della prossima versione: la radice è la 1. Il lucchetto evita due versioni con lo stesso numero.
create or replace function private.preventivo_radice_e_numero(p_azienda uuid, p_origine uuid, out radice uuid, out numero integer)
language plpgsql security definer set search_path to '' as $$
begin
  select v.radice_id into radice from public.preventivi_versioni v where v.company_id = p_azienda and v.documento_id = p_origine;
  radice := coalesce(radice, p_origine);
  perform pg_advisory_xact_lock(hashtextextended('preventivi-versioni:' || radice::text, 20261228));
  select coalesce(max(v.numero), 1) + 1 into numero from public.preventivi_versioni v where v.company_id = p_azienda and v.radice_id = radice;
end $$;
revoke all on function private.preventivo_radice_e_numero(uuid, uuid) from public, anon;
grant execute on function private.preventivo_radice_e_numero(uuid, uuid) to authenticated, service_role;

-- Classico, serramenti e fotovoltaico hanno già il loro «padre»: la versione si registra da sola.
create or replace function private.preventivo_versione_dal_padre()
returns trigger language plpgsql security definer set search_path to '' as $$
declare padre uuid := nullif(to_jsonb(new) ->> tg_argv[1], '')::uuid; r record;
begin
  if padre is null or coalesce(to_jsonb(new) ->> 'source', '') like 'modulo:%' then return null; end if;
  select * into r from private.preventivo_radice_e_numero(new.company_id, padre);
  insert into public.preventivi_versioni (company_id, tipo, radice_id, origine_id, documento_id, numero, created_by)
  values (new.company_id, tg_argv[0], r.radice, padre, new.id, r.numero, auth.uid())
  on conflict do nothing;
  return null;
end $$;
revoke all on function private.preventivo_versione_dal_padre() from public, anon, authenticated;
drop trigger if exists preventivo_versione on public.quotes;
create trigger preventivo_versione after insert on public.quotes
  for each row when (new.parent_quote_id is not null) execute function private.preventivo_versione_dal_padre('classico', 'parent_quote_id');
drop trigger if exists preventivo_versione on public.sr_progetti;
create trigger preventivo_versione after insert on public.sr_progetti
  for each row when (new.parent_id is not null) execute function private.preventivo_versione_dal_padre('sr', 'parent_id');
drop trigger if exists preventivo_versione on public.fv_progetti;
create trigger preventivo_versione after insert on public.fv_progetti
  for each row when (new.versione_padre_id is not null) execute function private.preventivo_versione_dal_padre('fv', 'versione_padre_id');

-- Le versioni già esistenti (una ventina).
with recursive figli as (
  select company_id, 'classico'::text as tipo, id, parent_quote_id as padre, created_at from public.quotes where parent_quote_id is not null and coalesce(source, '') not like 'modulo:%'
  union all select company_id, 'sr', id, parent_id, created_at from public.sr_progetti where parent_id is not null
  union all select company_id, 'fv', id, versione_padre_id, created_at from public.fv_progetti where versione_padre_id is not null
), su as (
  select f.*, f.padre as cima, 1 as passo from figli f
  union all select su.company_id, su.tipo, su.id, su.padre, su.created_at, f.padre, su.passo + 1 from su join figli f on f.id = su.cima where su.passo < 50
), cime as (select distinct on (id) * from su order by id, passo desc)
insert into public.preventivi_versioni (company_id, tipo, radice_id, origine_id, documento_id, numero, created_by, created_at)
select company_id, tipo, cima, padre, id, 1 + row_number() over (partition by company_id, cima order by created_at, id), null, coalesce(created_at, now()) from cime
on conflict do nothing;

-- Il documento del cliente di una versione punta a quello dell'originale. Gira dopo il controllo dei permessi (zz_…):
-- per chi lo prepara è un preventivo come gli altri.
create or replace function private.quote_modulo_versione()
returns trigger language plpgsql security definer set search_path to '' as $$
declare v record; doc text := split_part(new.source, ':', 3);
begin
  if new.parent_quote_id is not null or doc !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then return new; end if;
  select radice_id, numero into v from public.preventivi_versioni where company_id = new.company_id and documento_id = doc::uuid;
  if v.radice_id is null then return new; end if;
  select q.id into new.parent_quote_id from public.quotes q
   where q.company_id = new.company_id and q.id <> new.id
     and q.source = 'modulo:' || split_part(new.source, ':', 2) || ':' || v.radice_id::text
   order by q.created_at limit 1;
  if new.parent_quote_id is not null then new.revision_number := v.numero - 1; end if;
  return new;
end $$;
revoke all on function private.quote_modulo_versione() from public, anon, authenticated;
drop trigger if exists zzz_quote_modulo_versione on public.quotes;
create trigger zzz_quote_modulo_versione before insert on public.quotes
  for each row when (new.source like 'modulo:%') execute function private.quote_modulo_versione();

-- Una commessa sola per tutte le versioni di un preventivatore.
create or replace function private.preventivo_una_commessa_per_serie()
returns trigger language plpgsql security definer set search_path to '' as $$
declare radice uuid; altra text;
begin
  select v.radice_id into radice from public.preventivi_versioni v where v.company_id = new.company_id and v.documento_id = new.id;
  radice := coalesce(radice, new.id);
  execute format('select o.order_code from public.%I p join public.orders o on o.id = p.ordine_id and o.deleted_at is null
     where p.company_id = $1 and p.id <> $2 and p.ordine_id is distinct from $3
       and (p.id = $4 or p.id in (select documento_id from public.preventivi_versioni where company_id = $1 and radice_id = $4)) limit 1', tg_table_name)
    into altra using new.company_id, new.id, new.ordine_id, radice;
  if altra is not null then
    raise exception 'Un''altra versione di questo preventivo è già la commessa %: porta la differenza in quella commessa come lavoro extra.', altra using errcode = '23505';
  end if;
  return new;
end $$;
revoke all on function private.preventivo_una_commessa_per_serie() from public, anon, authenticated;
do $$ declare t text; begin
  foreach t in array array['rst_progetti','bgn_progetti','tet_progetti','clm_progetti','ele_progetti','idr_progetti','pav_progetti','pis_progetti','sr_progetti','fv_progetti'] loop
    execute format('drop trigger if exists preventivo_una_commessa on public.%I', t);
    execute format('create trigger preventivo_una_commessa before update of ordine_id on public.%I for each row when (new.ordine_id is not null and new.ordine_id is distinct from old.ordine_id) execute function private.preventivo_una_commessa_per_serie()', t);
  end loop;
end $$;

-- Nuova versione: stessi argomenti e stessa risposta di duplica_preventivo_atomic (serramenti e fotovoltaico hanno la loro).
create or replace function public.nuova_versione_preventivo(p_company_id uuid, p_tipo text, p_source_id uuid, p_request_id uuid, p_opzioni jsonb default '{}'::jsonb)
returns jsonb language plpgsql set search_path to '' as $$
declare esito jsonb; nuovo uuid; r record;
begin
  if p_tipo in ('sr', 'fv') then raise exception 'Unsupported document type' using errcode = '22023'; end if;
  esito := public.duplica_preventivo_atomic(p_company_id, p_tipo, p_source_id, p_request_id,
    p_opzioni || jsonb_build_object('comeRevisione', p_tipo = 'classico', 'mantieniCliente', true));
  if (esito ->> 'riusata')::boolean or p_tipo = 'classico' then return esito; end if;
  nuovo := (esito ->> 'id')::uuid;
  select * into r from private.preventivo_radice_e_numero(p_company_id, p_source_id);
  insert into public.preventivi_versioni (company_id, tipo, radice_id, origine_id, documento_id, numero)
  values (p_company_id, p_tipo, r.radice, p_source_id, nuovo, r.numero);
  -- La copia del computo aggiunge « (copia)» al titolo: questa è una versione, il titolo resta il suo.
  if p_tipo = 'computo' then
    update public.computo_preventivo_drafts set revision = revision + 1,
      payload = jsonb_set(payload, '{titolo}', to_jsonb(regexp_replace(coalesce(payload ->> 'titolo', ''), ' \(copia\)$', '')))
     where id = nuovo and company_id = p_company_id;
  end if;
  return esito || jsonb_build_object('versione', r.numero);
end $$;
revoke all on function public.nuova_versione_preventivo(uuid, text, uuid, uuid, jsonb) from public, anon;
grant execute on function public.nuova_versione_preventivo(uuid, text, uuid, uuid, jsonb) to authenticated, service_role;
