-- Bolla e fattura: l'abbinamento impara dalle persone, le discordanze si chiudono (07/12/2026).
--
-- Perché. Bolla e fattura si abbinano riga per riga solo per codice o per descrizione
-- IDENTICA. «Poroton P800 30x25x19» sulla bolla e «Blocchi Poroton P800 30x25x19 pk.60»
-- in fattura non si incontrano mai: il prezzo vero non arriva (motivo «articolo») e la
-- discordanza non viene segnalata, in silenzio. Chi abbina a mano lo fa ogni volta da capo.
--
-- 1. Il dizionario del fornitore (fattura_equivalenze_fornitore, finora scritto solo dalla
--    riconciliazione AI e mai letto) impara da ogni scelta fatta a mano nella bolla
--    («Prendi da una riga della fattura») e lo leggono:
--    - il prezzo automatico (ddt_piano_prezzi_riferimento): una riga in più fra i candidati,
--      con gli stessi controlli di prima (un solo candidato, unità, quantità);
--    - le discordanze (ddt_discordanze): la riga della bolla si confronta con la voce di
--      fattura che il dizionario le assegna.
--    Le descrizioni generiche (sotto 8 caratteri, «materiale vario»…) non si imparano: un
--    abbinamento sbagliato su quelle si ripeterebbe ovunque.
-- 2. Una discordanza si decide: «rincaro accettato» la toglie dagli elenchi, «nota di
--    credito chiesta» la lascia visibile con la data della richiesta.

-- 1a. Imparare -------------------------------------------------------------------------
create or replace function private.fattura_equivalenza_impara(
  p_company uuid, p_supplier uuid,
  p_fattura_descrizione text, p_fattura_codice text,
  p_doc_descrizione text, p_doc_codice text)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $$
declare fd text := fattura_identita(p_fattura_descrizione);
        fc text := fattura_identita(p_fattura_codice);
        dd text := fattura_identita(p_doc_descrizione);
        dc text := fattura_identita(p_doc_codice);
begin
  if p_company is null or p_supplier is null then return false; end if;
  -- Uguali per descrizione o per codice: lo trova già la regola di base, niente da imparare.
  if fd = dd or (fc <> '' and fc = dc) then return false; end if;
  if length(fd) < 8 or length(dd) < 8
     or fd in ('materiale vario','materiali','varie','articoli vari','materiale','merce varia') then
    return false;
  end if;
  insert into fattura_equivalenze_fornitore(company_id, supplier_id, fattura_descrizione, fattura_codice,
                                            documento_descrizione, documento_codice, created_by)
  values (p_company, p_supplier, fd, fc, dd, dc, auth.uid())
  on conflict (company_id, supplier_id, chiave) do update set attiva = true;
  return true;
end $$;
revoke all on function private.fattura_equivalenza_impara(uuid,uuid,text,text,text,text) from public, anon, authenticated;

-- Una voce di fattura e una riga di bolla sono la stessa cosa per il dizionario del fornitore.
create or replace function private.fattura_equivalenza_vale(
  p_company uuid, p_supplier uuid,
  p_fattura_descrizione text, p_fattura_codici text[],
  p_doc_descrizione text, p_doc_codice text)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select p_supplier is not null and exists (
    select 1 from fattura_equivalenze_fornitore e
     where e.company_id = p_company and e.supplier_id = p_supplier and e.attiva
       and (e.fattura_descrizione = fattura_identita(p_fattura_descrizione)
            or (e.fattura_codice <> '' and e.fattura_codice = any(coalesce(p_fattura_codici, '{}'))))
       and (e.documento_descrizione = fattura_identita(p_doc_descrizione)
            or (e.documento_codice <> '' and e.documento_codice = fattura_identita(p_doc_codice))))
$$;
revoke all on function private.fattura_equivalenza_vale(uuid,uuid,text,text[],text,text) from public, anon, authenticated;

