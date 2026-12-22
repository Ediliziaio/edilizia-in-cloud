-- Condominio: tappe 5 e 6 (docs/piano-nuovi-tipi-di-commessa.md).
-- IN ATTESA: non applicata. Va dopo 20291231200000. Si applica con apply_migration e si riallinea la versione.
--
-- Il palazzo è una commessa generale di tipo «condominio». Dentro ci stanno commesse normali: quelle del
-- condominio sono le parti comuni, quelle con un altro cliente sono i lavori privati.
--
-- 1. Il tipo nuovo, spento per tutti.
-- 2. Amministratore, proprietari, tabelle millesimali, versamenti. Il browser NON legge le tabelle: sono dati
--    di persone e di pagamenti, li dà condominio_leggi() e solo a chi vede gli importi.
-- 3. Le quote non si salvano: si calcolano da millesimi e lavori, così non restano mai indietro.
-- 4. Un versamento non è un incasso: l'incasso resta la fattura pagata dal condominio.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- 1. ----------------------------------------------------------------------------------------------
alter table public.commesse_generali drop constraint if exists commesse_generali_modello;
alter table public.commesse_generali add constraint commesse_generali_modello
  check (modello in ('appalto', 'sviluppo', 'compravendita', 'manutenzione', 'condominio'));
alter table public.company_commesse_generali_settings drop constraint if exists company_commesse_generali_modelli;
alter table public.company_commesse_generali_settings add constraint company_commesse_generali_modelli
  check (modelli_attivi <@ array['appalto', 'sviluppo', 'compravendita', 'manutenzione', 'condominio']);

do $$
declare
  f record;
  v_prima text;
  v_dopo text;
begin
  for f in
    select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in ('commesse_generali_impostazioni_salva', 'generale_nome_modello')
       and p.prosrc not like '%condominio%'
  loop
    v_prima := pg_get_functiondef(f.oid);
    v_dopo := case f.proname
      when 'generale_nome_modello' then replace(v_prima, 'else p_modello end', 'when ''condominio'' then ''Condominio'' else p_modello end')
      else replace(v_prima, '''compravendita'', ''manutenzione'']', '''compravendita'', ''manutenzione'', ''condominio'']') end;
    if v_dopo = v_prima then
      raise exception '% è cambiata: aggiungere «condominio» a mano.', f.proname;
    end if;
    execute v_dopo;
  end loop;
end $$;

-- Silvio: in un condominio e nelle manutenzioni dentro ci sono lavori, non unità in vendita; ricavi e piano non si aspettano.
do $$
declare
  f record;
  v_prima text;
  v_dopo text;
begin
  for f in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'silvio_tool_commessa_generale' and p.prosrc not like '%condominio%'
  loop
    v_prima := pg_get_functiondef(f.oid);
    v_dopo := replace(v_prima, 'then ''ordini di lavoro'' else ''unità'' end;', 'then ''ordini di lavoro'' when e ->> ''modello'' in (''condominio'', ''manutenzione'') then ''lavori'' else ''unità'' end;');
    v_dopo := replace(v_dopo, 'and r -> ''generale'' ->> ''valore'' is null then', 'and r -> ''generale'' ->> ''valore'' is null and e ->> ''modello'' not in (''condominio'', ''manutenzione'') then');
    v_dopo := replace(v_dopo, 'and nullif(e -> ''piano'', ''null''::jsonb) is null then', 'and nullif(e -> ''piano'', ''null''::jsonb) is null and e ->> ''modello'' not in (''condominio'', ''manutenzione'') then');
    if v_dopo = v_prima then
      raise exception 'silvio_tool_commessa_generale è cambiata: aggiungere «condominio» a mano.';
    end if;
    execute v_dopo;
  end loop;
end $$;

-- 2. ----------------------------------------------------------------------------------------------
create table if not exists public.condominio_amministratori (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  nome text not null check (btrim(nome) <> ''),
  telefono text,
  email text,
  updated_at timestamptz not null default now()
);
create index if not exists condominio_amministratori_company_idx on public.condominio_amministratori (company_id);

