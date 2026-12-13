-- ════════════════════════════════════════════════════════════════════════════
-- L5 — Bolla e fattura che non tornano, merce arrivata e mai fatturata (07/12/2026)
-- ════════════════════════════════════════════════════════════════════════════
-- Piano: docs/piano-magazzino-bolla-fattura.md, F7 e F8 (S3, S8, S9).
--
-- ddt_discordanze(azienda, bolla): per ogni fattura collegata a delle bolle,
-- articolo per articolo (la descrizione normalizzata, che combacia nell'80% delle
-- righe vere: il lettore della bolla e la fattura scrivono le stesse parole), la
-- quantità consegnata contro quella fatturata e il prezzo della fattura contro
-- quello dell'ordine o della bolla. Il confronto è per fattura e non per bolla:
-- una riepilogativa cita la stessa merce di più bolle.
--
-- Misurato prima di scriverlo (07/12, 447 articoli abbinati): senza le regole
-- qui sotto uscivano 39 falsi su 41. Le regole:
--   · righe a quantità zero sulla bolla e righe di fattura che non sono merce
--     (tipo_riga) o senza quantità vera: fuori. Erano «materiale caricato da …».
--   · la quantità si confronta solo se TUTTE le bolle citate dalla fattura sono
--     caricate, e nessuna bolla è divisa con un'altra fattura: altrimenti la
--     fattura dice di più per forza. Vale anche per il prezzo: il medio di una
--     riepilogativa con bolle mancanti non è confrontabile.
--   · unità assente in fattura (quasi sempre: è facoltativa) = quella della
--     bolla, detto come `unita_presunta`.
--   · i resi al fornitore tolgono dalla bolla, le note di credito collegate alle
--     stesse bolle tolgono dalla fattura: il reso più la sua nota si annullano (S7).
--   · scarto da superare in percentuale E in euro, come la quadratura: 2% e 5 €
--     di piattaforma, tarabili per azienda.
--
-- ddt_arrivate_non_fatturate(azienda): bolle con merce arrivata, nessuna fattura
-- collegata, più vecchie dei giorni d'attesa (60 di piattaforma). Se una fattura
-- cita quella bolla senza esservi collegata lo dice: è da collegare, non mancante.
-- ════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.company_acquisti_impostazioni
  ADD COLUMN IF NOT EXISTS discordanze_scarto_pct numeric,
  ADD COLUMN IF NOT EXISTS discordanze_scarto_euro numeric,
  ADD COLUMN IF NOT EXISTS attesa_fattura_giorni integer;

COMMENT ON COLUMN public.company_acquisti_impostazioni.discordanze_scarto_pct IS
  'Bolla e fattura: scarto in percentuale oltre cui una differenza è una discordanza. Null: vale quella di piattaforma.';
COMMENT ON COLUMN public.company_acquisti_impostazioni.discordanze_scarto_euro IS
  'Bolla e fattura: scarto in euro oltre cui una differenza è una discordanza. Null: vale quella di piattaforma.';
COMMENT ON COLUMN public.company_acquisti_impostazioni.attesa_fattura_giorni IS
  'Giorni dopo la bolla oltre cui la merce senza fattura va nell''elenco «arrivata e mai fatturata». Null: vale quello di piattaforma.';

GRANT SELECT (discordanze_scarto_pct, discordanze_scarto_euro, attesa_fattura_giorni)
  ON public.company_acquisti_impostazioni TO authenticated;

INSERT INTO public.platform_settings (key, value) VALUES
  ('discordanze_scarto_pct_minimo',  '2'),
  ('discordanze_scarto_euro_minimo', '5'),
  ('attesa_fattura_giorni',          '60')
ON CONFLICT (key) DO NOTHING;

-- Chi vede i soldi degli acquisti: costi o acquisti, come il confronto prezzi della bolla.
CREATE OR REPLACE FUNCTION private.discordanze_puo_vedere(p_company uuid)
RETURNS boolean
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select public.ai_is_service_role() or (auth.uid() is not null
     and not public.utente_bloccato()
     and not public.utente_e_cliente_esterno()
     and coalesce(public.user_can_access_company(p_company), false)
     and coalesce(public.has_permission_for_company(auth.uid(), 'can_view_costs', p_company)
                  or public.has_permission_for_company(auth.uid(), 'can_manage_purchasing', p_company)
                  or public.e_super_admin_dentro(p_company), false));
