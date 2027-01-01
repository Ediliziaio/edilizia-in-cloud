-- App operaio: il materiale avanzato torna in magazzino
-- ───────────────────────────────────────────────────────
-- Finora dall'app si poteva solo prendere. Il reso segue la strada del prelievo: stessa tabella, stesso accesso
-- («Inventario e prelievi»), stessa conferma del magazzino se l'azienda la usa, stesso invio senza doppioni.
-- Il reso si fa anche dal rapportino, e lì basta lavorare sul cantiere: chi non ha l'accesso ai prelievi lo può
-- dichiarare, ma è sempre l'ufficio a confermarlo. Chi è su «Nessun accesso» o in sola lettura resta fuori.
-- Il rientro riprende il costo dello scarico da cui viene ed è legato a lui in warehouse_return_allocations,
-- come il reso fatto dall'ufficio (warehouse_return_material_v2): la commessa si alleggerisce di quanto era costato.
--
-- Da dove viene un avanzo:
--   «magazzino» = uscito dal magazzino per il cantiere: si sa che articolo è, quanto ne resta e quanto era costato.
--   «cantiere»  = consegnato dal fornitore direttamente in cantiere: lo dicono le bolle, ma in magazzino non c'è.
--   «altro»     = nessuno l'ha registrato: l'operaio scrive cos'è e quanto.
-- Per gli ultimi due l'articolo di magazzino lo sceglie (o lo crea) l'ufficio quando riceve la merce: si conferma sempre.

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
  -- Un avanzo arrivato dal fornitore può finire sullo stesso articolo: non consuma ciò che è uscito dal magazzino.
  -- Ciò che è tornato come recupero senza valore resta un costo della commessa, ma non può tornare un'altra volta.
  select c.stock_item_id, c.order_item_id, greatest(0, (case
      when d.quanto is null or s.stato->>'used' is null
        or exists (select 1 from public.order_items i where i.id = c.order_item_id and i.status = 'installato')
        then coalesce((s.stato->>'remaining')::numeric, 0)
      else greatest((s.stato->>'issued')::numeric - (s.stato->>'returned')::numeric + d.quanto - (s.stato->>'used')::numeric, 0) end)
    - coalesce((select sum(a.quantita) from private.avanzi_recupero a where a.order_id = p_cantiere and a.stock_origine = c.stock_item_id
        and a.order_item_id is not distinct from c.order_item_id), 0))
  from (select distinct m.stock_item_id, m.order_item_id from public.warehouse_movements m
         where m.order_id = p_cantiere and m.movement_type = 'scarico' and m.stock_item_id is not null
           and coalesce(m.notes, '') not like 'Divisione tra le fasi:%') c
  cross join lateral (select public.warehouse_return_state_v2(p_cantiere, c.stock_item_id, c.order_item_id) as stato) s
  left join lateral (select sum(m.quantity) as quanto from public.warehouse_movements m
    where m.order_id = p_cantiere and m.stock_item_id = c.stock_item_id and m.order_item_id is not distinct from c.order_item_id
      and m.movement_type = 'carico' and m.rientro_commessa and m.notes = 'Avanzo arrivato in cantiere (app)') d on true
$f$;

-- La merce consegnata direttamente in cantiere, sommata per descrizione e unità. Con la consegna confermata valgono
-- le sue quantità; senza, quelle della bolla. Calcestruzzo, trasporti e spese non tornano in magazzino.
-- Una riga di bolla per volta: il carico deve sapere da quali viene. «prezzo» all'operaio non si manda.
create or replace function private.campo_reso_righe(p_azienda uuid, p_cantiere uuid)
returns table(riga_id uuid, chiave text, nome text, unita text, um text, quanto numeric, order_item_id uuid, prezzo numeric, arrivo date)
language sql stable security definer set search_path to '' as $f$
  with righe as (
    select r.id, regexp_replace(btrim(r.descrizione), '\s+', ' ', 'g') as nome, coalesce(nullif(btrim(r.unita_misura), ''), 'pz') as unita,
      r.order_item_id, r.prezzo_unitario, d.data_ricezione,
      case when q.confermate then q.quanto
           when d.destinazione = 'cantiere' and d.order_id = p_cantiere and not d.ricezione_esplicita and r.movimento_id is null then r.quantita end as quanto
    from public.ddt_ricezione d
    join public.ddt_righe r on r.ddt_ricezione_id = d.id and r.company_id = p_azienda
    cross join lateral (
      select count(*) > 0 as confermate, sum(case when c.tipo = 'reso' then -c.quantita else c.quantita end)
          filter (where c.riga_id = r.id and c.order_id = p_cantiere and c.destinazione = 'cantiere' and c.tipo in ('ingresso', 'reso')) as quanto
      from public.ddt_consegne c where c.ddt_id = d.id) q
    where d.company_id = p_azienda and d.stato in ('parziale', 'ricevuto', 'verificato')
      and (d.order_id = p_cantiere or exists (select 1 from public.ddt_consegne c where c.ddt_id = d.id and c.order_id = p_cantiere))
      and btrim(coalesce(r.descrizione, '')) <> ''
      and r.descrizione !~* '^\s*(calcestruzz|cls\M|trasport|spese\M|contribut|nolo\M|noleggi|servizi|preventivo)'
  ), misurate as (
    select r.*, public.ddt_unita(public.unita_confrontabile(r.unita)) as um from righe r where r.quanto > 0
  )
  select m.id, 'b:' || md5(lower(m.nome) || '|' || m.um), m.nome, m.unita, m.um, m.quanto, m.order_item_id, nullif(m.prezzo_unitario, 0), m.data_ricezione::date
  from misurate m where m.um <> 'a corpo'