create table if not exists public.condomini (
  order_id uuid primary key references public.orders(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  amministratore_id uuid references public.condominio_amministratori(id) on delete set null,
  quote_attive boolean not null default false,
  versione integer not null default 0,
  updated_at timestamptz not null default now()
);
create index if not exists condomini_company_idx on public.condomini (company_id);
create index if not exists condomini_amministratore_idx on public.condomini (amministratore_id);

create table if not exists public.condominio_proprieta (
  id uuid primary key,
  order_id uuid not null references public.condomini(order_id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  posizione integer not null,
  nome text not null check (btrim(nome) <> ''),
  unita text
);
create index if not exists condominio_proprieta_order_idx on public.condominio_proprieta (order_id, posizione);
create index if not exists condominio_proprieta_company_idx on public.condominio_proprieta (company_id);

create table if not exists public.condominio_tabelle (
  id uuid primary key,
  order_id uuid not null references public.condomini(order_id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  posizione integer not null,
  nome text not null check (btrim(nome) <> '')
);
create index if not exists condominio_tabelle_order_idx on public.condominio_tabelle (order_id, posizione);
create index if not exists condominio_tabelle_company_idx on public.condominio_tabelle (company_id);

create table if not exists public.condominio_millesimi (
  tabella_id uuid not null references public.condominio_tabelle(id) on delete cascade,
  proprieta_id uuid not null references public.condominio_proprieta(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  millesimi numeric(9, 4) not null check (millesimi >= 0 and millesimi <= 1000),
  primary key (tabella_id, proprieta_id)
);
create index if not exists condominio_millesimi_proprieta_idx on public.condominio_millesimi (proprieta_id);
create index if not exists condominio_millesimi_company_idx on public.condominio_millesimi (company_id);

-- Con quale tabella si divide un lavoro comune. Senza riga: la prima tabella.
create table if not exists public.condominio_lavori (
  commessa_id uuid primary key references public.orders(id) on delete cascade,
  order_id uuid not null references public.condomini(order_id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  tabella_id uuid not null references public.condominio_tabelle(id) on delete cascade
);
create index if not exists condominio_lavori_order_idx on public.condominio_lavori (order_id);
create index if not exists condominio_lavori_tabella_idx on public.condominio_lavori (tabella_id);
create index if not exists condominio_lavori_company_idx on public.condominio_lavori (company_id);

create table if not exists public.condominio_versamenti (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.condomini(order_id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  proprieta_id uuid not null references public.condominio_proprieta(id) on delete cascade,
  importo numeric(12, 2) not null check (importo > 0),
  data date not null,
  nota text,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists condominio_versamenti_order_idx on public.condominio_versamenti (order_id);
create index if not exists condominio_versamenti_proprieta_idx on public.condominio_versamenti (proprieta_id);
create index if not exists condominio_versamenti_company_idx on public.condominio_versamenti (company_id);
comment on table public.condominio_versamenti is
  'Quello che i proprietari hanno versato al condominio, se l''amministratore lo dice. Non è un incasso dell''azienda.';

do $$
declare
  v_tabella text;
begin
  foreach v_tabella in array array['condominio_amministratori', 'condomini', 'condominio_proprieta', 'condominio_tabelle',
                                   'condominio_millesimi', 'condominio_lavori', 'condominio_versamenti'] loop
    execute format('alter table public.%I enable row level security', v_tabella);
    execute format('revoke all on public.%I from public, anon, authenticated', v_tabella);
    execute format('grant all on public.%I to service_role', v_tabella);
  end loop;
end $$;

-- 3. ----------------------------------------------------------------------------------------------
-- Il controllo di tutte le scritture. Restituisce l'azienda; crea la riga del condominio se manca.
create or replace function private.condominio_scrivibile(p_generale uuid, p_con_importi boolean) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_azienda uuid;
begin
  select o.company_id into v_azienda
    from public.orders o join public.commesse_generali g on g.order_id = o.id and g.modello = 'condominio'
   where o.id = p_generale and o.deleted_at is null and private.office_visible_order(o.id);
  if auth.uid() is null or v_azienda is null or public.utente_bloccato()
     or not public.has_permission_for_company(auth.uid(), 'can_edit_orders', v_azienda)
     or private.commercial_rpc_restricted(v_azienda, array[p_generale]) then
    raise exception 'Non hai il permesso di modificare questo condominio.' using errcode = '42501';
  end if;
  if p_con_importi and not coalesce((private.office_order_rights(p_generale) ->> 'amounts')::boolean, false) then
    raise exception 'Proprietari e quote li vede solo chi vede gli importi.' using errcode = '42501';
  end if;
  insert into public.condomini (order_id, company_id) values (p_generale, v_azienda) on conflict (order_id) do nothing;
  return v_azienda;
end $$;
revoke all on function private.condominio_scrivibile(uuid, boolean) from public, anon, authenticated;

create or replace function public.condominio_leggi(p_generale uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_azienda uuid;
  v_importi boolean;
begin
  select o.company_id into v_azienda
    from public.orders o join public.commesse_generali g on g.order_id = o.id and g.modello = 'condominio'
   where o.id = p_generale and o.deleted_at is null and private.office_visible_order(o.id);
  -- Il cliente del portale vede i suoi lavori, non chi abita nel palazzo.
  if auth.uid() is null or v_azienda is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
     or not public.has_permission_for_company(auth.uid(), 'can_view_orders', v_azienda) then
    raise exception 'Condominio non disponibile.' using errcode = '42501';
  end if;
  v_importi := coalesce((private.office_order_rights(p_generale) ->> 'amounts')::boolean, false);
  return jsonb_build_object(
    'importi_visibili', v_importi,
    'versione', coalesce((select c.versione from public.condomini c where c.order_id = p_generale), 0),
    'quote_attive', v_importi and coalesce((select c.quote_attive from public.condomini c where c.order_id = p_generale), false),
    'amministratore', (select jsonb_build_object('id', a.id, 'nome', a.nome, 'telefono', a.telefono, 'email', a.email)
                         from public.condomini c join public.condominio_amministratori a on a.id = c.amministratore_id
                        where c.order_id = p_generale),
    'proprieta', case when v_importi then coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'unita', p.unita) order by p.posizione, p.id)
                         from public.condominio_proprieta p where p.order_id = p_generale), '[]'::jsonb) else '[]'::jsonb end,
    'tabelle', case when v_importi then coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'nome', t.nome, 'valori',
                           coalesce((select jsonb_object_agg(m.proprieta_id, m.millesimi) from public.condominio_millesimi m where m.tabella_id = t.id), '{}'::jsonb))
                           order by t.posizione, t.id)
                         from public.condominio_tabelle t where t.order_id = p_generale), '[]'::jsonb) else '[]'::jsonb end,
    -- Pattuito al netto dell'IVA, varianti approvate comprese; l'IVA la aggiunge l'app coi conti di ogni commessa.
    'lavori', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'cliente', f.customer_id,
                           'cliente_nome', coalesce(nullif(btrim(c.business_name), ''), nullif(btrim(concat_ws(' ', c.first_name, c.last_name)), ''), f.client_name))
                           || case when v_importi then jsonb_build_object('pattuito', v.total_amount, 'contratto', f.total_amount, 'aliquota', f.vat_rate, 'quote_iva', f.vat_breakdown,
                                'tabella', (select l.tabella_id from public.condominio_lavori l where l.commessa_id = f.id and l.order_id = p_generale)) else '{}'::jsonb end)
                         from public.orders f
                         left join public.commesse_valore_pattuito v on v.id = f.id
                         left join public.profiles c on c.id = f.customer_id and c.company_id = v_azienda
                        where f.commessa_generale_id = p_generale and f.company_id = v_azienda and f.deleted_at is null
                          and private.office_visible_order(f.id)), '[]'::jsonb),
    'versamenti', case when v_importi then coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'proprieta', x.proprieta_id, 'importo', x.importo,
                           'data', x.data, 'nota', x.nota) order by x.data desc, x.created_at desc)
                         from public.condominio_versamenti x where x.order_id = p_generale), '[]'::jsonb) else '[]'::jsonb end
  );