-- La scelta a mano nella bolla insegna (ddt_valorizza_applica, ramo manuale).
do $$
declare
  f regprocedure := 'private.ddt_valorizza_applica(uuid,uuid,jsonb,boolean)'::regprocedure;
  src text := pg_get_functiondef(f);
  a text := 'case when p_automatico then (x->>''numero_linea_fattura'')::integer end);';
  b text := 'case when p_automatico then (x->>''numero_linea_fattura'')::integer end);
  -- 07/12/2026: chi sceglie a mano la riga della fattura insegna al dizionario del fornitore.
  if not p_automatico and nullif(x->>''fattura_descrizione'','''') is not null then
   perform private.fattura_equivalenza_impara(d.company_id,d.supplier_id,x->>''fattura_descrizione'',x->>''fattura_codice'',r.descrizione,r.codice_articolo);
  end if;';
begin
  if position('fattura_equivalenza_impara' in src) > 0 then return; end if;
  if position(a in src) = 0 then raise exception 'ddt_valorizza_applica: punto di aggancio non trovato'; end if;
  execute replace(src, a, b);
end $$;

-- 1b. Il prezzo automatico legge il dizionario -------------------------------------------
do $$
declare
  f regprocedure := 'private.ddt_piano_prezzi_riferimento(uuid,integer)'::regprocedure;
  src text := pg_get_functiondef(f);
  a text := 'where r.company_id=f.company_id and r.ddt_ricezione_id=id_ddt and (
      public.fattura_identita(r.codice_articolo)=any(voce.codici)';
  b text := 'where r.company_id=f.company_id and r.ddt_ricezione_id=id_ddt and (
      private.fattura_equivalenza_vale(f.company_id,f.fornitore_id,voce.descrizione,voce.codici,r.descrizione,r.codice_articolo)
      or public.fattura_identita(r.codice_articolo)=any(voce.codici)';
begin
  if position('fattura_equivalenza_vale' in src) > 0 then return; end if;
  if position(a in src) = 0 then raise exception 'ddt_piano_prezzi_riferimento: ricerca candidati non riconosciuta'; end if;
  execute replace(src, a, b);
end $$;

-- 2. Le decisioni sulle discordanze ------------------------------------------------------
create table if not exists public.ddt_discordanze_decisioni (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  fattura_id uuid not null references public.fatture_ricevute(id) on delete cascade,
  tipo text not null check (tipo in ('quantita', 'prezzo')),
  chiave text not null,
  descrizione text not null,
  esito text not null check (esito in ('accettata', 'nota_chiesta')),
  nota text,
  differenza_euro numeric,
  deciso_da uuid references auth.users(id) on delete set null,
  deciso_il timestamptz not null default now(),
  unique (company_id, fattura_id, tipo, chiave)
);
-- Tabella chiusa: si legge e si scrive solo con le funzioni sotto.
alter table public.ddt_discordanze_decisioni enable row level security;
revoke all on table public.ddt_discordanze_decisioni from anon, authenticated;
grant all on table public.ddt_discordanze_decisioni to service_role;
create index if not exists ddt_discordanze_decisioni_fattura on public.ddt_discordanze_decisioni (fattura_id);
create index if not exists ddt_discordanze_decisioni_utente on public.ddt_discordanze_decisioni (deciso_da);

create or replace function public.discordanza_decidi(
  p_company uuid, p_fattura uuid, p_tipo text, p_descrizione text, p_esito text,
  p_nota text default null, p_differenza_euro numeric default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare k text := public.fattura_identita(p_descrizione);
begin
  if not private.discordanze_puo_vedere(p_company) or public.utente_sola_lettura(p_company) then
    raise exception 'Le differenze fra bolla e fattura le decide chi vede i costi o gestisce gli acquisti' using errcode = '42501';
  end if;
  if not exists (select 1 from public.fatture_ricevute f where f.id = p_fattura and f.company_id = p_company) then
    raise exception 'Fattura non trovata' using errcode = '42501';
  end if;
  if p_tipo not in ('quantita', 'prezzo') or k = '' then
    raise exception 'Discordanza non valida' using errcode = '22023';
  end if;
  if p_esito is null or p_esito = 'riapri' then
    delete from public.ddt_discordanze_decisioni
     where company_id = p_company and fattura_id = p_fattura and tipo = p_tipo and chiave = k;
    return jsonb_build_object('esito', null);
  end if;
  if p_esito not in ('accettata', 'nota_chiesta') then
    raise exception 'Decisione non valida' using errcode = '22023';
  end if;
  insert into public.ddt_discordanze_decisioni(company_id, fattura_id, tipo, chiave, descrizione, esito, nota, differenza_euro, deciso_da)
  values (p_company, p_fattura, p_tipo, k, left(p_descrizione, 500), p_esito, nullif(left(btrim(coalesce(p_nota, '')), 1000), ''), p_differenza_euro, auth.uid())
  on conflict (company_id, fattura_id, tipo, chiave) do update
    set esito = excluded.esito, nota = excluded.nota, differenza_euro = excluded.differenza_euro,
        deciso_da = excluded.deciso_da, deciso_il = now();
  return jsonb_build_object('esito', p_esito);
end $$;
revoke all on function public.discordanza_decidi(uuid,uuid,text,text,text,text,numeric) from public, anon;
grant execute on function public.discordanza_decidi(uuid,uuid,text,text,text,text,numeric) to authenticated, service_role;

drop function if exists public.discordanze_decisioni(uuid, uuid);
create function public.discordanze_decisioni(p_company uuid, p_ddt uuid default null)
returns table(fattura_id uuid, numero_fattura text, tipo text, chiave text, descrizione text, esito text, nota text,
              differenza_euro numeric, deciso_il timestamptz, deciso_da_nome text)
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  if not private.discordanze_puo_vedere(p_company) then
    raise exception 'Le differenze fra bolla e fattura le vede chi vede i costi o gestisce gli acquisti' using errcode = '42501';
  end if;
  return query
  select z.fattura_id, f.numero_fattura::text, z.tipo, z.chiave, z.descrizione, z.esito, z.nota, z.differenza_euro, z.deciso_il,
         nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), '')
    from public.ddt_discordanze_decisioni z
    join public.fatture_ricevute f on f.id = z.fattura_id
    left join public.profiles p on p.id = z.deciso_da
   where z.company_id = p_company
     and (p_ddt is null or exists (select 1 from public.fattura_ddt l
                                    where l.fattura_ricevuta_id = z.fattura_id and l.ddt_ricezione_id = p_ddt
                                      and l.company_id = p_company));
end $$;
revoke all on function public.discordanze_decisioni(uuid,uuid) from public, anon;
grant execute on function public.discordanze_decisioni(uuid,uuid) to authenticated, service_role;

-- 1c. Le discordanze leggono il dizionario e le decisioni ---------------------------------
CREATE OR REPLACE FUNCTION public.ddt_discordanze(p_company uuid, p_ddt uuid DEFAULT NULL)
RETURNS TABLE(
  fattura_id uuid, numero_fattura text, data_fattura date, fornitore_id uuid, fornitore text,
  ddt_ids uuid[], riga_ids uuid[], descrizione text, unita text, unita_presunta boolean,
  tipo text, quantita_bolla numeric, quantita_fattura numeric,
  prezzo_fattura numeric, prezzo_riferimento numeric, fonte_riferimento text,
  differenza_euro numeric)
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_soglie jsonb;
  v_pct numeric;
  v_euro numeric;
begin
  if not private.discordanze_puo_vedere(p_company) then
    raise exception 'Le differenze fra bolla e fattura le vede chi vede i costi o gestisce gli acquisti' using errcode = '42501';
  end if;
  v_soglie := public.discordanze_soglie(p_company);
  v_pct := (v_soglie->>'scarto_pct')::numeric;
  v_euro := (v_soglie->>'scarto_euro')::numeric;

  return query
  with valida as (
    select f.id, f.numero_fattura, f.data_fattura, f.fornitore_id, f.righe, f.tipo_documento
      from public.fatture_ricevute f
     where f.company_id = p_company
       and coalesce(f.stato, '') not in ('rifiutata', 'scartata', 'annullata', 'eliminata')
  ), legami as (
    select distinct l.fattura_ricevuta_id as fid, l.ddt_ricezione_id as did
      from public.fattura_ddt l join valida v on v.id = l.fattura_ricevuta_id
     where l.company_id = p_company and l.ddt_ricezione_id is not null
  ), fatt as (
    select v.* from valida v
     where not public.e_nota_credito_ricevuta(v.tipo_documento)
       and exists (select 1 from legami g where g.fid = v.id)
       and (p_ddt is null or exists (select 1 from legami g where g.fid = v.id and g.did = p_ddt))
  ), stato_fatt as (
    select f.id as fid,
           not exists (select 1 from public.fattura_ddt l where l.fattura_ricevuta_id = f.id and l.company_id = p_company and l.ddt_ricezione_id is null) as tutte_caricate,
           exists (select 1 from legami g join legami g2 on g2.did = g.did and g2.fid <> g.fid
                     join valida v2 on v2.id = g2.fid and not public.e_nota_credito_ricevuta(v2.tipo_documento)
                    where g.fid = f.id) as bolla_divisa
      from fatt f
  ), br as (
    select g.fid,
           -- 07/12/2026: la voce di fattura che il dizionario del fornitore assegna a questa riga.
           coalesce((select e.fattura_descrizione from public.fattura_equivalenze_fornitore e
                      where e.company_id = p_company and e.supplier_id = fatt.fornitore_id and e.attiva
                        and (e.documento_descrizione = public.fattura_identita(r.descrizione)
                             or (e.documento_codice <> '' and e.documento_codice = public.fattura_identita(r.codice_articolo)))
                      order by e.created_at desc limit 1),
                    public.fattura_identita(r.descrizione)) as k,
           r.id as rid, r.ddt_ricezione_id as did,
           r.descrizione, public.fattura_unita(r.unita_misura) as um,
           r.quantita - coalesce((select sum(c.quantita) from public.ddt_consegne c
                                    join public.ddt_consegne o on o.id = c.consegna_origine_id
                                   where c.company_id = p_company and c.tipo = 'reso' and o.riga_id = r.id), 0) as q,
           coalesce(case when poi.id is not null and not coalesce(poi.price_pending, false) and poi.unit_price > 0
                         then poi.unit_price * (1 - coalesce(poi.discount_percent, 0) / 100) end,
                    r.prezzo_unitario) as pref,
           (poi.id is not null and not coalesce(poi.price_pending, false) and poi.unit_price > 0) as da_ordine
      from legami g
      join fatt on fatt.id = g.fid
      join public.ddt_righe r on r.ddt_ricezione_id = g.did and r.company_id = p_company
      left join public.purchase_order_items poi on poi.id = r.purchase_order_item_id and poi.company_id = p_company
     where r.quantita > 0 and length(public.fattura_identita(r.descrizione)) >= 8
  ), b as (
    select br.fid, br.k, min(br.descrizione) as descrizione, min(br.um) as um, count(distinct br.um) as nu,
           sum(br.q) as q, array_agg(distinct br.did) as dids, array_agg(br.rid) as rids,
           sum(br.q * br.pref) filter (where br.pref is not null) / nullif(sum(br.q) filter (where br.pref is not null), 0) as pref,
           bool_or(br.da_ordine) as da_ordine
      from br group by br.fid, br.k
  ), righe_doc as (
    select v.id as did_doc, public.fattura_identita(x->>'descrizione') as k,
           nullif(public.fattura_unita(x->>'unita_misura'), '') as um,
           public.fattura_numero(x->>'quantita') as q, public.fattura_numero(x->>'imponibile') as imp
      from valida v, jsonb_array_elements(case when jsonb_typeof(v.righe) = 'array' then v.righe else '[]'::jsonb end) x
     where not coalesce((x->>'quantita_assente')::boolean, false)
       and coalesce(x->>'tipo_riga', 'merce') in ('merce', 'merce_probabile', 'da_decidere')
       and public.fattura_numero(x->>'quantita') > 0
  ), fr as (
    select f.id as fid, d.k, min(d.um) as um, count(distinct d.um) as nu, sum(d.q) as q, sum(d.imp) as imp
      from fatt f join righe_doc d on d.did_doc = f.id group by f.id, d.k
  ), nc as (
    -- Note di credito collegate ad almeno una bolla della fattura.
    select g.fid, d.k, sum(d.q) as q
      from (select distinct g1.fid, g2.fid as nid
              from legami g1 join legami g2 on g2.did = g1.did and g2.fid <> g1.fid
              join valida v2 on v2.id = g2.fid and public.e_nota_credito_ricevuta(v2.tipo_documento)) g
      join righe_doc d on d.did_doc = g.nid
     group by g.fid, d.k
  ), confronto as (
    select f.id as fid, f.numero_fattura, f.data_fattura, f.fornitore_id, b.dids, b.rids, b.descrizione,
           b.um, fr.um as fum, fr.um is null as presunta, b.q as qb, fr.q - coalesce(nc.q, 0) as qf,
           case when fr.q > 0 then round(fr.imp / fr.q, 4) end as pf, b.pref, b.da_ordine,
           s.tutte_caricate, s.bolla_divisa, b.nu as nub, fr.nu as nuf
      from fatt f
      join stato_fatt s on s.fid = f.id
      join b on b.fid = f.id
      join fr on fr.fid = f.id and fr.k = b.k
      left join nc on nc.fid = f.id and nc.k = b.k
  ), diff as (
    select c.*, 'quantita'::text as tipo, round((c.qf - c.qb) * c.pf, 2) as euro,
           case when c.qb > 0 then abs(c.qf - c.qb) / c.qb * 100 end as pct
      from confronto c
     where c.tutte_caricate and not c.bolla_divisa and c.nub = 1 and c.nuf <= 1
       and (c.fum is null or c.fum = c.um)
       and c.pf is not null and abs(c.qf - c.qb) > 0.000001
    union all
    select c.*, 'prezzo'::text, round((c.pf - c.pref) * least(c.qb, greatest(c.qf, 0)), 2),
           case when c.pref > 0 then abs(c.pf - c.pref) / c.pref * 100 end
      from confronto c
     where c.pref is not null and c.pf is not null and abs(c.pf - c.pref) > 0.00005
       and c.tutte_caricate and c.nub = 1 and c.nuf <= 1 and (c.fum is null or c.fum = c.um)
  )
  select d.fid, d.numero_fattura, d.data_fattura, d.fornitore_id, s.name::text,
         d.dids, d.rids, d.descrizione, d.um, d.presunta, d.tipo, d.qb, d.qf, d.pf, round(d.pref, 4),
         case when d.tipo = 'prezzo' then case when d.da_ordine then 'ordine' else 'bolla' end end,
         d.euro
    from diff d
    left join public.suppliers s on s.id = d.fornitore_id
   where abs(d.euro) >= v_euro and coalesce(d.pct, 100) >= v_pct
     -- 07/12/2026: il rincaro accettato non è più una discordanza da sistemare.
     and not exists (select 1 from public.ddt_discordanze_decisioni z
                      where z.company_id = p_company and z.fattura_id = d.fid and z.tipo = d.tipo
                        and z.chiave = public.fattura_identita(d.descrizione) and z.esito = 'accettata')
   order by d.data_fattura desc nulls last, abs(d.euro) desc;
end;
$function$;
REVOKE ALL ON FUNCTION public.ddt_discordanze(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ddt_discordanze(uuid, uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.ddt_discordanze(uuid, uuid) IS
  'F7: bolla e fattura che non tornano, articolo per articolo, con la differenza in euro (quantità consegnata contro fatturata; prezzo della fattura contro quello dell''ordine o della bolla). Oltre le soglie di discordanze_soglie.';
