-- Unire articoli di magazzino doppi (07/12/2026, docs/piano-magazzino-bolla-fattura.md).
--
-- Le correzioni del 07/12 (20290820200000) impediscono i doppioni nuovi, ma quelli vecchi restavano:
-- in un'azienda demo lo stesso cavo in bobine esisteva quattro volte, tre a giacenza zero ma con
-- centinaia di movimenti ciascuno. Cancellarli voleva dire perdere la storia (warehouse_movements
-- va in ON DELETE … sugli articoli), tenerli voleva dire sbagliare scelta a ogni bolla.
--
-- magazzino_unisci_articoli(tieni, togli[]) sposta sull'articolo che resta OGNI riferimento agli
-- altri — le colonne si cercano nel catalogo (pg_constraint), così una tabella nuova che punta a
-- warehouse_stock è coperta senza toccare questa funzione —, somma le giacenze e toglie i doppioni.
-- Spostare un movimento non ricalcola niente (nessun trigger di giacenza sull'UPDATE), quindi la
-- giacenza dell'articolo che resta è la sua più quella dei doppioni.
--
-- Si ferma, senza toccare niente, se:
--   - gli articoli non sono della stessa azienda, dello stesso magazzino e della stessa unità;
--   - uno è a numeri di serie (le matricole non si sommano);
--   - un doppione ha righe in una tabella dove l'articolo è unico (identità, collegamenti dei
--     trasferimenti): lì due righe diventerebbero una, e quale tenere non lo decide una funzione;
--   - un movimento è legato a una fattura ricevuta (lo vieta fattura_ricezione_fisica_immutabile).
-- Chi la chiama deve poter modificare il magazzino di quell'azienda.

create or replace function public.magazzino_unisci_articoli(p_tieni uuid, p_togli uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
set lock_timeout = '3s'
set statement_timeout = '60s'
as $f$
declare
  t record; a record; fk record;
  togli uuid[];
  n bigint;
  spostati jsonb := '{}'::jsonb;
  somma numeric := 0;
begin
  togli := array(select distinct x from unnest(coalesce(p_togli, '{}'::uuid[])) x where x is not null and x <> p_tieni);
  if cardinality(togli) = 0 then
    raise exception 'Scegli almeno un articolo da unire' using errcode = 'P0001';
  end if;

  select s.* into t from warehouse_stock s where s.id = p_tieni for update;
  if t.id is null then raise exception 'Articolo da tenere non trovato' using errcode = 'P0002'; end if;

  if not coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_warehouse', t.company_id)
                  or public.e_super_admin_dentro(t.company_id), false) then
    raise exception 'Non hai i permessi per modificare il magazzino' using errcode = '42501';
  end if;
  if coalesce(t.tracking_mode, '') = 'serialized' then
    raise exception 'Gli articoli a numeri di serie non si uniscono' using errcode = 'P0001';
  end if;

  for a in select s.* from warehouse_stock s where s.id = any(togli) order by s.id for update loop
    if a.company_id <> t.company_id then
      raise exception 'Gli articoli sono di aziende diverse' using errcode = '42501';
    end if;
    if a.warehouse_id is distinct from t.warehouse_id then
      raise exception '«%» è in un altro magazzino: si uniscono solo articoli dello stesso magazzino', a.name using errcode = 'P0001';
    end if;
    if public.ddt_unita(a.unita_misura) is distinct from public.ddt_unita(t.unita_misura) then
      raise exception '«%» è in % e «%» in %: si uniscono solo articoli con la stessa unità',
        a.name, coalesce(a.unita_misura, '—'), t.name, coalesce(t.unita_misura, '—') using errcode = 'P0001';
    end if;
    if coalesce(a.tracking_mode, '') = 'serialized' then
      raise exception '«%» è a numeri di serie: le matricole non si uniscono', a.name using errcode = 'P0001';
    end if;
    somma := somma + coalesce(a.quantity, 0);
  end loop;
  if (select count(*) from warehouse_stock where id = any(togli)) <> cardinality(togli) then
    raise exception 'Uno degli articoli da unire non esiste più' using errcode = 'P0002';
  end if;

  for fk in
    select cl.relname as tabella, att.attname as colonna,
           exists (select 1 from pg_index i where i.indrelid = con.conrelid and i.indisunique
                    and att.attnum = any (i.indkey)) as unica
      from pg_constraint con
      join pg_class cl on cl.oid = con.conrelid
      join pg_namespace ns on ns.oid = cl.relnamespace
      join pg_attribute att on att.attrelid = con.conrelid and att.attnum = con.conkey[1]
     where con.contype = 'f' and con.confrelid = 'public.warehouse_stock'::regclass
       and cardinality(con.conkey) = 1 and ns.nspname = 'public'
     order by 1, 2
  loop
    if fk.unica then
      execute format('select count(*) from public.%I where %I = any($1)', fk.tabella, fk.colonna) into n using togli;
      if n > 0 then
        raise exception 'Un articolo da unire ha % righe in % (%), dove ogni articolo compare una volta sola: va sistemato a mano',
          n, fk.tabella, fk.colonna using errcode = 'P0001';
      end if;
      continue;
    end if;
    execute format('update public.%I set %I = $1 where %I = any($2)', fk.tabella, fk.colonna, fk.colonna)
      using p_tieni, togli;
    get diagnostics n = row_count;
    if n > 0 then
      spostati := spostati || jsonb_build_object(fk.tabella || '.' || fk.colonna, n);
    end if;
  end loop;

  update warehouse_stock set quantity = coalesce(quantity, 0) + somma where id = p_tieni;
  delete from warehouse_stock where id = any(togli);

  return jsonb_build_object('tenuto', p_tieni, 'tolti', cardinality(togli),
                            'giacenza_aggiunta', somma, 'spostati', spostati);
end
$f$;

revoke all on function public.magazzino_unisci_articoli(uuid, uuid[]) from public, anon;
grant execute on function public.magazzino_unisci_articoli(uuid, uuid[]) to authenticated, service_role;