$f$;

create or replace function private.campo_reso_arrivi(p_azienda uuid, p_cantiere uuid)
returns table(chiave text, nome text, unita text, arrivato numeric, order_item_id uuid, ultimo date)
language sql stable security definer set search_path to '' as $f$
  select r.chiave, min(r.nome), min(r.unita), sum(r.quanto),
    case when count(*) = count(r.order_item_id) and count(distinct r.order_item_id) = 1 then min(r.order_item_id::text)::uuid end, max(r.arrivo)
  from private.campo_reso_righe(p_azienda, p_cantiere) r group by r.chiave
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
returns table(stock_item_id uuid, nome text, unita_misura text, warehouse_id uuid, magazzino text, rendibile numeric, gia_usato numeric, conferma boolean,
  chiave text, origine text, order_item_id uuid)
language plpgsql stable security definer set search_path to '' as $f$
declare v_accesso text := private.campo_reso_accesso(p_azienda);
begin
  if v_accesso is null or not exists (
    select 1 from public.orders o where o.id = p_cantiere and o.company_id = p_azienda and o.deleted_at is null
      and public.campo_lavoro_su_commessa(o.id)) then
    raise exception 'Resi non autorizzati' using errcode = '42501';
  end if;
  -- Chi non ha un magazzino attivo non ha dove riportare, anche se riceve bolle in cantiere: l'app non fa domande.
  if not exists (select 1 from public.warehouses w where w.company_id = p_azienda and w.is_active) then
    raise exception 'Magazzino non in uso' using errcode = '42501';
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
      v_accesso <> 'diretto' or coalesce((select c.magazzino_prelievo_conferma from public.companies c where c.id = p_azienda), true),
      s.id::text, 'magazzino'::text, null::uuid
    from residui r
    join public.warehouse_stock s on s.id = r.id and s.company_id = p_azienda
    left join public.warehouses w on w.id = s.warehouse_id
    left join attesa a on a.id = r.id
    where r.quanto > coalesce(a.quanto, 0) and s.tracking_mode is distinct from 'serialized'
      and private.campo_magazzino_ubicazione(p_azienda, s.warehouse_id)
    order by s.name, s.id;
  return query
    with resi as (
      select e->>'chiave' as id, sum((e->>'quantita')::numeric) as quanto
      from public.prelievi_campo p cross join lateral jsonb_array_elements(p.righe) e
      where p.company_id = p_azienda and p.order_id = p_cantiere and p.tipo = 'reso' and p.stato in ('richiesto', 'consegnato')
        and e->>'origine' = 'cantiere' group by 1
    ), usi as (
      select lower(regexp_replace(btrim(m->>'nome'), '\s+', ' ', 'g')) as nome, m->>'order_item_id' as voce,
        public.ddt_unita(public.unita_confrontabile(m->>'unita')) as um, replace(btrim(m->>'quantita'), ',', '.')::numeric as quanto
      from public.campo_rapportini c
      cross join lateral jsonb_array_elements(case when jsonb_typeof(c.materiali_usati) = 'array' then c.materiali_usati else '[]'::jsonb end) m
      where c.order_id = p_cantiere and c.stato in ('inviato', 'approvato') and nullif(m->>'stock_item_id', '') is null
        and replace(btrim(coalesce(m->>'quantita', '')), ',', '.') ~ '^[0-9]+([.][0-9]+)?$'
    )
    select null::uuid, a.nome, a.unita, null::uuid, null::text, a.arrivato - coalesce(r.quanto, 0) - u.ufficio,
      coalesce((select sum(x.quanto) from usi x where x.um = public.ddt_unita(public.unita_confrontabile(a.unita))
        and (x.nome = lower(a.nome) or x.voce = a.order_item_id::text)), 0), true, a.chiave, 'cantiere'::text, a.order_item_id
    from private.campo_reso_arrivi(p_azienda, p_cantiere) a
    left join resi r on r.id = a.chiave
    -- I rientri che l'ufficio ha già registrato sulla stessa voce, senza un'uscita dal magazzino.
    cross join lateral (select greatest(coalesce(sum(case when m.movement_type = 'scarico' then -m.quantity else m.quantity end), 0), 0) as ufficio
      from public.warehouse_movements m where m.order_id = p_cantiere and m.order_item_id = a.order_item_id
        and (m.movement_type = 'scarico' or (m.movement_type = 'carico' and m.rientro_commessa))
        and coalesce(m.notes, '') <> 'Avanzo arrivato in cantiere (app)' and coalesce(m.notes, '') not like 'Divisione tra le fasi:%') u
    where a.arrivato - coalesce(r.quanto, 0) - u.ufficio > 0
    order by a.ultimo desc nulls last, a.nome limit 300;