$function$;
REVOKE ALL ON FUNCTION private.discordanze_puo_vedere(uuid) FROM PUBLIC, anon;

CREATE OR REPLACE FUNCTION public.discordanze_soglie(p_company uuid)
RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_pct numeric; v_euro numeric; v_giorni integer;
  s record;
begin
  if not (public.ai_is_service_role() or (auth.uid() is not null and coalesce(public.user_can_access_company(p_company), false))) then
    raise exception 'Le soglie si leggono dentro la propria azienda' using errcode = '42501';
  end if;
  select max(case when key = 'discordanze_scarto_pct_minimo'  then nullif(value, '')::numeric end),
         max(case when key = 'discordanze_scarto_euro_minimo' then nullif(value, '')::numeric end),
         max(case when key = 'attesa_fattura_giorni'          then nullif(value, '')::integer end)
    into v_pct, v_euro, v_giorni
    from public.platform_settings
   where key in ('discordanze_scarto_pct_minimo', 'discordanze_scarto_euro_minimo', 'attesa_fattura_giorni');
  select i.discordanze_scarto_pct, i.discordanze_scarto_euro, i.attesa_fattura_giorni into s
    from public.company_acquisti_impostazioni i where i.company_id = p_company;
  return jsonb_build_object(
    'scarto_pct',  greatest(coalesce(s.discordanze_scarto_pct, v_pct, 2), 0),
    'scarto_euro', greatest(coalesce(s.discordanze_scarto_euro, v_euro, 5), 0),
    'attesa_giorni', greatest(coalesce(s.attesa_fattura_giorni, v_giorni, 60), 1),
    'sua_pct', s.discordanze_scarto_pct, 'sua_euro', s.discordanze_scarto_euro, 'sue_giorni', s.attesa_fattura_giorni);