end $$;
revoke all on function public.condominio_leggi(uuid) from public, anon;
grant execute on function public.condominio_leggi(uuid) to authenticated;

create or replace function public.condominio_amministratori_elenco(p_azienda uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or public.utente_bloccato()
     or not public.has_permission_for_company(auth.uid(), 'can_edit_orders', p_azienda)
     or private.commercial_rpc_restricted(p_azienda, array[]::uuid[]) then
    return '[]'::jsonb;
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'nome', a.nome, 'telefono', a.telefono, 'email', a.email,
                     'palazzi', (select count(*) from public.condomini c join public.orders o on o.id = c.order_id and o.deleted_at is null where c.amministratore_id = a.id)) order by a.nome)
                     from public.condominio_amministratori a where a.company_id = p_azienda), '[]'::jsonb);
end $$;
revoke all on function public.condominio_amministratori_elenco(uuid) from public, anon;
grant execute on function public.condominio_amministratori_elenco(uuid) to authenticated;

-- p_amministratore pieno: quello che c'è già, coi recapiti aggiornati per tutti i suoi palazzi; il nome non cambia.
-- Uno scritto a mano che c'è già non si raddoppia. Nome vuoto: nessuno. Chi resta senza palazzi si toglie.
create or replace function public.condominio_amministratore_salva(
  p_generale uuid, p_amministratore uuid, p_nome text, p_telefono text default null, p_email text default null
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_azienda uuid := private.condominio_scrivibile(p_generale, false);
  v_id uuid;
  v_nome text := nullif(btrim(p_nome), '');
  v_prima uuid;
begin
  select c.amministratore_id into v_prima from public.condomini c where c.order_id = p_generale for update;
  if v_nome is not null and p_amministratore is not null then
    update public.condominio_amministratori
       set telefono = left(nullif(btrim(p_telefono), ''), 60), email = left(nullif(btrim(p_email), ''), 200), updated_at = now()
     where id = p_amministratore and company_id = v_azienda returning id into v_id;
    if v_id is null then
      raise exception 'Amministratore non trovato.' using errcode = 'P0002';
    end if;
  elsif v_nome is not null then
    update public.condominio_amministratori
       set telefono = coalesce(left(nullif(btrim(p_telefono), ''), 60), telefono), email = coalesce(left(nullif(btrim(p_email), ''), 200), email), updated_at = now()
     where id = (select a.id from public.condominio_amministratori a where a.company_id = v_azienda and lower(btrim(a.nome)) = lower(left(v_nome, 200)) order by a.id limit 1)
     returning id into v_id;
  end if;
  if v_nome is not null and v_id is null then
    insert into public.condominio_amministratori (company_id, nome, telefono, email)
    values (v_azienda, left(v_nome, 200), left(nullif(btrim(p_telefono), ''), 60), left(nullif(btrim(p_email), ''), 200)) returning id into v_id;
  end if;
  update public.condomini set amministratore_id = v_id, updated_at = now() where order_id = p_generale;
  delete from public.condominio_amministratori a
   where a.id = v_prima and a.id is distinct from v_id and not exists (select 1 from public.condomini c where c.amministratore_id = a.id);
end $$;
revoke all on function public.condominio_amministratore_salva(uuid, uuid, text, text, text) from public, anon;
grant execute on function public.condominio_amministratore_salva(uuid, uuid, text, text, text) to authenticated;

-- L'elenco intero in un colpo solo. p_tabelle = [{id, nome}]; p_proprieta = [{id, nome, unita, valori: {tabella: millesimi}}].
create or replace function public.condominio_proprietari_salva(p_generale uuid, p_versione integer, p_tabelle jsonb, p_proprieta jsonb)
returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_azienda uuid := private.condominio_scrivibile(p_generale, true);
  v_versione integer;
  v_nomi text;
begin
  if jsonb_typeof(p_tabelle) is distinct from 'array' or jsonb_typeof(p_proprieta) is distinct from 'array'
     or jsonb_array_length(p_tabelle) not between 1 and 20 or jsonb_array_length(p_proprieta) > 1000 then
    raise exception 'Servono da 1 a 20 tabelle e al massimo 1.000 proprietari.' using errcode = '22023';
  end if;
  select c.versione into v_versione from public.condomini c where c.order_id = p_generale for update;
  if v_versione is distinct from p_versione then
    raise exception 'Qualcun altro ha appena cambiato i proprietari. Chiudi e riapri questa finestra: vedrai i dati aggiornati.' using errcode = '22023';
  end if;
  -- Gli id li sceglie l'app: non devono toccare le righe di un altro palazzo.
  if exists (select 1 from jsonb_array_elements(p_tabelle) x join public.condominio_tabelle t on t.id = (x ->> 'id')::uuid where t.order_id <> p_generale)
     or exists (select 1 from jsonb_array_elements(p_proprieta) x join public.condominio_proprieta p on p.id = (x ->> 'id')::uuid where p.order_id <> p_generale) then
    raise exception 'Questi dati sono di un altro condominio.' using errcode = '42501';
  end if;
  -- Chi ha già versato non sparisce per sbaglio con un incolla.
  select string_agg(distinct p.nome, ', ') into v_nomi
    from public.condominio_proprieta p join public.condominio_versamenti x on x.proprieta_id = p.id
   where p.order_id = p_generale and not exists (select 1 from jsonb_array_elements(p_proprieta) e where (e ->> 'id')::uuid = p.id);
  if v_nomi is not null then
    raise exception 'Hanno già dei versamenti e non si possono togliere: %.', v_nomi using errcode = '22023';
  end if;

  delete from public.condominio_proprieta p
   where p.order_id = p_generale and not exists (select 1 from jsonb_array_elements(p_proprieta) e where (e ->> 'id')::uuid = p.id);
  delete from public.condominio_tabelle t
   where t.order_id = p_generale and not exists (select 1 from jsonb_array_elements(p_tabelle) e where (e ->> 'id')::uuid = t.id);
  insert into public.condominio_tabelle (id, order_id, company_id, posizione, nome)
  select (x.e ->> 'id')::uuid, p_generale, v_azienda, x.n, left(btrim(x.e ->> 'nome'), 80) from jsonb_array_elements(p_tabelle) with ordinality x(e, n)
  on conflict (id) do update set posizione = excluded.posizione, nome = excluded.nome;
  insert into public.condominio_proprieta (id, order_id, company_id, posizione, nome, unita)
  select (x.e ->> 'id')::uuid, p_generale, v_azienda, x.n, left(btrim(x.e ->> 'nome'), 200), left(nullif(btrim(x.e ->> 'unita'), ''), 80)
    from jsonb_array_elements(p_proprieta) with ordinality x(e, n)
  on conflict (id) do update set posizione = excluded.posizione, nome = excluded.nome, unita = excluded.unita;
  delete from public.condominio_millesimi m using public.condominio_tabelle t where t.id = m.tabella_id and t.order_id = p_generale;
  insert into public.condominio_millesimi (tabella_id, proprieta_id, company_id, millesimi)
  select t.id, (e ->> 'id')::uuid, v_azienda, v.value::numeric
    from jsonb_array_elements(p_proprieta) e
    cross join lateral jsonb_each_text(coalesce(e -> 'valori', '{}'::jsonb)) v
    join public.condominio_tabelle t on t.id = v.key::uuid and t.order_id = p_generale
   where v.value is not null;
  update public.condomini set versione = versione + 1, updated_at = now() where order_id = p_generale returning versione into v_versione;
  return v_versione;
end $$;
revoke all on function public.condominio_proprietari_salva(uuid, integer, jsonb, jsonb) from public, anon;
grant execute on function public.condominio_proprietari_salva(uuid, integer, jsonb, jsonb) to authenticated;

create or replace function public.condominio_lavoro_tabella(p_generale uuid, p_commessa uuid, p_tabella uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_azienda uuid := private.condominio_scrivibile(p_generale, true);
begin
  if not exists (select 1 from public.orders o where o.id = p_commessa and o.commessa_generale_id = p_generale and o.deleted_at is null)
     or not exists (select 1 from public.condominio_tabelle t where t.id = p_tabella and t.order_id = p_generale) then
    raise exception 'Lavoro o tabella non trovati in questo condominio.' using errcode = 'P0002';
  end if;
  insert into public.condominio_lavori (commessa_id, order_id, company_id, tabella_id) values (p_commessa, p_generale, v_azienda, p_tabella)
  on conflict (commessa_id) do update set order_id = excluded.order_id, tabella_id = excluded.tabella_id;
end $$;
revoke all on function public.condominio_lavoro_tabella(uuid, uuid, uuid) from public, anon;
grant execute on function public.condominio_lavoro_tabella(uuid, uuid, uuid) to authenticated;

-- 4. ----------------------------------------------------------------------------------------------
create or replace function public.condominio_quote_attiva(p_generale uuid, p_attive boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform private.condominio_scrivibile(p_generale, true);
  update public.condomini set quote_attive = coalesce(p_attive, false), updated_at = now() where order_id = p_generale;
end $$;
revoke all on function public.condominio_quote_attiva(uuid, boolean) from public, anon;
grant execute on function public.condominio_quote_attiva(uuid, boolean) to authenticated;

create or replace function public.condominio_versamento_salva(p_generale uuid, p_proprieta uuid, p_importo numeric, p_data date, p_nota text default null)
returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_azienda uuid := private.condominio_scrivibile(p_generale, true);
  v_id uuid;
begin
  if p_importo is null or p_importo <= 0 or p_data is null then
    raise exception 'Scrivi un importo e una data.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.condominio_proprieta p where p.id = p_proprieta and p.order_id = p_generale) then
    raise exception 'Proprietario non trovato in questo condominio.' using errcode = 'P0002';
  end if;
  insert into public.condominio_versamenti (order_id, company_id, proprieta_id, importo, data, nota, created_by)
  values (p_generale, v_azienda, p_proprieta, round(p_importo, 2), p_data, left(nullif(btrim(p_nota), ''), 300), auth.uid()) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.condominio_versamento_salva(uuid, uuid, numeric, date, text) from public, anon;
grant execute on function public.condominio_versamento_salva(uuid, uuid, numeric, date, text) to authenticated;

create or replace function public.condominio_versamento_elimina(p_generale uuid, p_versamento uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform private.condominio_scrivibile(p_generale, true);
  delete from public.condominio_versamenti where id = p_versamento and order_id = p_generale;
  if not found then
    raise exception 'Versamento non trovato.' using errcode = 'P0002';
  end if;
end $$;
revoke all on function public.condominio_versamento_elimina(uuid, uuid) from public, anon;
grant execute on function public.condominio_versamento_elimina(uuid, uuid) to authenticated;
