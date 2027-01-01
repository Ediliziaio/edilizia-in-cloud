-- App operaio: il materiale avanzato torna in magazzino
-- ───────────────────────────────────────────────────────
-- Finora dall'app si poteva solo prendere. Il reso segue la strada del prelievo: stessa tabella, stesso accesso
-- («Inventario e prelievi»), stessa conferma del magazzino se l'azienda la usa, stesso invio senza doppioni.
-- Il reso si fa anche dal rapportino, e lì basta lavorare sul cantiere: chi non ha l'accesso ai prelievi lo può
-- dichiarare, ma è sempre l'ufficio a confermarlo. Chi è su «Nessun accesso» o in sola lettura resta fuori.
-- Il rientro riprende il costo dello scarico da cui viene ed è legato a lui in warehouse_return_allocations,
-- come il reso fatto dall'ufficio (warehouse_return_material_v2): la commessa si alleggerisce di quanto era costato.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

alter table public.prelievi_campo add column if not exists tipo text not null default 'prelievo';
alter table public.prelievi_campo drop constraint if exists prelievi_campo_tipo_check;
alter table public.prelievi_campo add constraint prelievi_campo_tipo_check
  check (tipo in ('prelievo', 'reso') and (tipo = 'prelievo' or (not ddt_richiesto and documento_id is null)));
comment on column public.prelievi_campo.tipo is 'prelievo = dal magazzino al cantiere; reso = materiale avanzato che torna. Il reso non ha bolla.';

-- Quanto di ogni articolo può tornare: uscito, meno rientrato, meno usato nei rapportini approvati.
create or replace function private.campo_reso_residui(p_cantiere uuid)
returns table(stock_item_id uuid, order_item_id uuid, residuo numeric)
language sql stable security definer set search_path to '' as $f$
  select c.stock_item_id, c.order_item_id,
    coalesce((public.warehouse_return_state_v2(p_cantiere, c.stock_item_id, c.order_item_id)->>'remaining')::numeric, 0)
  from (select distinct m.stock_item_id, m.order_item_id from public.warehouse_movements m
         where m.order_id = p_cantiere and m.movement_type = 'scarico' and m.stock_item_id is not null
           and coalesce(m.notes, '') not like 'Divisione tra le fasi:%') c
$f$;

-- 'diretto' = come i prelievi, conferma secondo l'azienda; 'da_confermare' = lo decide sempre l'ufficio; null = no.
create or replace function private.campo_reso_accesso(p_azienda uuid)
returns text language sql stable security definer set search_path to '' as $f$
  select case
    when private.campo_magazzino_livello(p_azienda) = 'prelievi' then 'diretto'
    when auth.uid() is not null and p_azienda = public.get_my_company_id()
      and not public.utente_bloccato() and not public.utente_e_cliente_esterno() and not public.utente_sola_lettura(p_azienda)
      and exists (select 1 from public.employees e where e.user_id = auth.uid() and e.company_id = p_azienda and e.is_active is not false)
      and not exists (select 1 from public.staff_permissions s
                       where s.user_id = auth.uid() and s.company_id = p_azienda and s.magazzino_campo = 'nessuno') then 'da_confermare'
  end
$f$;

