-- Pedaggi Telepass, carburante e GPS (22/12/2026): i movimenti, il furgone e la commessa di ognuno.
--
-- Pedaggi e carburante sono la stessa cosa vista da qui: un file con data, importo e targa (o numero dell'apparato o
-- della carta). Il GPS non porta importi: dice in quale cantiere si è fermato il furgone quel giorno, ed è una prova.
--
-- Non è un costo in più: la spesa resta la fattura Telepass (una riga sola «PEDAGGI AUTOSTRADALI» per tutta
-- l'azienda). Qui si decide solo di quale furgone e di quale commessa è ogni passaggio, per poterla dividere.
--
-- Le tabelle non sono leggibili dal browser: si passa dalle funzioni, che chiedono «Mezzi», «Commesse» e «Costi».
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create table if not exists public.pedaggi_movimenti (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  lotto uuid not null,
  nome_file text not null,
  caricato_il timestamptz not null default now(),
  caricato_da uuid,
  impronta text not null,
  giorno date not null,
  ora time,
  apparato text,
  targa text,
  entrata text,
  uscita text,
  descrizione text,
  importo numeric(12,2) not null,
  -- Il mezzo scelto a mano o fissato alla conferma. Finché è vuoto lo dicono la targa o l'apparato.
  mezzo_id uuid references public.mezzi(id) on delete set null,
  destinazione text not null default 'da_decidere' check (destinazione in ('da_decidere','commessa','generale')),
  order_id uuid references public.orders(id) on delete set null,
  deciso_il timestamptz,
  deciso_da uuid,
  unique (company_id, impronta),
  check (order_id is null or destinazione = 'commessa')
);
create index if not exists pedaggi_movimenti_giorno on public.pedaggi_movimenti(company_id, giorno);
create index if not exists pedaggi_movimenti_lotto on public.pedaggi_movimenti(company_id, lotto);
create index if not exists pedaggi_movimenti_mezzo on public.pedaggi_movimenti(mezzo_id) where mezzo_id is not null;
create index if not exists pedaggi_movimenti_order on public.pedaggi_movimenti(order_id) where order_id is not null;

alter table public.pedaggi_movimenti add column if not exists tipo text not null default 'pedaggio';
alter table public.pedaggi_movimenti add column if not exists litri numeric(10,2);
alter table public.pedaggi_movimenti add column if not exists km integer;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'pedaggi_movimenti_tipo_check' and conrelid = 'public.pedaggi_movimenti'::regclass) then
    alter table public.pedaggi_movimenti add constraint pedaggi_movimenti_tipo_check check (tipo in ('pedaggio','carburante'));
  end if;
end $$;

-- Un apparato può passare da un furgone a un altro: vale dalla data indicata fino alla successiva.
create table if not exists public.pedaggi_apparati (
  company_id uuid not null references public.companies(id) on delete cascade,
  apparato text not null,
  dal date not null,
  mezzo_id uuid not null references public.mezzi(id) on delete cascade,
  creato_da uuid,
  creato_il timestamptz not null default now(),
  primary key (company_id, apparato, dal)
);
create index if not exists pedaggi_apparati_mezzo on public.pedaggi_apparati(mezzo_id);

-- Il GPS dei furgoni: un programma per azienda. Le credenziali le scrive e le legge solo la funzione sul server.
create table if not exists public.gps_connessioni (
  company_id uuid primary key references public.companies(id) on delete cascade,
  fornitore text not null check (fornitore in ('geotab','webfleet')),
  archivio text not null,
  utente text not null,
  segreto_cifrato text,
  stato text not null default 'collegato' check (stato in ('collegato','da_ricollegare','scollegato')),
  ultimo_giro timestamptz,
  ultimo_errore text,
  occupato_fino timestamptz,
  collegato_da uuid,
  creato_il timestamptz not null default now()
);
-- Solo le soste, non il percorso: per sapere in quale cantiere era il furgone basta questo.
create table if not exists public.gps_soste (
  company_id uuid not null references public.companies(id) on delete cascade,
  chiave text not null,
  targa text,
  nome text,
  arrivo timestamptz not null,
  partenza timestamptz not null,
  lat double precision not null,
  lng double precision not null,
  primary key (company_id, chiave)
);
create index if not exists gps_soste_arrivo on public.gps_soste(company_id, arrivo);
alter table public.gps_connessioni enable row level security;
alter table public.gps_soste enable row level security;
revoke all on public.gps_connessioni, public.gps_soste from public, anon, authenticated;

