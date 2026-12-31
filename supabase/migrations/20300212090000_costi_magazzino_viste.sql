-- Magazzino: il costo d'acquisto si legge dalle viste `*_visibili`
-- ───────────────────────────────────────────────────────────────────
-- Stesso impianto di fasi e voci (20290327110000): stesse righe della tabella (security_invoker), il costo solo
-- a chi vede i costi o gestisce gli acquisti, e al commercialista. Per gli altri la colonna è vuota.
-- Una colonna NUOVA su queste tabelle va aggiunta anche alla vista: si rilancia il blocco in fondo.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- Una volta sola per lettura, non una per riga.
create or replace function private.aziende_costi_magazzino()
returns uuid[] language plpgsql stable security definer set search_path to '' as $f$
declare v_acquisti uuid[]; v_mie uuid[];
begin
  if coalesce(auth.role(), '') not in ('authenticated', 'anon') or public.utente_super_admin() then
    return array(select id from public.companies);
  end if;
  if auth.uid() is null or public.utente_e_cliente_esterno() then return '{}'; end if;
  v_acquisti := coalesce(public.aziende_area(array['can_manage_purchasing']), '{}');
  v_mie := public.get_my_company_id() || coalesce(public.aziende_area(array['can_view_costs']), '{}') || v_acquisti;
  return array(select distinct c from unnest(v_mie) c
                where c is not null and (c = any (v_acquisti) or private.vede_totali(c, 'costi')));
end $f$;

create or replace function private.magazzino_costo_articolo(p_id uuid)
returns numeric language sql stable security definer set search_path to '' as $f$
  select unit_cost from public.warehouse_stock where id = p_id $f$;
create or replace function private.magazzino_costo_movimento(p_id uuid)
returns numeric language sql stable security definer set search_path to '' as $f$
  select unit_cost from public.warehouse_movements where id = p_id $f$;
create or replace function private.magazzino_medio_movimento(p_id uuid)
returns numeric language sql stable security definer set search_path to '' as $f$
  select medio_prima from public.warehouse_movements where id = p_id $f$;
create or replace function private.magazzino_costo_matricola(p_id uuid)
returns numeric language sql stable security definer set search_path to '' as $f$
  select purchase_price from public.stock_units where id = p_id $f$;

revoke all on function private.aziende_costi_magazzino(), private.magazzino_costo_articolo(uuid),
  private.magazzino_costo_movimento(uuid), private.magazzino_medio_movimento(uuid), private.magazzino_costo_matricola(uuid) from public, anon;
grant execute on function private.aziende_costi_magazzino(), private.magazzino_costo_articolo(uuid),
  private.magazzino_costo_movimento(uuid), private.magazzino_medio_movimento(uuid), private.magazzino_costo_matricola(uuid) to authenticated, service_role;

do $viste$
declare t record; v_colonne text;
begin
  for t in select * from (values
    ('warehouse_stock',     '{"unit_cost":"magazzino_costo_articolo"}'::jsonb),
    ('warehouse_movements', '{"unit_cost":"magazzino_costo_movimento","medio_prima":"magazzino_medio_movimento"}'::jsonb),
    ('stock_units',         '{"purchase_price":"magazzino_costo_matricola"}'::jsonb)
  ) x(tabella, protette) loop
    select string_agg(case when t.protette ? a.attname::text
        then format('case when t.company_id = any ((select private.aziende_costi_magazzino())::uuid[]) then private.%I(t.id) end as %I', t.protette ->> a.attname::text, a.attname)
        else format('t.%I', a.attname) end, ', ' order by a.attnum)
      into v_colonne from pg_attribute a
     where a.attrelid = format('public.%I', t.tabella)::regclass and a.attnum > 0 and not a.attisdropped;
    execute format('create or replace view public.%I with (security_invoker = true) as select %s from public.%I t', t.tabella || '_visibili', v_colonne, t.tabella);
    execute format('revoke all on public.%I from public, anon, authenticated', t.tabella || '_visibili');
    execute format('grant select on public.%I to authenticated, service_role', t.tabella || '_visibili');
  end loop;
end $viste$;

-- Le funzioni che girano coi permessi di chi chiama e leggevano il costo dalla tabella.
-- Il costo del movimento lo fotografa il sistema, qualunque permesso abbia chi registra.
alter function public.warehouse_movement_snapshot_unit_cost() security definer;
alter function public.warehouse_movement_snapshot_unit_cost() set search_path to 'public', 'pg_temp';

do $corpi$
declare v_def text; v_nuova text; c record;
begin
  for c in select * from (values
    ('public.magazzino_riepilogo(uuid,uuid)', array[
      'from public.warehouse_stock ws', 'from public.warehouse_stock_visibili ws',
      '''senza_costo'', count(*) filter (where quantity > 0 and coalesce(unit_cost, 0) = 0)',
      '''senza_costo'', count(*) filter (where quantity > 0 and coalesce(unit_cost, 0) = 0 and company_id = any ((select private.aziende_costi_magazzino())::uuid[]))']),
    ('public.magazzino_riordina(uuid,uuid,jsonb,uuid)', array[
      'ws.name, ws.unit_cost, ws.vat_rate', 'ws.name, private.magazzino_costo_articolo(ws.id) as unit_cost, ws.vat_rate']),
    ('public.warehouse_salva_scheda_articolo(uuid,uuid,jsonb,jsonb,jsonb)', array[
      'precedente public.warehouse_stock%rowtype', 'precedente public.warehouse_stock_visibili%rowtype',
      'select * into precedente from public.warehouse_stock
      where company_id=p_company_id and id=p_id for update;',
      'perform 1 from public.warehouse_stock where company_id=p_company_id and id=p_id for update;
    select * into precedente from public.warehouse_stock_visibili where company_id=p_company_id and id=p_id;',
      'else precedente.unit_cost end', 'else private.magazzino_costo_articolo(id) end'])
  ) x(firma, cambi) loop
    if to_regprocedure(c.firma) is null then continue; end if;
    v_def := pg_get_functiondef(to_regprocedure(c.firma)); v_nuova := v_def;
    for i in 1 .. array_length(c.cambi, 1) by 2 loop
      if position(c.cambi[i + 1] in v_nuova) > 0 then continue; end if;
      if position(c.cambi[i] in v_nuova) = 0 then raise exception '% è cambiata: manca «%»', c.firma, left(c.cambi[i], 60); end if;
      v_nuova := replace(v_nuova, c.cambi[i], c.cambi[i + 1]);
    end loop;
    if v_nuova <> v_def then execute v_nuova; end if;
  end loop;
end $corpi$;

-- Lo storico materiali non lo chiama più nessuno: si chiude.
do $storico$
declare v_firma constant text := '(uuid,uuid)'; v_n text; f regprocedure; v_api regprocedure := to_regprocedure('public.get_order_materials_history(uuid,uuid)');
begin
  if v_api is null then return; end if;
  select substring(prosrc from 'commercial_(?:rls|raw|guard)_rpc_([0-9]+)') into v_n from pg_proc where oid = v_api;
  foreach f in array array[v_api, to_regprocedure('public.commercial_guard_rpc_' || v_n || v_firma),
    to_regprocedure('private.commercial_raw_rpc_' || v_n || v_firma), to_regprocedure('private.commercial_rls_rpc_' || v_n || v_firma)] loop
    if f is not null then execute format('revoke all on function %s from public, anon, authenticated', f); end if;
  end loop;
end $storico$;
