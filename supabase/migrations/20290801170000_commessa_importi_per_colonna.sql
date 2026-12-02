set local lock_timeout = '3s';
set local statement_timeout = '180s';

do $genera$
declare tipi text; espressioni text;
begin
  select string_agg(format('%I %s', f.column_name, format_type(a.atttypid, a.atttypmod)), ', ' order by a.attnum),
         string_agg(format('case when coalesce((d.r ->> %L)::boolean, false) then o.%I end', f.right_name, f.column_name), ', ' order by a.attnum)
    into tipi, espressioni
    from private.office_projection_fields f
    join pg_attribute a on a.attrelid = 'public.orders'::regclass and a.attname = f.column_name
                       and a.attnum > 0 and not a.attisdropped
   where f.table_name = 'orders';
  if tipi is null then
    raise exception 'private.office_projection_fields non elenca le colonne protette di orders';
  end if;
  execute format(
    'create or replace function private.ordine_valori_protetti(p_id uuid) returns table(%s) '
    'language sql stable security definer set search_path = '''' as $corpo$ '
    'select %s from public.orders o '
    'cross join lateral (select private.office_diritti_commessa_visibile(o.company_id) as r) d '
    'where o.id = p_id $corpo$', tipi, espressioni);
end $genera$;

revoke all on function private.ordine_valori_protetti(uuid) from public, anon;
grant execute on function private.ordine_valori_protetti(uuid) to authenticated, service_role;
comment on function private.ordine_valori_protetti(uuid) is
  'Valori delle colonne protette di orders, mascherati dai diritti di chi chiama. La usa orders_visibili, che e'' security_invoker e dopo la revoca non puo'' leggerle dalla tabella. Generata da private.office_projection_fields: migrazione 20290801150000.';

create or replace function private.ordine_riga_reale(p_id uuid)
returns public.orders language sql stable security definer set search_path = '' as $f$
  select o.* from public.orders o
   where o.id = p_id
     and (coalesce(auth.role(), '') = 'service_role' or private.office_visible_order(o.id))
$f$;
revoke all on function private.ordine_riga_reale(uuid) from public, anon;
grant execute on function private.ordine_riga_reale(uuid) to authenticated, service_role;
comment on function private.ordine_riga_reale(uuid) is
  'La riga di orders coi valori VERI, per il codice server che ne ha bisogno dopo la revoca per colonna. Solo le righe che chi chiama puo'' gia'' vedere. Non esposta da PostgREST (schema private): non va mai restituita a chi non ha «Venduto e importi». Migrazione 20290801150000.';

do $vista$
declare protette text[]; esistenti text; mancanti text;
begin
  select array_agg(column_name) into protette
    from private.office_projection_fields where table_name = 'orders';

  select string_agg(case when a.attname = any(protette)
                           then format('cast(p.%I as %s) as %I', a.attname, format_type(t.atttypid, t.atttypmod), a.attname)
                         else format('o.%I', a.attname) end, ', ' order by a.attnum)
    into esistenti
    from pg_attribute a
    left join pg_attribute t on t.attrelid = 'public.orders'::regclass and t.attname = a.attname
                            and t.attnum > 0 and not t.attisdropped
   where a.attrelid = 'public.orders_visibili'::regclass and a.attnum > 0 and not a.attisdropped;

  select string_agg(case when a.attname = any(protette)
                           then format('cast(p.%I as %s) as %I', a.attname, format_type(a.atttypid, a.atttypmod), a.attname)
                         else format('o.%I', a.attname) end, ', ' order by a.attnum)
    into mancanti
    from pg_attribute a
   where a.attrelid = 'public.orders'::regclass and a.attnum > 0 and not a.attisdropped
     and not exists (select 1 from pg_attribute v
                      where v.attrelid = 'public.orders_visibili'::regclass
                        and v.attnum > 0 and not v.attisdropped and v.attname = a.attname);

  execute format(
    'create or replace view public.orders_visibili with (security_invoker = true, security_barrier = true) as '
    'select %s from public.orders o '
    'left join lateral private.ordine_valori_protetti(o.id) p on true '
    'where coalesce(auth.role(), '''') = ''service_role'' or private.office_visible_order(o.id)',
    esistenti || coalesce(', ' || mancanti, ''));