-- «gia_usato» = dichiarato nei rapportini che l'ufficio non ha ancora approvato: non blocca, ma l'app propone di
-- riportare solo il resto. «conferma» = il reso di questa persona aspetta l'ufficio.
create or replace function private.campo_magazzino_da_rendere(p_azienda uuid, p_cantiere uuid)
returns table(stock_item_id uuid, nome text, unita_misura text, warehouse_id uuid, magazzino text, rendibile numeric, gia_usato numeric, conferma boolean)
language plpgsql stable security definer set search_path to '' as $f$
declare v_accesso text := private.campo_reso_accesso(p_azienda);
begin
  if v_accesso is null or not exists (
    select 1 from public.orders o where o.id = p_cantiere and o.company_id = p_azienda and o.deleted_at is null
      and public.campo_lavoro_su_commessa(o.id)) then
    raise exception 'Resi non autorizzati' using errcode = '42501';
  end if;
  return query
    with residui as (
      select r.stock_item_id as id, sum(r.residuo) as quanto from private.campo_reso_residui(p_cantiere) r group by 1
    ), attesa as (
      select (e->>'stock_item_id')::uuid as id, sum((e->>'quantita')::numeric) as quanto
      from public.prelievi_campo p cross join lateral jsonb_array_elements(p.righe) e
      where p.company_id = p_azienda and p.order_id = p_cantiere and p.tipo = 'reso' and p.stato = 'richiesto' group by 1
    ), dichiarati as (
      select m->>'stock_item_id' as id, public.unita_confrontabile(m->>'unita') as unita, sum(replace(btrim(m->>'quantita'), ',', '.')::numeric) as quanto
      from public.campo_rapportini c
      cross join lateral jsonb_array_elements(case when jsonb_typeof(c.materiali_usati) = 'array' then c.materiali_usati else '[]'::jsonb end) m
      where c.order_id = p_cantiere and c.stato = 'inviato' and m->>'stock_item_id' is not null
        and replace(btrim(coalesce(m->>'quantita', '')), ',', '.') ~ '^[0-9]+([.][0-9]+)?$' group by 1, 2
    )
    select s.id, s.name, s.unita_misura, s.warehouse_id, w.name, r.quanto - coalesce(a.quanto, 0),
      coalesce((select d.quanto from dichiarati d where d.id = s.id::text and d.unita = public.unita_confrontabile(s.unita_misura)), 0),
      v_accesso <> 'diretto' or coalesce((select c.magazzino_prelievo_conferma from public.companies c where c.id = p_azienda), true)
    from residui r
    join public.warehouse_stock s on s.id = r.id and s.company_id = p_azienda
    left join public.warehouses w on w.id = s.warehouse_id
    left join attesa a on a.id = r.id
    where r.quanto > coalesce(a.quanto, 0) and s.tracking_mode is distinct from 'serialized'
      and private.campo_magazzino_ubicazione(p_azienda, s.warehouse_id)
    order by s.name, s.id;
end $f$;

-- Il carico vero e proprio, riga per riga, sulle uscite più vecchie.
create or replace function private.campo_reso_carica(p_azienda uuid, p_cantiere uuid, p_righe jsonb, p_uid uuid)
returns void language plpgsql security definer set search_path to '' as $f$
declare
  v_riga jsonb; v_stock public.warehouse_stock; v_linea record; v_uscita public.warehouse_movements;
  v_manca numeric; v_linea_manca numeric; v_storici numeric; v_libero numeric; v_preso numeric; v_id uuid;
begin
  set local lock_timeout = '3s';
  for v_riga in select value from jsonb_array_elements(p_righe) order by value->>'stock_item_id' loop
    v_manca := (v_riga->>'quantita')::numeric;
    if v_manca is null or v_manca <= 0 or v_manca = 'NaN'::numeric then
      raise exception 'Indica una quantità positiva per ogni articolo' using errcode = '22023';
    end if;
    select * into v_stock from public.warehouse_stock s
      where s.id = (v_riga->>'stock_item_id')::uuid and s.company_id = p_azienda for update;
    if not found then raise exception 'Articolo non trovato in magazzino' using errcode = '22023'; end if;
    if v_stock.tracking_mode = 'serialized' then
      raise exception '% ha le matricole: il rientro lo registra l''ufficio', v_stock.name using errcode = '22023';
    end if;
    perform 1 from public.warehouse_movements m where m.order_id = p_cantiere and m.stock_item_id = v_stock.id order by m.id for update;

    for v_linea in select r.order_item_id, r.residuo from private.campo_reso_residui(p_cantiere) r
        where r.stock_item_id = v_stock.id and r.residuo > 0 order by r.order_item_id nulls first loop
      exit when v_manca <= 0;
      v_linea_manca := least(v_manca, v_linea.residuo);
      -- I rientri senza uscita d'origine consumano le uscite più vecchie: non si attribuisce due volte la stessa.
      select greatest(coalesce(sum(m.quantity), 0) - coalesce(sum(a.quanto), 0), 0) into v_storici
        from public.warehouse_movements m
        left join lateral (select sum(x.quantity) as quanto from public.warehouse_return_allocations x where x.return_movement_id = m.id) a on true
        where m.order_id = p_cantiere and m.stock_item_id = v_stock.id and m.order_item_id is not distinct from v_linea.order_item_id
          and m.movement_type = 'carico' and m.rientro_commessa and m.rendiconto_id is null
          and coalesce(m.notes, '') not like 'Divisione tra le fasi:%';
      for v_uscita in select * from public.warehouse_movements m
          where m.order_id = p_cantiere and m.stock_item_id = v_stock.id and m.order_item_id is not distinct from v_linea.order_item_id
            and m.movement_type = 'scarico' and m.rendiconto_id is null
            and coalesce(m.notes, '') not like 'Divisione tra le fasi:%' order by m.created_at, m.id loop
        exit when v_linea_manca <= 0;
        select v_uscita.quantity - coalesce(sum(x.quantity), 0) into v_libero
          from public.warehouse_return_allocations x where x.outbound_movement_id = v_uscita.id;
        v_preso := least(v_storici, greatest(v_libero, 0));
        v_storici := v_storici - v_preso;
        v_preso := least(v_linea_manca, greatest(v_libero, 0) - v_preso);
        if v_preso <= 0 then continue; end if;
        v_id := gen_random_uuid();
        insert into public.warehouse_movements(id, stock_item_id, order_item_id, movement_type, quantity, notes, performed_by,
            company_id, warehouse_id, order_id, unit_cost, rientro_commessa, costo_provvisorio)
          values (v_id, v_stock.id, v_linea.order_item_id, 'carico', v_preso, 'Reso dal cantiere (app)', p_uid,
            p_azienda, v_stock.warehouse_id, p_cantiere, v_uscita.unit_cost, true, v_uscita.costo_provvisorio);
        insert into public.warehouse_return_allocations(outbound_movement_id, return_movement_id, quantity) values (v_uscita.id, v_id, v_preso);
        v_linea_manca := v_linea_manca - v_preso;
        v_manca := v_manca - v_preso;
      end loop;
    end loop;
    if v_manca > 0 then
      raise exception 'Di % puoi riportare al massimo %', v_stock.name, (v_riga->>'quantita')::numeric - v_manca using errcode = '22023';
    end if;
    update public.warehouse_stock set quantity = quantity + (v_riga->>'quantita')::numeric, updated_at = now() where id = v_stock.id;
  end loop;