alter table public.pedaggi_movimenti enable row level security;
alter table public.pedaggi_apparati enable row level security;
revoke all on public.pedaggi_movimenti, public.pedaggi_apparati from public, anon, authenticated;

create or replace function private.pedaggi_accesso(p_company uuid, p_scrive boolean)
returns void language plpgsql stable set search_path = '' as $$
begin
  if private.mezzi_giri_accesso(p_company, p_scrive) is not true
    or public.has_permission_for_company(auth.uid(), 'can_view_costs', p_company) is not true then
    raise insufficient_privilege using message = 'Per i pedaggi servono i permessi Mezzi, Commesse e Costi';
  end if;
end $$;
revoke all on function private.pedaggi_accesso(uuid, boolean) from public, anon, authenticated;

create or replace function private.pedaggi_codice(p text) returns text
language sql immutable set search_path = '' as $$
  select nullif(upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g')), '')
$$;
revoke all on function private.pedaggi_codice(text) from public, anon, authenticated;

-- Le firme senza il tipo erano la prima versione: con entrambe la chiamata sarebbe ambigua.
drop function if exists public.pedaggi_carica(uuid, uuid, text, jsonb);
drop function if exists public.pedaggi_elenco(uuid, date, date);

create or replace function public.pedaggi_carica(p_company uuid, p_lotto uuid, p_file text, p_righe jsonb, p_tipo text default 'pedaggio')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_nuove integer; v_totale integer;
begin
  perform private.pedaggi_accesso(p_company, true);
  if p_lotto is null or jsonb_typeof(p_righe) is distinct from 'array' then raise exception 'File non valido'; end if;
  if p_tipo is null or p_tipo not in ('pedaggio','carburante') then raise exception 'File non valido'; end if;
  v_totale := jsonb_array_length(p_righe);
  if v_totale = 0 or v_totale > 5000 then raise exception 'Carica da 1 a 5.000 movimenti alla volta'; end if;
  insert into public.pedaggi_movimenti(company_id, lotto, nome_file, caricato_da, impronta, giorno, ora, apparato, targa, entrata, uscita, descrizione, importo, tipo, litri, km)
  select p_company, p_lotto, left(coalesce(nullif(btrim(p_file), ''), 'File'), 200), auth.uid(), case p_tipo when 'carburante' then 'carburante|' else '' end || left(r.impronta, 480), r.giorno, r.ora,
    private.pedaggi_codice(left(r.apparato, 60)), private.pedaggi_codice(left(r.targa, 20)),
    nullif(left(btrim(r.entrata), 200), ''), nullif(left(btrim(r.uscita), 200), ''), nullif(left(btrim(r.descrizione), 300), ''), r.importo, p_tipo, r.litri, r.km
  from jsonb_to_recordset(p_righe) as r(impronta text, giorno date, ora time, apparato text, targa text, entrata text, uscita text, descrizione text, importo numeric, litri numeric, km integer)
  on conflict (company_id, impronta) do nothing;
  get diagnostics v_nuove = row_count;
  return jsonb_build_object('nuovi', v_nuove, 'gia_presenti', v_totale - v_nuove);
end $$;

create or replace function public.pedaggi_elenco(p_company uuid, p_dal date, p_al date, p_tipo text default 'pedaggio')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  perform private.pedaggi_accesso(p_company, false);
  if p_dal is null or p_al is null or p_al < p_dal or p_al - p_dal > 92 then raise exception 'Scegli un periodo di al massimo tre mesi'; end if;
  with mov as materialized (
    select m.*, coalesce(m.mezzo_id,
      -- Una targa scritta su due mezzi non dice di chi è il pedaggio.
      (select case when count(*) = 1 then (array_agg(z.id))[1] end from public.mezzi z
        where z.company_id = p_company and z.deleted_at is null and m.targa is not null and private.pedaggi_codice(z.targa) = m.targa),
      (select a.mezzo_id from public.pedaggi_apparati a join public.mezzi z on z.id = a.mezzo_id and z.deleted_at is null
        where a.company_id = p_company and a.apparato = m.apparato and a.dal <= m.giorno order by a.dal desc limit 1)
    ) as mezzo
    from public.pedaggi_movimenti m where m.company_id = p_company and m.tipo = p_tipo and m.giorno between p_dal and p_al
  ), giorni as materialized (
    select distinct mezzo, giorno from mov where mezzo is not null
  ), prove as (
    select g.mezzo, g.giorno, x.order_id, 'rapportino'::text fonte from giorni g
      join public.mezzi_giornate x on x.company_id = p_company and x.mezzo_id = g.mezzo and x.giorno = g.giorno and x.usato and x.order_id is not null
    union
    select g.mezzo, g.giorno, (t->>'order_id')::uuid, 'viaggio' from giorni g
      join public.mezzi_viaggi x on x.company_id = p_company and x.mezzo_id = g.mezzo and x.stato in ('inviato','verificato')
        and (x.partenza at time zone 'Europe/Rome')::date <= g.giorno and (x.arrivo at time zone 'Europe/Rome')::date >= g.giorno
      cross join lateral jsonb_array_elements(x.tratte) t where nullif(t->>'order_id', '') is not null
    union
    -- Chi aveva in carico il furgone quel giorno, e su quale commessa ha timbrato.
    select g.mezzo, g.giorno, h.order_id, 'timbratura' from giorni g
      join public.mezzi_assegnazioni a on a.company_id = p_company and a.mezzo_id = g.mezzo and a.hr_profilo_id is not null
      join public.hr_timbrature h on h.company_id = p_company and h.profilo_id = a.hr_profilo_id and h.data_evento = g.giorno
        and h.order_id is not null and h."timestamp" >= a.dal and (a.al is null or h."timestamp" <= a.al)
    union
    select g.mezzo, g.giorno, a.order_id, 'assegnazione' from giorni g
      join public.mezzi_assegnazioni a on a.company_id = p_company and a.mezzo_id = g.mezzo and a.order_id is not null
        and (a.dal at time zone 'Europe/Rome')::date <= g.giorno and (a.al is null or (a.al at time zone 'Europe/Rome')::date >= g.giorno)
    union
    -- Il GPS: il furgone si è fermato almeno dieci minuti entro 250 metri dal cantiere.
    select g.mezzo, g.giorno, o.id, 'gps' from giorni g
      join public.mezzi z on z.id = g.mezzo and private.pedaggi_codice(z.targa) is not null
      join public.gps_soste x on x.company_id = p_company and private.pedaggi_codice(x.targa) = private.pedaggi_codice(z.targa)
        and x.arrivo < ((g.giorno + 1)::timestamp at time zone 'Europe/Rome') and x.partenza > (g.giorno::timestamp at time zone 'Europe/Rome')
        and x.partenza - x.arrivo >= interval '10 minutes'
      join public.orders o on o.company_id = p_company and o.deleted_at is null
        and o.work_lat between x.lat - 0.0025 and x.lat + 0.0025 and o.work_lng between x.lng - 0.0036 and x.lng + 0.0036
        and power((o.work_lat - x.lat) * 111320, 2) + power((o.work_lng - x.lng) * 111320 * cos(radians(x.lat)), 2) <= 62500
  ), citate as (
    select o.id, concat_ws(' · ', o.order_code, nullif(btrim(o.description), '')) nome
    from public.orders o where o.company_id = p_company and o.deleted_at is null
      and o.id in (select order_id from prove union select order_id from mov where order_id is not null) and public.ufficio_vede_commessa(o.id)
  )
  select jsonb_build_object(
    'movimenti', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'lotto', m.lotto, 'giorno', m.giorno, 'ora', left(m.ora::text, 5),
        'apparato', m.apparato, 'targa', m.targa, 'entrata', m.entrata, 'uscita', m.uscita, 'descrizione', m.descrizione, 'importo', m.importo, 'litri', m.litri, 'km', m.km,
        -- Commessa cancellata del tutto: il pedaggio torna da decidere.
        'mezzo_id', m.mezzo, 'destinazione', case when m.destinazione = 'commessa' and m.order_id is null then 'da_decidere' else m.destinazione end, 'order_id', m.order_id) order by m.giorno, m.ora, m.id), '[]'::jsonb) from mov m),
    'prove', (select coalesce(jsonb_agg(jsonb_build_object('mezzo_id', p.mezzo, 'giorno', p.giorno, 'order_id', p.order_id, 'fonte', p.fonte)), '[]'::jsonb)
        from prove p join citate c on c.id = p.order_id),
    'commesse', (select coalesce(jsonb_object_agg(id, nome), '{}'::jsonb) from citate),
    'mezzi', (select coalesce(jsonb_agg(jsonb_build_object('id', z.id, 'nome', z.nome, 'targa', z.targa) order by z.nome), '[]'::jsonb) from public.mezzi z
        where z.company_id = p_company and z.deleted_at is null and z.tipo in ('furgone','autocarro','autovettura','altro')),
    'caricamenti', (select coalesce(jsonb_agg(x order by x.caricato_il desc), '[]'::jsonb) from (
        select lotto, min(nome_file) nome_file, min(caricato_il) caricato_il, count(*) movimenti, count(*) filter (where destinazione <> 'da_decidere') decisi
        from mov group by lotto) x)
  ) into v;
  return v;