end $f$;

-- Il carico vero e proprio, riga per riga, sulle uscite più vecchie.
-- Restituisce i movimenti fatti, per articolo: servono a cambiare idea dopo.
create or replace function private.campo_reso_carica(p_azienda uuid, p_cantiere uuid, p_righe jsonb, p_uid uuid)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare
  v_riga jsonb; v_stock public.warehouse_stock; v_linea record; v_uscita public.warehouse_movements;
  v_manca numeric; v_linea_manca numeric; v_storici numeric; v_libero numeric; v_preso numeric; v_id uuid; v_fatti jsonb := '{}';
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
          and coalesce(m.notes, '') <> 'Avanzo arrivato in cantiere (app)'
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
        v_fatti := v_fatti || jsonb_build_object(v_stock.id::text, coalesce(v_fatti->(v_stock.id::text), '[]'::jsonb) || to_jsonb(v_id));
        v_linea_manca := v_linea_manca - v_preso;
        v_manca := v_manca - v_preso;
      end loop;
    end loop;
    if v_manca > 0 then
      raise exception 'Di % puoi riportare al massimo %', v_stock.name, (v_riga->>'quantita')::numeric - v_manca using errcode = '22023';
    end if;
    update public.warehouse_stock set quantity = quantity + (v_riga->>'quantita')::numeric, updated_at = now() where id = v_stock.id;
  end loop;
  return v_fatti;
end $f$;

create or replace function private.campo_magazzino_rendi(p_azienda uuid, p_cantiere uuid, p_righe jsonb, p_note text, p_richiesta_id uuid)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare
  v_uid uuid := auth.uid(); v_accesso text := private.campo_reso_accesso(p_azienda);
  v_stato text; v_righe jsonb; v_fatti jsonb; v_numero int; v_magazzini int; v_magazzino uuid; v_da_sistemare boolean;
begin
  set local lock_timeout = '3s';
  if v_accesso is null or not exists (select 1 from public.orders o where o.id = p_cantiere and o.company_id = p_azienda
      and o.deleted_at is null and public.campo_lavoro_su_commessa(o.id)) then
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
    select r->>'stock_item_id' as id, null::text as nome, null::text as unita, 'magazzino' as origine, r->'quantita' as qta
      from jsonb_array_elements(p_righe) r where r->>'stock_item_id' is not null
    union all
    select r->>'chiave', null, null, 'cantiere', r->'quantita' from jsonb_array_elements(p_righe) r
      where r->>'stock_item_id' is null and r->>'chiave' is not null
    union all
    select null, regexp_replace(btrim(r->>'nome'), '\s+', ' ', 'g'), btrim(r->>'unita'), 'altro', r->'quantita' from jsonb_array_elements(p_righe) r
      where r->>'stock_item_id' is null and r->>'chiave' is null
        and length(btrim(r->>'nome')) between 2 and 200 and length(btrim(r->>'unita')) between 1 and 20
  ), sommate as (
    select id, nome, unita, origine, sum(qta::text::numeric) as qta from richieste
    where case when jsonb_typeof(qta) = 'number' then qta::text::numeric > 0 and qta::text::numeric < 1000000000 else false end group by 1, 2, 3, 4
  ), pronte as (
    select d.warehouse_id, d.nome, r.origine, jsonb_build_object('stock_item_id', d.stock_item_id, 'name', d.nome, 'unita', d.unita_misura,
        'quantita', r.qta, 'warehouse_id', d.warehouse_id)
        || case when r.origine = 'cantiere' then jsonb_build_object('chiave', d.chiave, 'origine', r.origine) else '{}'::jsonb end as riga
      from sommate r join private.campo_magazzino_da_rendere(p_azienda, p_cantiere) d
        on d.chiave = r.id and d.origine = r.origine and r.qta <= d.rendibile
    union all
    select null, r.nome, r.origine, jsonb_build_object('stock_item_id', null, 'name', r.nome, 'unita', r.unita, 'quantita', r.qta, 'origine', r.origine)
      from sommate r where r.origine = 'altro'
  )
  select jsonb_agg(p.riga order by p.origine, p.riga->>'stock_item_id', p.nome), count(*),
         count(distinct coalesce(p.warehouse_id::text, '')), min(p.warehouse_id::text)::uuid, bool_or(p.origine <> 'magazzino')
    into v_righe, v_numero, v_magazzini, v_magazzino, v_da_sistemare from pronte p;
  if v_numero <> jsonb_array_length(p_righe) then
    raise exception 'Controlla le quantità: puoi riportare solo il materiale rimasto in cantiere' using errcode = '22023';
  end if;

  select case when v_accesso = 'diretto' and not v_da_sistemare and c.magazzino_prelievo_conferma is false then 'consegnato' else 'richiesto' end into v_stato
    from public.companies c where c.id = p_azienda;
  insert into public.prelievi_campo(id, company_id, warehouse_id, order_id, operaio_id, righe, note, stato, approvato_da, approvato_at, tipo)
  values (p_richiesta_id, p_azienda, case when v_magazzini = 1 then v_magazzino end, p_cantiere, v_uid, v_righe, nullif(btrim(p_note), ''), v_stato,
          case when v_stato = 'consegnato' then v_uid end, case when v_stato = 'consegnato' then now() end, 'reso');
  if v_stato = 'consegnato' then
    v_fatti := private.campo_reso_carica(p_azienda, p_cantiere, v_righe, v_uid);
    update public.prelievi_campo set righe = (select jsonb_agg(r.value || jsonb_build_object('movimenti', v_fatti->(r.value->>'stock_item_id')) order by r.ordinality)
      from jsonb_array_elements(v_righe) with ordinality r) where id = p_richiesta_id;
  end if;
  return jsonb_build_object('id', p_richiesta_id, 'stato', v_stato);