end $f$;

create or replace function private.campo_magazzino_rendi(p_azienda uuid, p_cantiere uuid, p_righe jsonb, p_note text, p_richiesta_id uuid)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare
  v_uid uuid := auth.uid(); v_accesso text := private.campo_reso_accesso(p_azienda);
  v_stato text; v_righe jsonb; v_numero int; v_magazzini int; v_magazzino uuid;
begin
  set local lock_timeout = '3s';
  if v_accesso is null then
    raise exception 'Resi non autorizzati' using errcode = '42501';
  end if;
  -- Un reso alla volta per cantiere: due richieste insieme non superano ciò che c'è.
  perform pg_advisory_xact_lock(hashtextextended('reso:' || p_cantiere::text, 0));
  select p.stato into v_stato from public.prelievi_campo p
    where p.id = p_richiesta_id and p.company_id = p_azienda and p.operaio_id = v_uid;
  if found then return jsonb_build_object('id', p_richiesta_id, 'stato', v_stato); end if;

  if jsonb_typeof(p_righe) is distinct from 'array' then
    raise exception 'Aggiungi almeno un articolo' using errcode = '22023';
  end if;
  if jsonb_array_length(p_righe) not between 1 and 100 then
    raise exception 'Aggiungi da 1 a 100 articoli per reso' using errcode = '22023';
  end if;
  with richieste as (
    select (r->>'stock_item_id')::uuid as id, sum((r->>'quantita')::numeric) as qta from jsonb_array_elements(p_righe) r
    where case when jsonb_typeof(r->'quantita') = 'number' then (r->>'quantita')::numeric > 0 else false end group by 1
  )
  select jsonb_agg(jsonb_build_object('stock_item_id', d.stock_item_id, 'name', d.nome, 'unita', d.unita_misura,
                                      'quantita', r.qta, 'warehouse_id', d.warehouse_id) order by d.stock_item_id),
         count(*), count(distinct coalesce(d.warehouse_id::text, '')), min(d.warehouse_id::text)::uuid
    into v_righe, v_numero, v_magazzini, v_magazzino
    from richieste r join private.campo_magazzino_da_rendere(p_azienda, p_cantiere) d on d.stock_item_id = r.id and r.qta <= d.rendibile;
  if v_numero <> jsonb_array_length(p_righe) then
    raise exception 'Controlla le quantità: puoi riportare solo il materiale rimasto in cantiere' using errcode = '22023';
  end if;

  select case when v_accesso = 'diretto' and c.magazzino_prelievo_conferma is false then 'consegnato' else 'richiesto' end into v_stato
    from public.companies c where c.id = p_azienda;
  insert into public.prelievi_campo(id, company_id, warehouse_id, order_id, operaio_id, righe, note, stato, approvato_da, approvato_at, tipo)
  values (p_richiesta_id, p_azienda, case when v_magazzini = 1 then v_magazzino end, p_cantiere, v_uid, v_righe, nullif(btrim(p_note), ''), v_stato,
          case when v_stato = 'consegnato' then v_uid end, case when v_stato = 'consegnato' then now() end, 'reso');
  if v_stato = 'consegnato' then perform private.campo_reso_carica(p_azienda, p_cantiere, v_righe, v_uid); end if;
  return jsonb_build_object('id', p_richiesta_id, 'stato', v_stato);