end $$;

create or replace function public.pedaggi_apparato_collega(p_company uuid, p_apparato text, p_mezzo uuid, p_dal date)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.pedaggi_accesso(p_company, true);
  if private.pedaggi_codice(p_apparato) is null or p_dal is null
    or not exists (select 1 from public.mezzi z where z.id = p_mezzo and z.company_id = p_company and z.deleted_at is null) then
    raise exception 'Scegli il furgone e la data';
  end if;
  insert into public.pedaggi_apparati(company_id, apparato, dal, mezzo_id, creato_da)
  values (p_company, private.pedaggi_codice(p_apparato), p_dal, p_mezzo, auth.uid())
  on conflict (company_id, apparato, dal) do update set mezzo_id = excluded.mezzo_id, creato_da = excluded.creato_da, creato_il = now();
end $$;

-- Tutto o niente: se una sola scelta non è valida non se ne salva nessuna.
create or replace function public.pedaggi_decidi(p_company uuid, p_scelte jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_attese integer; v_salvate integer;
begin
  perform private.pedaggi_accesso(p_company, true);
  if jsonb_typeof(p_scelte) is distinct from 'array' or jsonb_array_length(p_scelte) not between 1 and 5000 then raise exception 'Nessuna scelta da salvare'; end if;
  v_attese := jsonb_array_length(p_scelte);
  if exists (select 1 from jsonb_to_recordset(p_scelte) as s(destinazione text, order_id uuid, mezzo_id uuid)
    where s.destinazione is null or s.destinazione not in ('da_decidere','commessa','generale') or (s.destinazione = 'commessa') <> (s.order_id is not null)) then
    raise exception 'Scegli la commessa oppure «Spese generali»';
  end if;
  if exists (select 1 from (select distinct s.order_id from jsonb_to_recordset(p_scelte) as s(order_id uuid) where s.order_id is not null) s
    where not exists (select 1 from public.orders o where o.id = s.order_id and o.company_id = p_company and o.deleted_at is null and public.ufficio_vede_commessa(o.id))) then
    raise insufficient_privilege using message = 'Commessa non disponibile';
  end if;
  if exists (select 1 from (select distinct s.mezzo_id from jsonb_to_recordset(p_scelte) as s(mezzo_id uuid) where s.mezzo_id is not null) s
    where not exists (select 1 from public.mezzi z where z.id = s.mezzo_id and z.company_id = p_company and z.deleted_at is null)) then
    raise insufficient_privilege using message = 'Furgone non disponibile';
  end if;
  update public.pedaggi_movimenti m set destinazione = s.destinazione, order_id = s.order_id,
    mezzo_id = case when s.destinazione = 'da_decidere' then null else s.mezzo_id end,
    deciso_il = case when s.destinazione = 'da_decidere' then null else now() end,
    deciso_da = case when s.destinazione = 'da_decidere' then null else auth.uid() end
  from jsonb_to_recordset(p_scelte) as s(id uuid, destinazione text, order_id uuid, mezzo_id uuid)
  where m.id = s.id and m.company_id = p_company;
  get diagnostics v_salvate = row_count;
  if v_salvate <> v_attese then raise exception 'Alcuni pedaggi non ci sono più: ricarica la pagina'; end if;
  return v_salvate;
end $$;

create or replace function public.pedaggi_caricamento_annulla(p_company uuid, p_lotto uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare v integer;
begin
  perform private.pedaggi_accesso(p_company, true);
  delete from public.pedaggi_movimenti where company_id = p_company and lotto = p_lotto;
  get diagnostics v = row_count;
  return v;
end $$;

create or replace function public.gps_stato(p_company uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if private.mezzi_giri_accesso(p_company, false) is not true then
    raise insufficient_privilege using message = 'Per il GPS servono i permessi Mezzi e Commesse';
  end if;
  select jsonb_build_object('fornitore', c.fornitore, 'archivio', c.archivio, 'utente', c.utente, 'stato', c.stato, 'ultimo_giro', c.ultimo_giro, 'errore', c.ultimo_errore,
    'furgoni', (select count(distinct private.pedaggi_codice(x.targa)) from public.gps_soste x join public.mezzi z on z.company_id = p_company and z.deleted_at is null
        and private.pedaggi_codice(z.targa) = private.pedaggi_codice(x.targa) where x.company_id = p_company),
    -- Senza targa, o con una targa che non è di nessun mezzo: da sistemare in anagrafica o nel programma del GPS.
    'non_trovati', (select coalesce(jsonb_agg(distinct coalesce(nullif(x.targa, ''), x.nome)), '[]'::jsonb) from public.gps_soste x where x.company_id = p_company
        and not exists (select 1 from public.mezzi z where z.company_id = p_company and z.deleted_at is null and private.pedaggi_codice(z.targa) = private.pedaggi_codice(x.targa))))
  into v from public.gps_connessioni c where c.company_id = p_company and c.stato <> 'scollegato';
  return v;
end $$;

create or replace function public.gps_scollega(p_company uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_company is distinct from public.get_effective_company_id() or public.mcp_e_admin_azienda(auth.uid(), p_company) is not true then
    raise insufficient_privilege using message = 'Lo può fare solo l''amministratore dell''azienda';
  end if;
  update public.gps_connessioni set stato = 'scollegato', segreto_cifrato = null, ultimo_errore = null where company_id = p_company;
end $$;

-- Una connessione per volta e mai due giri insieme sulla stessa azienda. Solo il server.
create or replace function public.gps_prendi(p_max integer, p_company uuid default null)
returns setof public.gps_connessioni language sql security definer set search_path = '' as $$
  update public.gps_connessioni c set occupato_fino = now() + interval '4 minutes', ultimo_giro = now()
  where c.company_id in (select x.company_id from public.gps_connessioni x
    where x.stato = 'collegato' and x.segreto_cifrato is not null and (x.occupato_fino is null or x.occupato_fino < now())
      and (p_company is null or x.company_id = p_company)
    order by x.ultimo_giro nulls first limit greatest(1, least(p_max, 20)) for update skip locked)
  returning c.*;
$$;
revoke all on function public.gps_prendi(integer, uuid) from public, anon, authenticated;
grant execute on function public.gps_prendi(integer, uuid) to service_role;

revoke all on function public.pedaggi_carica(uuid, uuid, text, jsonb, text), public.pedaggi_elenco(uuid, date, date, text),
  public.pedaggi_apparato_collega(uuid, text, uuid, date), public.pedaggi_decidi(uuid, jsonb),
  public.pedaggi_caricamento_annulla(uuid, uuid),
  public.gps_stato(uuid), public.gps_scollega(uuid) from public, anon;
grant execute on function public.pedaggi_carica(uuid, uuid, text, jsonb, text), public.pedaggi_elenco(uuid, date, date, text),
  public.pedaggi_apparato_collega(uuid, text, uuid, date), public.pedaggi_decidi(uuid, jsonb),
  public.pedaggi_caricamento_annulla(uuid, uuid),
  public.gps_stato(uuid), public.gps_scollega(uuid) to authenticated;

-- Una password non va in una copia di sicurezza, e le soste si riscaricano.
do $patch$
declare d text;
begin
  if to_regprocedure('public.admin_backup_esclusioni()') is null then return; end if;
  d := pg_get_functiondef('public.admin_backup_esclusioni()'::regprocedure);
  if strpos(d, 'gps_connessioni') = 0 then
    if strpos(d, ') AS v(tabella, motivo)') = 0 then raise exception 'admin_backup_esclusioni: elenco diverso da quello atteso'; end if;
    execute replace(d, ') AS v(tabella, motivo)', E',\n    (''gps_connessioni'', ''credenziale: si ricollega''),\n    (''gps_soste'', ''si riscarica dal GPS'')\n  ) AS v(tabella, motivo)');
  end if;
end $patch$;
