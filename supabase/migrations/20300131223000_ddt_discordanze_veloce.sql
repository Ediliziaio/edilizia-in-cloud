-- Differenze fra bolla e fattura: per ogni fattura si riscorrevano tutte le fatture dell'azienda per sapere se la
-- bolla era divisa, e si smontavano le righe anche delle fatture senza bolle. Con 2.397 fatture servivano 12,5
-- secondi: oltre il limite di 8, quindi la pagina delle bolle e il Magazzino ricevevano sempre un errore.
-- Stesso risultato (380 confronti su 380, stessa impronta), 0,13 secondi. Firma, permessi e soglie non cambiano.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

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
  ), divise as materialized (
    -- Fatture che dividono una bolla con un'altra fattura vera: si cercano una volta sola, non fattura per fattura.
    select distinct g.fid
      from legami g join legami g2 on g2.did = g.did and g2.fid <> g.fid
      join valida v2 on v2.id = g2.fid and not public.e_nota_credito_ricevuta(v2.tipo_documento)
  ), stato_fatt as materialized (
    select f.id as fid,
           not exists (select 1 from public.fattura_ddt l where l.fattura_ricevuta_id = f.id and l.company_id = p_company and l.ddt_ricezione_id is null) as tutte_caricate,
           exists (select 1 from divise z where z.fid = f.id) as bolla_divisa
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
  ), b as materialized (
    select br.fid, br.k, min(br.descrizione) as descrizione, min(br.um) as um, count(distinct br.um) as nu,
           sum(br.q) as q, array_agg(distinct br.did) as dids, array_agg(br.rid) as rids,
           sum(br.q * br.pref) filter (where br.pref is not null) / nullif(sum(br.q) filter (where br.pref is not null), 0) as pref,
           bool_or(br.da_ordine) as da_ordine
      from br group by br.fid, br.k
  ), righe_doc as materialized (
    select v.id as did_doc, public.fattura_identita(x->>'descrizione') as k,
           nullif(public.fattura_unita(x->>'unita_misura'), '') as um,
           public.fattura_numero(x->>'quantita') as q, public.fattura_numero(x->>'imponibile') as imp
      from valida v, jsonb_array_elements(case when jsonb_typeof(v.righe) = 'array' then v.righe else '[]'::jsonb end) x
     -- Solo i documenti legati a una bolla: gli altri non entrano né in `fr` né in `nc`.
     where v.id in (select g.fid from legami g)
       and not coalesce((x->>'quantita_assente')::boolean, false)
       and coalesce(x->>'tipo_riga', 'merce') in ('merce', 'merce_probabile', 'da_decidere')
       and public.fattura_numero(x->>'quantita') > 0
  ), fr as materialized (
    select f.id as fid, d.k, min(d.um) as um, count(distinct d.um) as nu, sum(d.q) as q, sum(d.imp) as imp
      from fatt f join righe_doc d on d.did_doc = f.id group by f.id, d.k
  ), nc as materialized (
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