end $f$;

create or replace function public.campo_magazzino_da_rendere(p_azienda uuid, p_cantiere uuid)
returns table(stock_item_id uuid, nome text, unita_misura text, warehouse_id uuid, magazzino text, rendibile numeric, gia_usato numeric, conferma boolean)
language sql stable set search_path to '' as $f$ select * from private.campo_magazzino_da_rendere(p_azienda, p_cantiere) $f$;

create or replace function public.campo_magazzino_rendi(p_azienda uuid, p_cantiere uuid, p_righe jsonb, p_note text, p_richiesta_id uuid)
returns jsonb language plpgsql set search_path to '' as $f$
begin
  if p_richiesta_id is null or p_cantiere is null then raise exception 'Identificativo del reso mancante' using errcode = '22023'; end if;
  return private.campo_magazzino_rendi(p_azienda, p_cantiere, p_righe, p_note, p_richiesta_id);
end $f$;

-- L'ufficio conferma un reso con lo stesso pulsante dei prelievi.
create or replace function private.campo_magazzino_decidi(p_prelievo_id uuid, p_approva boolean, p_motivo text)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare
  v_azienda uuid := public.get_my_company_id();
  v_uid uuid := auth.uid();
  v_prelievo public.prelievi_campo;
  v_stato text := case when p_approva then 'consegnato' else 'rifiutato' end;
begin
  if v_uid is null or v_azienda is null or public.utente_bloccato() or public.utente_sola_lettura(v_azienda)
     or not public.has_permission_for_company(v_uid, 'can_edit_warehouse', v_azienda) then
    raise exception 'Gestione dei prelievi non autorizzata' using errcode = '42501';
  end if;
  select * into v_prelievo from public.prelievi_campo
    where id = p_prelievo_id and company_id = v_azienda for update;
  if not found or v_prelievo.stato <> 'richiesto' then raise exception 'Prelievo non trovato o già gestito'; end if;

  if p_approva and v_prelievo.tipo = 'reso' then
    perform private.campo_reso_carica(v_azienda, v_prelievo.order_id, v_prelievo.righe, v_prelievo.operaio_id);
  elsif p_approva then
    perform public._prelievo_campo_scarica(v_azienda, v_prelievo.warehouse_id, v_prelievo.order_id,
                                            v_prelievo.righe, v_prelievo.operaio_id, v_prelievo.note);
  end if;
  update public.prelievi_campo
  set stato = v_stato, approvato_da = v_uid, approvato_at = now(),
      motivo_rifiuto = case when not p_approva then nullif(btrim(p_motivo), '') end
  where id = v_prelievo.id;
  return jsonb_build_object('id', v_prelievo.id, 'stato', v_stato);
end $f$;

-- La bolla si chiede per ciò che esce, non per ciò che torna.
create or replace function private.campo_magazzino_ddt(p_prelievo_id uuid)
returns void language plpgsql security definer set search_path to '' as $f$
declare
  v_azienda uuid := public.get_my_company_id();
begin
  if private.campo_magazzino_livello(v_azienda) <> 'prelievi' then
    raise exception 'Richiesta DDT non autorizzata' using errcode = '42501';
  end if;
  update public.prelievi_campo p set ddt_richiesto = true
   where p.id = p_prelievo_id and p.company_id = v_azienda and p.stato = 'consegnato' and p.tipo = 'prelievo'
     and (p.operaio_id = auth.uid() or public.has_permission_for_company(auth.uid(), 'can_edit_warehouse', v_azienda));
  if not found then raise exception 'Prelievo consegnato non trovato' using errcode = '42501'; end if;
end $f$;

revoke all on function private.campo_reso_residui(uuid), private.campo_reso_accesso(uuid), private.campo_reso_carica(uuid, uuid, jsonb, uuid) from public, anon, authenticated;
revoke all on function private.campo_magazzino_da_rendere(uuid, uuid), private.campo_magazzino_rendi(uuid, uuid, jsonb, text, uuid),
  public.campo_magazzino_da_rendere(uuid, uuid), public.campo_magazzino_rendi(uuid, uuid, jsonb, text, uuid) from public, anon;
grant execute on function private.campo_magazzino_da_rendere(uuid, uuid), private.campo_magazzino_rendi(uuid, uuid, jsonb, text, uuid),
  public.campo_magazzino_da_rendere(uuid, uuid), public.campo_magazzino_rendi(uuid, uuid, jsonb, text, uuid) to authenticated, service_role;