end $vista$;

revoke all on public.orders_visibili from public, anon;
comment on view public.orders_visibili is
  'Lettura del browser: stesse righe della tabella, importi e stato dei pagamenti solo a chi ha il permesso (private.ordine_valori_protetti). Le colonne aggiunte dopo stanno in coda, non nell''ordine della tabella. Migrazione 20290801150000.';

do $letture_viste$
declare v record; def text; nuova text;
begin
  for v in select c.relname
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public'
              and c.relname in ('commesse_valore_pattuito', 'v_cg_lavori_in_corso',
                                'v_cg_portafoglio_commesse', 'v_ordine_esposizione',
                                'v_rate_commesse_dettaglio', 'v_rate_commesse_unificate')
  loop
    def := pg_get_viewdef(format('public.%I', v.relname)::regclass, true);
    nuova := regexp_replace(def, '((?:from|join)\s+)orders(\s+o\M)', '\1orders_visibili\2', 'gi');
    if nuova = def then
      if def ~ 'orders_visibili\s+o\M' then continue; end if;
      raise exception 'vista %: non trovo la lettura di orders, controllare a mano', v.relname;
    end if;
    execute format('create or replace view public.%I with (security_invoker = true) as %s', v.relname, nuova);
  end loop;
end $letture_viste$;

do $funzioni$
declare def text; nuova text;
begin
  def := coalesce(pg_get_functiondef(to_regprocedure('public.check71_verifica_erogazione()')), '');
  nuova := replace(def,
    'select * into o from public.orders where id=oid for update;',
    'o := private.ordine_riga_reale(oid); perform 1 from public.orders where id=oid for update;');
  if nuova <> def then execute nuova;
  elsif def ~ 'select \* into o from public\.orders' then
    raise exception 'check71_verifica_erogazione: testo cambiato, controllare a mano';
  end if;

  select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'create_contract_intervention' limit 1;
  def := coalesce(def, '');
  nuova := replace(def,
    'select * into v_parent from public.orders where id=p_contract_id and company_id=p_company_id and workflow_kind=''contratto'' for update;',
    'v_parent := private.ordine_riga_reale(p_contract_id); if v_parent.company_id is distinct from p_company_id or v_parent.workflow_kind is distinct from ''contratto'' then v_parent := null; end if; perform 1 from public.orders where id=p_contract_id and company_id=p_company_id and workflow_kind=''contratto'' for update;');
  nuova := replace(nuova,
    'select * into v_existing from public.orders where id=p_id;',
    'v_existing := private.ordine_riga_reale(p_id); perform 1 from public.orders where id=p_id;');
  if nuova <> def then execute nuova;
  elsif def ~ 'select \* into v_(parent|existing) from public\.orders' then
    raise exception 'create_contract_intervention: testo cambiato, controllare a mano';
  end if;

  select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'riclassifica_righe_storiche' limit 1;
  def := coalesce(def, '');
  nuova := replace(def,
    'select * into o from public.orders where id=p_order_id and company_id=p_company_id and deleted_at is null for update;',
    'o := private.ordine_riga_reale(p_order_id); if o.company_id is distinct from p_company_id or o.deleted_at is not null then o := null; end if; perform 1 from public.orders where id=p_order_id and company_id=p_company_id and deleted_at is null for update;');
  if nuova <> def then execute nuova;
  elsif def ~ 'select \* into o from public\.orders' then
    raise exception 'riclassifica_righe_storiche: testo cambiato, controllare a mano';
  end if;

  select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'commessa_iva' limit 1;
  def := coalesce(def, '');
  nuova := replace(def,
    'from public.orders where id = p_order_id and deleted_at is null',
    'from private.ordine_riga_reale(p_order_id) orders where id = p_order_id and deleted_at is null');
  if nuova <> def then execute nuova;
  elsif def ~ 'from public\.orders where id = p_order_id' then
    raise exception 'commessa_iva: testo cambiato, controllare a mano';
  end if;

  select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'scadenzario_fonti' limit 1;
  def := coalesce(def, '');
  nuova := replace(def,
    'join public.orders o on o.id=r.order_id',
    'join public.orders_visibili o on o.id=r.order_id');
  if nuova <> def then execute nuova;
  elsif def ~ 'join public\.orders o on o\.id=r\.order_id' then
    raise exception 'scadenzario_fonti: testo cambiato, controllare a mano';
  end if;

  select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'scheda_cliente' limit 1;
  def := coalesce(def, '');
  nuova := replace(def, 'from public.orders o', 'from public.orders_visibili o');
  if nuova <> def then execute nuova;
  elsif def ~ 'from public\.orders o\M' then
    raise exception 'scheda_cliente: testo cambiato, controllare a mano';
  end if;