end $f$;

create or replace function public.campo_magazzino_da_rendere(p_azienda uuid, p_cantiere uuid)
returns table(stock_item_id uuid, nome text, unita_misura text, warehouse_id uuid, magazzino text, rendibile numeric, gia_usato numeric, conferma boolean,
  chiave text, origine text, order_item_id uuid)
language sql stable set search_path to '' as $f$ select * from private.campo_magazzino_da_rendere(p_azienda, p_cantiere) $f$;

create or replace function public.campo_magazzino_rendi(p_azienda uuid, p_cantiere uuid, p_righe jsonb, p_note text, p_richiesta_id uuid)
returns jsonb language plpgsql set search_path to '' as $f$
begin
  if p_richiesta_id is null or p_cantiere is null then raise exception 'Identificativo del reso mancante' using errcode = '22023'; end if;
  return private.campo_magazzino_rendi(p_azienda, p_cantiere, p_righe, p_note, p_richiesta_id);
end $f$;

-- Carica gli avanzi che in magazzino non erano mai passati. Per ogni riga (la posizione in «righe», da zero)
-- p_destinazioni dice dove va: {"stock_item_id"} su un articolo che c'è, {"warehouse_id"} come articolo nuovo,
-- {"escludi": true} se non è arrivata, {"senza_valore": true} se è un recupero che non vale più niente; «quantita» corregge quanto è arrivato, nell'unità dell'articolo scelto.
-- Il costo la segue: con una voce coperta da un ordine la commessa si alleggerisce dal movimento; altrimenti si segnano
-- le righe di bolla da cui viene, dalle consegne più recenti, e la quota della fattura passa dalla commessa al magazzino
-- (20300213080000), anche se la fattura arriva dopo. In quel caso il movimento NON porta la commessa, che altrimenti
-- verrebbe alleggerita due volte.
-- Un recupero senza valore entra a 0 € su un articolo a parte («… (recupero)»): sull'articolo buono prenderebbe il suo
-- prezzo medio. Il costo resta alla commessa, qualunque fosse la provenienza.
create or replace function private.campo_reso_carica_arrivi(p_reso public.prelievi_campo, p_destinazioni jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare
  v_riga jsonb; v_dest jsonb; v_fatte jsonb := '[]'; v_stock public.warehouse_stock; v_arrivo record; v_voce uuid;
  v_nome text; v_unita text; v_stessa boolean; v_dichiarata numeric; v_quanto numeric; v_bolla numeric; v_costo numeric; v_magazzino uuid; v_i int;
  v_movimento uuid; v_fonti jsonb; v_codice text; x uuid; v_recupero boolean; v_origine uuid; v_linea record; v_manca numeric; v_preso numeric; v_scelta jsonb; v_fatti jsonb;
begin
  -- Due resi dello stesso cantiere non prendono le stesse righe di bolla.
  perform pg_advisory_xact_lock(hashtextextended('avanzi:' || p_reso.order_id::text, 0));
  select o.order_code into v_codice from public.orders o where o.id = p_reso.order_id;
  -- Prima la merce buona uscita dal magazzino: torna sul suo articolo.
  v_fatti := private.campo_reso_carica(p_reso.company_id, p_reso.order_id, coalesce((select jsonb_agg(e.value) from jsonb_array_elements(p_reso.righe) with ordinality e
    where e.value->>'stock_item_id' is not null and p_destinazioni->((e.ordinality - 1)::text)->'senza_valore' is distinct from 'true'::jsonb), '[]'::jsonb), p_reso.operaio_id);
  for v_riga, v_i in select e.value, e.ordinality - 1 from jsonb_array_elements(p_reso.righe) with ordinality e loop
    v_dest := p_destinazioni->(v_i::text); v_recupero := coalesce(v_dest->'senza_valore' = 'true'::jsonb, false);
    v_origine := (v_riga->>'stock_item_id')::uuid;
    if v_origine is not null and not v_recupero then
      v_fatte := v_fatte || jsonb_build_array((v_riga - 'articolo') || jsonb_build_object('movimenti', v_fatti->(v_origine::text), 'senza_valore', false)); continue;
    end if;
    if v_origine is not null then v_dest := jsonb_build_object('stock_item_id', v_origine, 'senza_valore', true); end if;
    v_scelta := v_dest;
    v_nome := v_riga->>'name'; v_unita := v_riga->>'unita'; v_dichiarata := (v_riga->>'quantita')::numeric;
    if v_dest->'escludi' = 'true'::jsonb then continue; end if;
    if coalesce(v_dest->>'stock_item_id', v_dest->>'warehouse_id') is null then
      raise exception 'Scegli a quale articolo di magazzino va «%»', v_nome using errcode = '22023';
    end if;
    v_costo := null; v_voce := null; v_fonti := null; v_movimento := gen_random_uuid();
    select a.order_item_id into v_arrivo from private.campo_reso_arrivi(p_reso.company_id, p_reso.order_id) a where a.chiave = v_riga->>'chiave';
    if found then
      v_voce := v_arrivo.order_item_id;
      select sum(coalesce(i.line_total, i.quantity * i.unit_price * (1 - coalesce(i.discount_percent, 0) / 100))) / nullif(sum(i.quantity), 0) into v_costo
        from public.purchase_order_items i join public.purchase_orders o on o.id = i.purchase_order_id
        where i.order_item_id = v_voce and o.order_id = p_reso.order_id and o.company_id = p_reso.company_id
          and o.status in ('inviato', 'confermato', 'parziale', 'ricevuto');
      if coalesce(v_costo, 0) <= 0 then v_costo := null; v_voce := null; end if;
    end if;

    if v_dest->>'stock_item_id' is not null then
      select * into v_stock from public.warehouse_stock s
        where s.id = (v_dest->>'stock_item_id')::uuid and s.company_id = p_reso.company_id for update;
      if not found then raise exception 'Articolo non trovato in magazzino' using errcode = '22023'; end if;
      if v_stock.tracking_mode = 'serialized' then
        raise exception '% ha le matricole: caricalo da Magazzino', v_stock.name using errcode = '22023';
      end if;
      v_magazzino := v_stock.warehouse_id;
    else
      v_magazzino := (v_dest->>'warehouse_id')::uuid;
    end if;
    if not private.campo_magazzino_ubicazione(p_reso.company_id, v_magazzino) then
      raise exception 'Non puoi caricare merce in questo magazzino' using errcode = '42501';
    end if;
    if v_recupero then
      if v_dest->>'stock_item_id' is not null then v_nome := v_stock.name; v_unita := coalesce(v_stock.unita_misura, v_unita); end if;
      if v_nome not like '% (recupero)' then v_nome := v_nome || ' (recupero)'; end if;
      perform pg_advisory_xact_lock(hashtextextended('articolo:' || v_magazzino::text || lower(v_nome), 0));
      select * into v_stock from public.warehouse_stock s where s.company_id = p_reso.company_id and s.warehouse_id = v_magazzino
          and lower(btrim(s.name)) = lower(v_nome) and s.tracking_mode is distinct from 'serialized' and coalesce(s.unit_cost, 0) = 0
          and public.ddt_unita(public.unita_confrontabile(s.unita_misura)) = public.ddt_unita(public.unita_confrontabile(v_unita))
        order by s.id limit 1 for update;
      if not found then
        insert into public.warehouse_stock(id, company_id, warehouse_id, name, description, unita_misura, quantity, unit_cost, prezzo_da_definire)
          values (gen_random_uuid(), p_reso.company_id, v_magazzino, v_nome, 'Materiale di recupero, senza valore', v_unita, 0, 0, false)
          returning * into v_stock;
      end if;
      v_unita := v_riga->>'unita';
    elsif v_dest->>'stock_item_id' is null then
      -- Due avanzi con lo stesso nome non fanno due articoli.
      perform pg_advisory_xact_lock(hashtextextended('articolo:' || v_magazzino::text || lower(v_nome), 0));
      select * into v_stock from public.warehouse_stock s where s.company_id = p_reso.company_id and s.warehouse_id = v_magazzino
          and lower(btrim(s.name)) = lower(v_nome) and s.tracking_mode is distinct from 'serialized'
          and public.ddt_unita(public.unita_confrontabile(s.unita_misura)) = public.ddt_unita(public.unita_confrontabile(v_unita))
        order by s.id limit 1 for update;
      if not found then
        -- Il costo glielo dà il carico qui sotto.
        insert into public.warehouse_stock(id, company_id, warehouse_id, name, description, unita_misura, quantity, unit_cost, prezzo_da_definire)
          values (gen_random_uuid(), p_reso.company_id, v_magazzino, v_nome, 'Avanzo della commessa ' || coalesce(v_codice, ''), v_unita, 0, 0, true)
          returning * into v_stock;
      end if;
    end if;

    v_stessa := public.ddt_unita(public.unita_confrontabile(v_stock.unita_misura)) = public.ddt_unita(public.unita_confrontabile(v_unita));
    if not v_stessa and v_dest->'quantita' is null then
      raise exception '«%» si conta in %: scrivi quanti ne sono arrivati', v_stock.name, coalesce(v_stock.unita_misura, 'pz') using errcode = '22023';
    end if;
    v_quanto := coalesce((v_dest->>'quantita')::numeric, v_dichiarata);
    if v_quanto is null or v_quanto <= 0 or v_quanto >= 1000000000 or v_quanto = 'NaN'::numeric then
      raise exception 'Indica una quantità positiva per ogni articolo' using errcode = '22023';
    end if;
    v_bolla := case when v_stessa then v_quanto else v_dichiarata end;
    -- La voce della commessa si lega solo se parla dello stesso articolo nella stessa unità: ci si appoggia il costo.
    if v_voce is not null and not exists (select 1 from public.order_items i where i.id = v_voce and i.order_id = p_reso.order_id
        and (i.stock_item_id is null or i.stock_item_id = v_stock.id)
        and public.ddt_unita(public.unita_confrontabile(i.unita_misura)) = public.ddt_unita(public.unita_confrontabile(v_stock.unita_misura))) then
      v_voce := null;
    end if;
    if v_recupero then v_voce := null; end if;
    if v_voce is null and v_origine is null then
      with libere as (
        select r.riga_id, r.prezzo, r.arrivo, r.quanto - coalesce((select sum(a.quantita) from private.avanzi_cantiere a
            where a.ddt_riga_id = r.riga_id and a.order_id = p_reso.order_id), 0) as quanto
          from private.campo_reso_righe(p_reso.company_id, p_reso.order_id) r where r.chiave = v_riga->>'chiave'
      ), scalate as (
        select l.*, coalesce(sum(l.quanto) over (order by l.arrivo desc nulls last, l.riga_id rows between unbounded preceding and 1 preceding), 0) as prima
          from libere l where l.quanto > 0
      )
      select jsonb_agg(jsonb_build_object('riga', s.riga_id, 'quantita', least(s.quanto, v_bolla - s.prima))),
          case when bool_and(s.prezzo > 0) then sum(least(s.quanto, v_bolla - s.prima) * s.prezzo) / sum(least(s.quanto, v_bolla - s.prima)) * v_bolla / v_quanto end
        into v_fonti, v_costo from scalate s where s.prima < v_bolla;
    end if;
    if v_recupero then v_costo := 0; end if;
    insert into public.warehouse_movements(id, stock_item_id, order_item_id, movement_type, quantity, notes, performed_by,
        company_id, warehouse_id, order_id, unit_cost, rientro_commessa, costo_provvisorio)
      values (v_movimento, v_stock.id, v_voce, 'carico', v_quanto,
        case when v_voce is not null then 'Avanzo arrivato in cantiere (app)' when v_recupero then 'Recupero dal cantiere ' || coalesce(v_codice, '') || ' (app)' else 'Avanzo dal cantiere ' || coalesce(v_codice, '') || ' (app)' end, p_reso.operaio_id,
        p_reso.company_id, v_stock.warehouse_id, case when v_voce is not null then p_reso.order_id end, round(v_costo, 4), true, v_costo is null);
    if v_costo > 0 then update public.warehouse_stock set prezzo_da_definire = false where id = v_stock.id and quantity = 0; end if;
    insert into private.avanzi_cantiere(company_id, order_id, movimento_id, ddt_riga_id, quantita, quantita_magazzino, senza_valore)
      select p_reso.company_id, p_reso.order_id, v_movimento, (f->>'riga')::uuid, (f->>'quantita')::numeric, (f->>'quantita')::numeric * v_quanto / v_bolla, v_recupero
        from jsonb_array_elements(coalesce(v_fonti, '[]'::jsonb)) f;
    if v_recupero and v_origine is null then
      insert into private.avanzi_recupero(company_id, order_id, movimento_id, stock_recupero, quantita) values (p_reso.company_id, p_reso.order_id, v_movimento, v_stock.id, v_quanto);
    elsif v_recupero then
      v_manca := v_quanto;
      for v_linea in select z.order_item_id, z.residuo from private.campo_reso_residui(p_reso.order_id) z where z.stock_item_id = v_origine and z.residuo > 0 order by z.order_item_id nulls first loop
        exit when v_manca <= 0;
        v_preso := least(v_manca, v_linea.residuo); v_manca := v_manca - v_preso;
        insert into private.avanzi_recupero(company_id, order_id, movimento_id, stock_recupero, stock_origine, order_item_id, quantita)
          values (p_reso.company_id, p_reso.order_id, v_movimento, v_stock.id, v_origine, v_linea.order_item_id, v_preso);
      end loop;
      if v_manca > 0 then raise exception 'Di % puoi riportare al massimo %', v_riga->>'name', v_quanto - v_manca using errcode = '22023'; end if;
    end if;
    update public.warehouse_stock set quantity = quantity + v_quanto, updated_at = now() where id = v_stock.id;
    -- «quantita» resta nell'unità della bolla: è ciò che si scala da quanto era arrivato.
    v_fatte := v_fatte || jsonb_build_array(v_riga || jsonb_build_object('stock_item_id', coalesce(v_origine, v_stock.id), 'warehouse_id', v_stock.warehouse_id,
      'quantita', case when v_stessa then v_quanto else v_dichiarata end, 'caricato', v_quanto, 'articolo', v_stock.name, 'movimenti', jsonb_build_array(v_movimento),
      'senza_valore', v_recupero, 'scelta', v_scelta - 'senza_valore'));
  end loop;
  if jsonb_array_length(v_fatte) = 0 then
    raise exception 'Non è arrivato niente: rifiuta il reso' using errcode = '22023';
  end if;
  for x in select distinct private.avanzi_fattura_della_riga(a.ddt_riga_id) from private.avanzi_cantiere a
      join jsonb_array_elements(v_fatte) e on e->'movimenti' ? a.movimento_id::text order by 1 loop
    if x is not null then perform private.avanzi_allinea(x); end if;
  end loop;
  return v_fatte;
end $f$;

-- L'ufficio conferma un reso con lo stesso pulsante dei prelievi.
create or replace function private.campo_magazzino_decidi(p_prelievo_id uuid, p_approva boolean, p_motivo text, p_destinazioni jsonb)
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
    v_prelievo.righe := private.campo_reso_carica_arrivi(v_prelievo, p_destinazioni);
  elsif p_approva then
    perform public._prelievo_campo_scarica(v_azienda, v_prelievo.warehouse_id, v_prelievo.order_id,
                                            v_prelievo.righe, v_prelievo.operaio_id, v_prelievo.note);
  end if;
  update public.prelievi_campo
  set stato = v_stato, righe = v_prelievo.righe, approvato_da = v_uid, approvato_at = now(),
      motivo_rifiuto = case when not p_approva then nullif(btrim(p_motivo), '') end
  where id = v_prelievo.id;
  return jsonb_build_object('id', v_prelievo.id, 'stato', v_stato) || coalesce((
    -- Che fine fa il costo della merce arrivata dal fornitore: lo si dice a chi conferma, senza cifre.
    select jsonb_build_object('costo', case
        when bool_or(s.fattura is null or not coalesce(s.prezzo > 0, false)) then 'in_attesa'
        when bool_and(s.contata) then 'spostato' else 'da_controllare' end)
      from (select r.prezzo_unitario as prezzo, private.avanzi_fattura_della_riga(r.id) as fattura,
          exists (select 1 from private.avanzi_riparti q where q.fattura_id = private.avanzi_fattura_della_riga(r.id)) as contata
        from private.avanzi_cantiere a join public.ddt_righe r on r.id = a.ddt_riga_id
        where p_approva and not a.senza_valore and exists (select 1 from jsonb_array_elements(v_prelievo.righe) e where e->'movimenti' ? a.movimento_id::text)) s
    having count(*) > 0), '{}'::jsonb);
end $f$;

create or replace function private.campo_magazzino_decidi(p_prelievo_id uuid, p_approva boolean, p_motivo text)
returns jsonb language sql security definer set search_path to '' as $f$
  select private.campo_magazzino_decidi(p_prelievo_id, p_approva, p_motivo, '{}'::jsonb)
$f$;

create or replace function public.reso_campo_conferma(p_prelievo_id uuid, p_destinazioni jsonb)
returns jsonb language sql set search_path to '' as $f$
  select private.campo_magazzino_decidi(p_prelievo_id, true, null, coalesce(p_destinazioni, '{}'::jsonb))
$f$;

-- Cambiare idea su un rientro già confermato: si disfa il suo carico e lo si rifà dall'altra parte. Non si può più
-- quando una parte è già uscita o il mese è chiuso.
create or replace function private.campo_reso_cambia_valore(p_prelievo_id uuid, p_indice int, p_senza_valore boolean)
returns void language plpgsql security definer set search_path to '' as $f$
declare
  v_azienda uuid := public.get_my_company_id(); v_uid uuid := auth.uid(); v_reso public.prelievi_campo; v_riga jsonb;
  m public.warehouse_movements; v_stock public.warehouse_stock; v_medio numeric; v_giorno date;
begin
  set local lock_timeout = '3s';
  if v_uid is null or v_azienda is null or public.utente_bloccato() or public.utente_sola_lettura(v_azienda)
     or not public.has_permission_for_company(v_uid, 'can_edit_warehouse', v_azienda) then
    raise exception 'Gestione dei resi non autorizzata' using errcode = '42501';
  end if;
  select * into v_reso from public.prelievi_campo where id = p_prelievo_id and company_id = v_azienda and tipo = 'reso' and stato = 'consegnato' for update;
  v_riga := v_reso.righe->p_indice;
  if v_riga is null or p_indice < 0 or p_senza_valore is null or coalesce(jsonb_array_length(nullif(v_riga->'movimenti', 'null'::jsonb)), 0) = 0 then
    raise exception 'Rientro non trovato' using errcode = '22023';
  end if;
  if coalesce((v_riga->>'senza_valore')::boolean, false) = p_senza_valore then return; end if;
  for m in select * from public.warehouse_movements w where w.company_id = v_azienda and v_riga->'movimenti' ? w.id::text order by w.stock_item_id, w.id loop
    if not private.campo_magazzino_ubicazione(v_azienda, m.warehouse_id) then
      raise exception 'Non puoi gestire questo magazzino' using errcode = '42501';
    end if;
    v_giorno := (m.created_at at time zone 'Europe/Rome')::date;
    if exists (select 1 from public.contabilita_esercizi e where e.company_id = v_azienda and e.anno = extract(year from v_giorno)::integer
          and (e.chiuso_il is not null or v_giorno <= e.stampato_fino_al))
      or exists (select 1 from public.fiscalita_periodi p where p.company_id = v_azienda and p.mese = date_trunc('month', v_giorno)::date and p.stato = 'chiuso') then
      raise exception 'Il mese di questo rientro è chiuso: non si può più cambiare' using errcode = '22023';
    end if;
    select * into v_stock from public.warehouse_stock where id = m.stock_item_id for update;
    if v_stock.quantity - coalesce(v_stock.quantity_reserved, 0) < m.quantity then
      raise exception 'Una parte di «%» è già uscita o prenotata: non si può più cambiare', v_stock.name using errcode = '22023';
    end if;
    -- Il prezzo medio torna quello che era senza questo carico.
    v_medio := case when coalesce(m.costo_provvisorio, false) or coalesce(m.unit_cost, 0) <= 0 or v_stock.quantity <= m.quantity then v_stock.unit_cost
      else round((v_stock.quantity * v_stock.unit_cost - m.quantity * m.unit_cost) / (v_stock.quantity - m.quantity), 4) end;
    delete from public.warehouse_return_allocations where return_movement_id = m.id;
    delete from public.warehouse_movements where id = m.id;
    update public.warehouse_stock set quantity = quantity - m.quantity, unit_cost = case when v_medio > 0 then v_medio else unit_cost end, updated_at = now() where id = v_stock.id;
  end loop;
  if v_riga->>'origine' is not null then v_riga := v_riga || '{"stock_item_id": null}'::jsonb; end if;
  v_reso.righe := jsonb_build_array(v_riga);
  v_riga := private.campo_reso_carica_arrivi(v_reso, jsonb_build_object('0', coalesce(nullif(v_riga->'scelta', 'null'::jsonb), '{}'::jsonb) || jsonb_build_object('senza_valore', p_senza_valore)))->0;
  update public.prelievi_campo set righe = jsonb_set(righe, array[p_indice::text], v_riga) where id = p_prelievo_id;
end $f$;
create or replace function public.reso_campo_cambia_valore(p_prelievo_id uuid, p_indice integer, p_senza_valore boolean)
returns void language sql set search_path to '' as $f$ select private.campo_reso_cambia_valore(p_prelievo_id, p_indice, p_senza_valore) $f$;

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

revoke all on function private.campo_reso_residui(uuid), private.campo_reso_righe(uuid, uuid), private.campo_reso_arrivi(uuid, uuid), private.campo_reso_carica_arrivi(public.prelievi_campo, jsonb), private.campo_reso_accesso(uuid), private.campo_reso_carica(uuid, uuid, jsonb, uuid) from public, anon, authenticated;
revoke all on function private.campo_magazzino_da_rendere(uuid, uuid), private.campo_magazzino_rendi(uuid, uuid, jsonb, text, uuid),
  public.campo_magazzino_da_rendere(uuid, uuid), public.campo_magazzino_rendi(uuid, uuid, jsonb, text, uuid) from public, anon;
grant execute on function private.campo_magazzino_da_rendere(uuid, uuid), private.campo_magazzino_rendi(uuid, uuid, jsonb, text, uuid),
  public.campo_magazzino_da_rendere(uuid, uuid), public.campo_magazzino_rendi(uuid, uuid, jsonb, text, uuid) to authenticated, service_role;
revoke all on function private.campo_magazzino_decidi(uuid, boolean, text, jsonb), public.reso_campo_conferma(uuid, jsonb) from public, anon;
grant execute on function private.campo_magazzino_decidi(uuid, boolean, text, jsonb), public.reso_campo_conferma(uuid, jsonb) to authenticated, service_role;
revoke all on function private.campo_reso_cambia_valore(uuid, int, boolean), public.reso_campo_cambia_valore(uuid, integer, boolean) from public, anon;
grant execute on function private.campo_reso_cambia_valore(uuid, int, boolean), public.reso_campo_cambia_valore(uuid, integer, boolean) to authenticated, service_role;