end;
$function$;
REVOKE ALL ON FUNCTION public.discordanze_soglie(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.discordanze_soglie(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.discordanze_impostazioni_salva(
  p_company uuid, p_scarto_pct numeric DEFAULT NULL, p_scarto_euro numeric DEFAULT NULL, p_attesa_giorni integer DEFAULT NULL)
RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null or not coalesce(public.user_can_access_company(p_company), false)
     or not (coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_settings_orders', p_company), false)
             or public.has_role(auth.uid(), 'super_admin'::public.app_role)
             or exists (select 1 from public.user_roles ur join public.profiles p on p.id = ur.user_id
                         where ur.user_id = auth.uid() and ur.role = 'company_admin'::public.app_role and p.company_id = p_company)) then
    raise exception 'Le soglie le cambia l''amministratore o chi modifica la configurazione ordini' using errcode = '42501';
  end if;
  if p_scarto_pct is not null and (p_scarto_pct < 0 or p_scarto_pct > 100) then
    raise exception 'La soglia in percentuale sta fra 0 e 100' using errcode = '22023';
  end if;
  if p_scarto_euro is not null and (p_scarto_euro < 0 or p_scarto_euro > 1000000) then
    raise exception 'La soglia in euro sta fra 0 e 1.000.000' using errcode = '22023';
  end if;
  if p_attesa_giorni is not null and (p_attesa_giorni < 1 or p_attesa_giorni > 730) then
    raise exception 'I giorni d''attesa stanno fra 1 e 730' using errcode = '22023';
  end if;
  insert into public.company_acquisti_impostazioni (company_id, discordanze_scarto_pct, discordanze_scarto_euro, attesa_fattura_giorni, updated_at, updated_by)
  values (p_company, p_scarto_pct, p_scarto_euro, p_attesa_giorni, now(), auth.uid())
  on conflict (company_id) do update set
    discordanze_scarto_pct = excluded.discordanze_scarto_pct,
    discordanze_scarto_euro = excluded.discordanze_scarto_euro,
    attesa_fattura_giorni = excluded.attesa_fattura_giorni,
    updated_at = now(), updated_by = auth.uid();
  return public.discordanze_soglie(p_company);
end;
$function$;
REVOKE ALL ON FUNCTION public.discordanze_impostazioni_salva(uuid, numeric, numeric, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.discordanze_impostazioni_salva(uuid, numeric, numeric, integer) TO authenticated;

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
    select g.fid, public.fattura_identita(r.descrizione) as k, r.id as rid, r.ddt_ricezione_id as did,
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
   order by d.data_fattura desc nulls last, abs(d.euro) desc;
end;
$function$;
REVOKE ALL ON FUNCTION public.ddt_discordanze(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ddt_discordanze(uuid, uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.ddt_discordanze(uuid, uuid) IS
  'F7: bolla e fattura che non tornano, articolo per articolo, con la differenza in euro (quantità consegnata contro fatturata; prezzo della fattura contro quello dell''ordine o della bolla). Oltre le soglie di discordanze_soglie.';

CREATE OR REPLACE FUNCTION public.ddt_arrivate_non_fatturate(p_company uuid)
RETURNS TABLE(
  ddt_id uuid, numero_ddt text, data_documento date, fornitore_id uuid, fornitore text,
  giorni integer, righe integer, valore numeric, fattura_citata_id uuid, fattura_citata text)
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_giorni integer;
begin
  if not private.discordanze_puo_vedere(p_company) then
    raise exception 'La merce non fatturata la vede chi vede i costi o gestisce gli acquisti' using errcode = '42501';
  end if;
  v_giorni := (public.discordanze_soglie(p_company)->>'attesa_giorni')::integer;
  return query
  with bolle as (
    select d.id, d.numero_ddt, public.ddt_data_documento(d.ai_lettura, d.data_ricezione) as data_doc,
           d.supplier_id, s.righe
      from public.ddt_stato_conferma(p_company) s
      join public.ddt_ricezione d on d.id = s.ddt_id and d.company_id = p_company
     where s.stato in ('confermata', 'da_confermare')
       and not exists (select 1 from public.fattura_ddt l
                         join public.fatture_ricevute f on f.id = l.fattura_ricevuta_id
                        where l.ddt_ricezione_id = d.id and l.company_id = p_company
                          and not public.e_nota_credito_ricevuta(f.tipo_documento)
                          and coalesce(f.stato, '') not in ('rifiutata', 'scartata', 'annullata', 'eliminata'))
  )
  select b.id, b.numero_ddt, b.data_doc, b.supplier_id, sup.name::text,
         (current_date - b.data_doc)::integer, b.righe,
         (select round(sum(r.quantita * coalesce(r.prezzo_unitario,
                    case when poi.unit_price > 0 and not coalesce(poi.price_pending, false)
                         then poi.unit_price * (1 - coalesce(poi.discount_percent, 0) / 100) end)), 2)
            from public.ddt_righe r
            left join public.purchase_order_items poi on poi.id = r.purchase_order_item_id and poi.company_id = p_company
           where r.ddt_ricezione_id = b.id and r.quantita > 0),
         cit.id, cit.numero_fattura
    from bolle b
    left join public.suppliers sup on sup.id = b.supplier_id
    left join lateral (
      select f.id, f.numero_fattura from public.fattura_ddt l
        join public.fatture_ricevute f on f.id = l.fattura_ricevuta_id
       where l.company_id = p_company and l.ddt_ricezione_id is null
         and f.fornitore_id = b.supplier_id and b.supplier_id is not null
         and public.acquisti_stesso_numero(l.numero_ddt, l.data_ddt, b.numero_ddt, b.data_doc)
       order by f.data_fattura desc limit 1) cit on true
   where b.data_doc is not null and b.data_doc <= current_date - v_giorni
   order by b.data_doc;
end;
$function$;
REVOKE ALL ON FUNCTION public.ddt_arrivate_non_fatturate(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ddt_arrivate_non_fatturate(uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.ddt_arrivate_non_fatturate(uuid) IS
  'F8/S3: bolle con merce arrivata e nessuna fattura collegata, più vecchie dei giorni d''attesa (discordanze_soglie). fattura_citata: c''è una fattura che la cita ma non è collegata.';