end $funzioni$;

drop policy if exists office_financial_select on public.orders;
drop policy if exists office_log_financial_read on public.user_action_log;

do $log$
declare libere text;
begin
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into libere
    from pg_attribute a
   where a.attrelid = 'public.user_action_log'::regclass and a.attnum > 0
     and not a.attisdropped and a.attname <> 'valori';
  execute 'revoke select on public.user_action_log from authenticated, anon';
  execute 'revoke select (valori) on public.user_action_log from authenticated, anon';
  execute format('grant select (%s) on public.user_action_log to authenticated', libere);
end $log$;

do $colonne$
declare protette text; libere text;
begin
  select string_agg(quote_ident(column_name), ', ') into protette
    from private.office_projection_fields where table_name = 'orders';
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into libere
    from pg_attribute a
   where a.attrelid = 'public.orders'::regclass and a.attnum > 0 and not a.attisdropped
     and a.attname not in (select column_name from private.office_projection_fields where table_name = 'orders');
  if protette is null or libere is null then
    raise exception 'orders: elenco colonne protette o libere vuoto, non applico la revoca';
  end if;
  execute 'revoke select on public.orders from authenticated, anon';
  execute 'revoke select (' || protette || ') on public.orders from authenticated, anon';
  execute 'grant select (' || libere || ') on public.orders to authenticated';
end $colonne$;

create or replace view private.commessa_importi_lettori_scoperti as
select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as funzione
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where not p.prosecdef and p.prokind = 'f' and n.nspname in ('public', 'private')
   and has_function_privilege('authenticated', p.oid, 'EXECUTE')
   and p.prosrc ~* '\morders\M'
   and p.prosrc !~ 'ordine_riga_reale|ordine_valori_protetti|orders_visibili'
   and exists (select 1 from private.office_projection_fields f
                where f.table_name = 'orders'
                  and p.prosrc ~* ('\m' || f.column_name || '\M'));
revoke all on private.commessa_importi_lettori_scoperti from public, anon, authenticated;
comment on view private.commessa_importi_lettori_scoperti is
  'Funzioni non definer, eseguibili da authenticated, che leggono ancora le colonne protette di orders dalla tabella grezza. Deve restare vuota: una riga qui e'' una funzione che fallisce per chi la chiama. Migrazione 20290801150000.';

create or replace function private.commessa_importi_guardia() returns trigger
language plpgsql security definer set search_path = '' as $g$
declare scoperte text;
begin
  select string_agg(funzione, ', ') into scoperte
    from private.commessa_importi_lettori_scoperti;
  if scoperte is not null then
    raise exception 'Prima di configurare l''accesso commerciale vanno sistemate le funzioni che leggono gli importi della commessa dalla tabella grezza: %', scoperte
      using errcode = '42501',
            hint = 'Far leggere gli importi da private.ordine_riga_reale nelle RPC originali e rigenerare i cloni private.commercial_rls_rpc_* (migrazioni 20290801124900 e 20290801150000).';
  end if;
  return new;
end $g$;
revoke all on function private.commessa_importi_guardia() from public, anon;

drop trigger if exists zz_commessa_importi_guardia on public.commercial_resource_policies;
create trigger zz_commessa_importi_guardia
  before insert or update on public.commercial_resource_policies
  for each row execute function private.commessa_importi_guardia();

drop trigger if exists zz_commessa_importi_guardia on public.marketing_calendars;
create trigger zz_commessa_importi_guardia
  before insert or update of booking_settings on public.marketing_calendars
  for each row when (new.booking_settings is not null and new.booking_settings <> 'null'::jsonb)
  execute function private.commessa_importi_guardia();