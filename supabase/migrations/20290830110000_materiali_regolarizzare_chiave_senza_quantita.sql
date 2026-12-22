-- La chiave del pannello «Materiali usati in cantiere che la commessa non aveva» conteneva la
-- QUANTITÀ: `lower(nome)|quantita`. Bastava che l'ufficio correggesse il numero sul rapportino
-- perché la riga tornasse nell'elenco come nuova, e la bolla di entrata si potesse fare due volte
-- per lo stesso materiale. La quantità è il dato che si corregge più spesso: non può essere parte
-- dell'identità di una riga.
--
-- Ora la chiave è `lower(nome)|unita`, e le righe dello stesso materiale nella stessa giornata si
-- SOMMANO in una riga sola: tre voci «cemento 1 sacco» diventano «cemento, 3 sacchi», una bolla
-- sola. L'unità resta nella chiave perché sacchi e chili non si addizionano; se la si corregge la
-- riga ricompare, ma è un'altra misura, non lo stesso dato.
-- Dove le righe di un gruppo portano fase, fornitore o provenienza diversi, vale il primo valore:
-- il gruppo è UN materiale di UNA giornata, e la bolla ne fa una riga.
--
-- `rapportino_materiali_regolarizzati` è vuota (nessuno ha ancora regolarizzato niente), quindi
-- non c'è nessuna chiave vecchia da riscrivere.
--
-- I corpi sono due, uguali: quello con RLS e quello legacy. Si sostituiscono entrambi, senza
-- toccare la firma — il wrapper `public.materiali_da_regolarizzare` resta com'è.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

do $migr$ begin
  -- Il numero è l'OID della funzione pubblica: cambia da database a database, quindi si calcola.
  execute replace($def$
create or replace function private.commercial_rls_rpc_@ID@(p_order_id uuid)
returns table(rapportino_id uuid, chiave text, data_lavoro date, nome text, quantita numeric, unita text, fase_id text, fornitore text, provenienza text)
language plpgsql stable set search_path to '' as $$
declare v_company uuid;
begin
  select o.company_id into v_company from public.orders o where o.id = p_order_id and o.deleted_at is null;
  if v_company is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
     or not public.puo_vedere_commessa(p_order_id)
     or not public.has_permission_for_company(auth.uid(), 'can_edit_orders', v_company) then
    raise exception 'Non hai accesso a questa commessa' using errcode = '42501';
  end if;
  return query
    with m as (
      select r.id as rid, r.data_lavoro as dl,
             coalesce(nullif(btrim(e->>'nome'), ''), nullif(btrim(e->>'descrizione'), '')) as n,
             coalesce(nullif(e->>'unita', ''), nullif(e->>'unita_misura', '')) as u,
             case when e->>'quantita' ~ '^[0-9]+([.,][0-9]+)?$' then replace(e->>'quantita', ',', '.')::numeric end as q,
             e->>'fase_id' as fase, nullif(btrim(e->>'fornitore'), '') as forn, nullif(e->>'provenienza', '') as prov
        from public.campo_rapportini r, jsonb_array_elements(case when jsonb_typeof(r.materiali_usati) = 'array' then r.materiali_usati else '[]'::jsonb end) e
       where r.order_id = p_order_id and r.stato = 'approvato' and r.annullato_at is null and jsonb_typeof(e) = 'object'
         and coalesce(nullif(btrim(e->>'nome'), ''), nullif(btrim(e->>'descrizione'), '')) is not null
         and nullif(e->>'order_item_id', '') is null
         and nullif(e->>'stock_item_id', '') is null
         and coalesce(e->>'provenienza', '') <> 'consumo'
         and coalesce((e->>'da_furgone')::boolean, false) = false
    ), g as (
      select m.rid, lower(m.n) || '|' || coalesce(lower(m.u), '') as k, m.dl, min(m.n) as nome,
             sum(m.q) as quantita, m.u as unita, min(m.fase) as fase_id, min(m.forn) as fornitore, min(m.prov) as provenienza
        from m group by m.rid, m.dl, lower(m.n), m.u
    )
    select g.rid, g.k, g.dl, g.nome, g.quantita, g.unita, g.fase_id, g.fornitore, g.provenienza
      from g
     where not exists (select 1 from public.rapportino_materiali_regolarizzati x
                        where x.rapportino_id = g.rid and x.chiave = g.k)
     order by g.dl, g.nome;
end; $$
$def$, '@ID@', ('public.materiali_da_regolarizzare(uuid)'::regprocedure::oid)::text);
end $migr$;

do $migr$ begin
  -- Il numero è l'OID della funzione pubblica: cambia da database a database, quindi si calcola.
  execute replace($def$
create or replace function private.commercial_raw_rpc_@ID@(p_order_id uuid)
returns table(rapportino_id uuid, chiave text, data_lavoro date, nome text, quantita numeric, unita text, fase_id text, fornitore text, provenienza text)
language plpgsql stable security definer set search_path to '' as $$
declare v_company uuid;
begin
  select o.company_id into v_company from public.orders o where o.id = p_order_id and o.deleted_at is null;
  if v_company is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
     or not public.puo_vedere_commessa(p_order_id)
     or not public.has_permission_for_company(auth.uid(), 'can_edit_orders', v_company) then
    raise exception 'Non hai accesso a questa commessa' using errcode = '42501';
  end if;
  return query
    with m as (
      select r.id as rid, r.data_lavoro as dl,
             coalesce(nullif(btrim(e->>'nome'), ''), nullif(btrim(e->>'descrizione'), '')) as n,
             coalesce(nullif(e->>'unita', ''), nullif(e->>'unita_misura', '')) as u,
             case when e->>'quantita' ~ '^[0-9]+([.,][0-9]+)?$' then replace(e->>'quantita', ',', '.')::numeric end as q,
             e->>'fase_id' as fase, nullif(btrim(e->>'fornitore'), '') as forn, nullif(e->>'provenienza', '') as prov
        from public.campo_rapportini r, jsonb_array_elements(case when jsonb_typeof(r.materiali_usati) = 'array' then r.materiali_usati else '[]'::jsonb end) e
       where r.order_id = p_order_id and r.stato = 'approvato' and r.annullato_at is null and jsonb_typeof(e) = 'object'
         and coalesce(nullif(btrim(e->>'nome'), ''), nullif(btrim(e->>'descrizione'), '')) is not null
         and nullif(e->>'order_item_id', '') is null
         and nullif(e->>'stock_item_id', '') is null
         and coalesce(e->>'provenienza', '') <> 'consumo'
         and coalesce((e->>'da_furgone')::boolean, false) = false
    ), g as (
      select m.rid, lower(m.n) || '|' || coalesce(lower(m.u), '') as k, m.dl, min(m.n) as nome,
             sum(m.q) as quantita, m.u as unita, min(m.fase) as fase_id, min(m.forn) as fornitore, min(m.prov) as provenienza
        from m group by m.rid, m.dl, lower(m.n), m.u
    )
    select g.rid, g.k, g.dl, g.nome, g.quantita, g.unita, g.fase_id, g.fornitore, g.provenienza
      from g
     where not exists (select 1 from public.rapportino_materiali_regolarizzati x
                        where x.rapportino_id = g.rid and x.chiave = g.k)
     order by g.dl, g.nome;
end; $$
$def$, '@ID@', ('public.materiali_da_regolarizzare(uuid)'::regprocedure::oid)::text);
end $migr$;
