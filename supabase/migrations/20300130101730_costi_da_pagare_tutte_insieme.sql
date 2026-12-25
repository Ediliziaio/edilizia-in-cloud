-- Costi da pagare: le commesse di un blocco si leggono tutte insieme, non una per volta.
--
-- Misurato il 25/12/2026 in produzione: commesse_costi_da_pagare 24 ms a commessa, 14 dopo 20300130100200; la pagina
-- chiede blocchi da 100, quindi da 1,4 a 2,4 s a blocco. Tre cause, tutte ripetute per ogni commessa:
--  - il quadro delle uscite, una query di venti tabelle, preparato da capo a ogni chiamata;
--  - il ramo commerciale chiesto due volte (1,3 ms l'una) con la stessa risposta per tutta l'azienda;
--  - il permesso sulla commessa chiesto due volte (1,5 ms l'una).
-- Qui il quadro si legge una volta per blocco, il ramo si chiede una volta, il permesso una volta a commessa.
-- In sola lettura sui dati veri: 100 commesse da 2.049 a 381 ms e, dove le voci sono 943, da 2.577 a 221 ms.
-- Stesse righe, stessi importi, stessi rifiuti. private.office_quadro_uscite_raw, il quadro di una commessa sola, non cambia:
-- le due formule devono restare uguali e scripts/fixtures/commesse-costi-insieme.sql le confronta voce per voce.
set local lock_timeout='3s';
set local statement_timeout='60s';

-- La lettura a blocchi è la copia di queste definizioni: se nel frattempo una è cambiata ci si ferma, invece di
-- pubblicare due conti diversi.
do $impronte$
declare r record;
begin
  for r in select * from (values
      ('private.office_quadro_uscite_raw(uuid)',array['ca212f56da2533231c716471938fbef3','d575682106e22bf26abcc158d9acb76e']),
      ('private.commessa_uscite_legacy(uuid)',array['6260d4f350b401a1b0a45ec737755f60']),
      ('private.commessa_uscite_rls(uuid)',array['6260d4f350b401a1b0a45ec737755f60']),
      ('private.commessa_uscite_protette(uuid)',array['80cf7e8d9558c1e682d1f84931cac6d6']),
      ('private.commessa_uscite_legacy_protetta(uuid)',array['a0a9844a56d74441eae6687eb6454568'])) as v(funzione,note)
  loop
    if (select md5(prosrc) from pg_proc where oid=to_regprocedure(r.funzione))=any(r.note) is not true then
      raise exception 'Costi da pagare: % non è la definizione da cui è copiata la lettura a blocchi',r.funzione;
    end if;
  end loop;
end $impronte$;

-- Lo stesso indice di 20300130100200: qui serve comunque, per trovare i costi ripartiti senza scorrere tutti gli altri.
create index if not exists company_costs_ripartiti_idx on public.company_costs (company_id)
  where jsonb_typeof(allocations)='array' and allocations<>'[]'::jsonb;

-- Come private.commessa_costi_metadati, per più commesse: identità, azienda e aliquota delle sole commesse che chi chiama
-- può leggere. La domanda resta private.commessa_costi_lettura_ammessa, una volta per commessa.
create or replace function private.commesse_costi_metadati(p_company uuid,p_ids uuid[])
returns table(id uuid,company_id uuid,iva numeric)
language sql stable security definer rows 100 set search_path='' as $f$
 select o.id,o.company_id,coalesce(o.vat_rate,22)::numeric
 from public.orders o
 where o.id=any(p_ids) and o.company_id=p_company and o.deleted_at is null
   and private.commessa_costi_lettura_ammessa(o.company_id,o.id);
$f$;
revoke all on function private.commesse_costi_metadati(uuid,uuid[]) from public,anon,authenticated,service_role;
grant execute on function private.commesse_costi_metadati(uuid,uuid[]) to authenticated;

-- Le uscite di private.office_quadro_uscite_raw con la commessa come chiave in più. Legge coi permessi di chi chiama.
-- I filtri «= any(...)» ripetono una condizione già scritta nella join: con le regole di accesso attive tengono la lettura
-- sull'indice, altrimenti le regole girerebbero sulle righe di tutte le aziende.
create or replace function private.commesse_uscite_insieme(p_company uuid,p_ids uuid[])
returns table(order_id uuid,quadro jsonb)
language sql stable rows 100 set search_path='public' as $f$
WITH o AS MATERIALIZED (
  SELECT m.id, m.company_id, m.iva, coalesce((private.office_order_rights(m.id)->>'costs')::boolean, false) AS vede_costi
    FROM private.commesse_costi_metadati(p_company, p_ids) m
),
oggi AS (SELECT (now() AT TIME ZONE 'Europe/Rome')::date AS d),
-- Il costo è della commessa, oppure è ripartito anche su di lei: ogni caso col suo indice, e ogni costo letto una volta
-- sola, perché con le regole di accesso attive è la riga a costare (un millesimo di secondo l'una), non la ricerca.
letti AS MATERIALIZED (
  SELECT x.* FROM public.company_costs x
   WHERE x.order_id = ANY (p_ids) AND x.company_id = p_company AND x.annullato_il IS NULL
  UNION ALL
  SELECT x.* FROM public.company_costs x
   WHERE x.company_id = p_company AND x.annullato_il IS NULL
     AND jsonb_typeof(x.allocations) = 'array' AND x.allocations <> '[]'::jsonb
     AND (x.order_id = ANY (p_ids)) IS NOT TRUE
),
legate AS MATERIALIZED (
  SELECT o.id AS commessa, x.id AS costo FROM letti x JOIN o ON o.id = x.order_id
  UNION
  SELECT o.id, x.id
    FROM letti x
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(x.allocations) = 'array' THEN x.allocations ELSE '[]'::jsonb END) a
    JOIN o ON o.id::text = a->>'order_id'
),
contratti AS MATERIALIZED (SELECT k.* FROM public.contratti_subappalto k WHERE k.order_id = ANY (p_ids)),
costi AS MATERIALIZED (
  SELECT l.commessa, c.*,
         CASE
           WHEN jsonb_typeof(c.allocations) = 'array' AND jsonb_array_length(c.allocations) > 0 THEN
             coalesce((SELECT sum(CASE WHEN (a->>'pct') ~ '^[0-9]+(\.[0-9]+)?$' THEN (a->>'pct')::numeric ELSE 0 END)
                         FROM jsonb_array_elements(c.allocations) a
                        WHERE a->>'order_id' = l.commessa::text), 0) / 100
           ELSE 1
         END AS quota
    FROM legate l
    JOIN letti c ON c.id = l.costo
),
-- Fatture, pagamenti e scadenze si leggono costo per costo, ognuno col suo indice, come fa il quadro: raggruppati
-- a parte, senza stime buone, venivano ricalcolati a ogni riga (40 commesse con 925 costi: 8 secondi invece di 1,6).
costi_calc AS (
  SELECT c.commessa, c.id, c.name, c.due_date, c.is_paid, c.paid_date, c.quota, c.senza_fattura, c.allegato_path,
         c.purchase_order_id, c.order_external_team_id, c.supplier_id,
         s.name AS fornitore, s.tipo AS tipo_fornitore, c.category,
         po.oda_number,
         et.name AS ditta,
         f.numeri AS fatture, f.totale AS totale_fatture,
         round(coalesce(f.totale, c.amount * (1 + coalesce(c.vat_rate, 0) / 100)), 2) AS totale,
         coalesce(pn.pagato, 0) AS pagato_pn,
         (SELECT min(r.scadenza) FROM public.rate_fornitori r
           WHERE r.company_cost_id = c.id AND r.stato = 'da_pagare') AS prossima_rata,
         (SELECT min(d.due_date) FROM public.scadenze d
           WHERE d.cost_id = c.id AND d.direction = 'uscita' AND d.status IN ('da_pagare', 'parziale')) AS prossima_scadenza
    FROM costi c
    LEFT JOIN public.suppliers s ON s.id = c.supplier_id
    LEFT JOIN public.purchase_orders po ON po.id = c.purchase_order_id
    LEFT JOIN public.order_external_teams oet ON oet.id = c.order_external_team_id
    LEFT JOIN public.external_teams et ON et.id = oet.external_team_id
    LEFT JOIN LATERAL (
      SELECT string_agg(coalesce(fr.numero_fattura, 's/n'), ', ' ORDER BY fr.data_fattura, fr.id) AS numeri,
             CASE WHEN count(*) > 0 THEN
               sum(CASE WHEN fr.tipo_documento IN ('TD04', 'TD08', 'passive_credit_note') THEN -abs(fr.totale_documento) ELSE fr.totale_documento END) - public.costo_stornato_da_note(c.id)
             END AS totale
        FROM public.fatture_ricevute fr
       WHERE fr.company_cost_id = c.id AND fr.company_id = c.company_id
         AND coalesce(fr.stato, '') NOT IN ('annullata', 'scartata', 'rifiutata')
    ) f ON true
    LEFT JOIN LATERAL (
      SELECT sum(CASE WHEN p.direction = 'uscita' THEN p.amount ELSE -p.amount END) AS pagato
        FROM (SELECT x.id FROM public.prima_nota_entries x WHERE x.cost_id = c.id
              UNION
              SELECT x.id FROM public.scadenze d JOIN public.prima_nota_entries x ON x.scadenza_id = d.id
               WHERE d.cost_id = c.id) mosse
        JOIN public.prima_nota_entries p ON p.id = mosse.id
       WHERE p.company_id = c.company_id
    ) pn ON true
   WHERE c.quota > 0
     AND NOT EXISTS (SELECT 1 FROM public.fatture_ricevute frs
                      JOIN contratti ks ON ks.id = frs.contratto_subappalto_id
                     WHERE frs.company_cost_id = c.id AND ks.order_id = c.commessa and frs.company_id=c.company_id and ks.company_id=c.company_id
      and coalesce(frs.stato,'') not in ('annullata','scartata','rifiutata')
                       AND (frs.sal_subappaltatore_id IS NOT NULL
                            OR EXISTS (SELECT 1 FROM public.sal_subappaltatori sx WHERE sx.contratto_id = ks.id)))
),
uscite_costi AS MATERIALIZED (
  SELECT
    c.commessa,
    'costo:' || c.id AS chiave,
    CASE
      WHEN c.order_external_team_id IS NOT NULL OR c.tipo_fornitore = 'subappalto' THEN 'subappalti'
      WHEN c.tipo_fornitore = 'professionisti' THEN 'professionisti'
      WHEN c.tipo_fornitore IN ('noli_servizi', 'mezzi') THEN 'noleggi'
      WHEN c.tipo_fornitore IS NULL AND c.purchase_order_id IS NULL AND lower(c.category) = 'subappalti' THEN 'subappalti'
      WHEN c.tipo_fornitore IS NULL AND c.purchase_order_id IS NULL AND lower(c.category) IN ('consulenze_professionali', 'progettazione', 'direzione lavori') THEN 'professionisti'
      WHEN c.tipo_fornitore IS NULL AND c.purchase_order_id IS NULL AND lower(c.category) ~ 'nolegg|noli|nolo' THEN 'noleggi'
      WHEN c.tipo_fornitore = 'materiali' OR c.purchase_order_id IS NOT NULL THEN 'materiali'
      WHEN c.supplier_id IS NOT NULL AND c.tipo_fornitore IS NULL AND NOT c.senza_fattura THEN 'materiali'
      ELSE 'extra'
    END AS categoria,
    coalesce(c.fornitore, c.ditta) AS controparte,
    c.name AS descrizione,
    CASE WHEN c.oda_number IS NOT NULL THEN 'OdA ' || c.oda_number END AS riferimento,
    round(c.totale * c.quota, 2) AS importo,
    c.fatture,
    c.senza_fattura,
    c.allegato_path IS NOT NULL AS ha_ricevuta,
    round(least(c.totale, CASE WHEN c.is_paid AND c.pagato_pn = 0 THEN c.totale ELSE c.pagato_pn END) * c.quota, 2) AS pagato,
    CASE WHEN c.is_paid AND c.pagato_pn = 0 THEN c.paid_date END AS pagato_il,
    coalesce(c.prossima_rata, c.prossima_scadenza, c.due_date) AS scadenza,
    c.quota < 1 AS ripartito,
    round(c.quota * 100, 2) AS quota_pct,
    'costo' AS origine_tipo, c.id AS origine_id
  FROM costi_calc c
),
uscite_oda AS (
  SELECT o.id AS commessa, 'oda:' || po.id AS chiave, 'materiali' AS categoria, s.name AS controparte,
         'Ordine d''acquisto' AS descrizione, 'OdA ' || po.oda_number AS riferimento,
         round(coalesce(po.total, po.subtotal * 1.22, 0), 2) AS importo,
         NULL::text AS fatture, false AS senza_fattura, false AS ha_ricevuta,
         0::numeric AS pagato, NULL::date AS pagato_il,
         po.expected_delivery_date::date AS scadenza,
         false AS ripartito, 100::numeric AS quota_pct,
         'oda' AS origine_tipo, po.id AS origine_id
    FROM public.purchase_orders po
    JOIN o ON o.id = po.order_id AND o.company_id = po.company_id
    LEFT JOIN public.suppliers s ON s.id = po.supplier_id
   WHERE po.order_id = ANY (p_ids)
     AND coalesce(po.status, '') NOT IN ('bozza', 'annullato', 'cancelled', 'draft')
     AND NOT EXISTS (SELECT 1 FROM public.company_costs cc WHERE cc.purchase_order_id = po.id)
     AND NOT EXISTS (SELECT 1 FROM public.fatture_ricevute fr WHERE fr.purchase_order_id = po.id)
),
sal_sub AS MATERIALIZED (
  SELECT ss.*,
         CASE WHEN ss.stato = 'pagato' THEN greatest(coalesce(ss.pagato_registrato, 0), coalesce(ss.importo_netto, 0))
              ELSE coalesce(ss.pagato_registrato, 0) END AS pagato
    FROM public.sal_subappaltatori ss
    JOIN o ON o.id = ss.order_id AND o.company_id = ss.company_id
   WHERE ss.order_id = ANY (p_ids) AND ss.company_id = p_company AND ss.stato IN ('verificato','pagato')
),
-- private.ce_incarichi_sal lavora su una commessa e risponde solo dove c'è un SAL verificato o pagato: si chiede solo lì.
legami_ce AS MATERIALIZED (
  SELECT con_sal.order_id AS commessa, l.incarico, l.contratto
    FROM (SELECT DISTINCT ss.order_id FROM sal_sub ss) con_sal
    CROSS JOIN LATERAL private.ce_incarichi_sal(con_sal.order_id) l
),
coperto_ce AS MATERIALIZED (
  SELECT l.commessa, l.contratto, sum(c.amount) netto, sum(u.importo) lordo, sum(u.pagato) pagato
    FROM legami_ce l
    JOIN costi c ON c.commessa = l.commessa AND c.order_external_team_id = l.incarico AND c.purchase_order_id IS NULL AND c.quota = 1
    JOIN uscite_costi u ON u.commessa = c.commessa AND u.origine_id = c.id
    JOIN LATERAL (
      SELECT sum(CASE WHEN f.tipo_documento IN ('TD04','TD08','passive_credit_note')
                      THEN -abs(f.imponibile_totale) ELSE f.imponibile_totale END) AS netto
        FROM public.fatture_ricevute f
       WHERE f.company_cost_id = c.id AND f.company_id = c.company_id
         AND f.contratto_subappalto_id IS NULL AND f.sal_subappaltatore_id IS NULL
         AND coalesce(f.stato,'') NOT IN ('annullata','scartata','rifiutata')
    ) doc ON doc.netto = c.amount
   GROUP BY l.commessa, l.contratto
),
uscite_sub_base AS (
  SELECT g.commessa,
         'sub:' || coalesce(k.id::text, 'senza:' || sub.id::text) AS chiave,
         'subappalti' AS categoria,
         sub.ragione_sociale AS controparte,
         coalesce(k.descrizione_lavori, 'SAL senza contratto') AS descrizione,
         CASE WHEN k.numero_contratto IS NOT NULL THEN 'Contratto ' || k.numero_contratto END AS riferimento,
         coalesce(sum(ss.importo_netto), 0) AS importo,
         CASE WHEN count(ss.id) > 0 THEN count(ss.id) || ' SAL' END AS fatture,
         false AS senza_fattura, false AS ha_ricevuta,
         coalesce(sum(ss.pagato), 0) AS pagato,
         NULL::date AS pagato_il,
         min(ss.data_emissione) FILTER (WHERE ss.stato <> 'pagato') AS scadenza,
         false AS ripartito, 100::numeric AS quota_pct,
         'subappalto' AS origine_tipo, coalesce(k.id, sub.id) AS origine_id,
         k.importo_contrattuale + coalesce(k.oneri_sicurezza, 0) AS contratto,
         coalesce(sum(ss.importo_lordo), 0) AS maturato_lordo,
         coalesce(sum(ss.ritenuta_importo), 0) AS ritenute,
         sub.campo_subappaltatore_id AS campo_id
    FROM (SELECT ss.order_id AS commessa, ss.contratto_id, ss.subappaltatore_id FROM sal_sub ss
          UNION
          SELECT o.id, k.id, k.subappaltatore_id FROM contratti k JOIN o ON o.id = k.order_id
           WHERE coalesce(k.stato, '') NOT IN ('annullato', 'bozza')) g
    LEFT JOIN public.contratti_subappalto k ON k.id = g.contratto_id
    LEFT JOIN public.subappaltatori_sicurezza sub ON sub.id = coalesce(k.subappaltatore_id, g.subappaltatore_id)
    LEFT JOIN sal_sub ss ON ss.order_id = g.commessa
                        AND ((ss.contratto_id = g.contratto_id)
                         OR (g.contratto_id IS NULL AND ss.contratto_id IS NULL AND ss.subappaltatore_id = g.subappaltatore_id))
   GROUP BY g.commessa, k.id, sub.id, sub.ragione_sociale, k.descrizione_lavori, k.numero_contratto, k.importo_contrattuale, k.oneri_sicurezza, sub.campo_subappaltatore_id
),
uscite_sub AS (
  SELECT b.*, x.iva_pct, x.reverse_charge
    FROM uscite_sub_base b
    JOIN o ON o.id = b.commessa
    CROSS JOIN LATERAL (
      SELECT CASE WHEN coalesce(d.vat_rate, 0) > 0 THEN d.vat_rate ELSE o.iva END AS iva_pct,
             NOT (coalesce(d.vat_rate, 0) > 0) AS reverse_charge
        FROM (SELECT (SELECT et.vat_rate FROM public.external_teams et
                       WHERE et.subappaltatore_id = b.campo_id AND et.company_id = o.company_id
                       ORDER BY (coalesce(et.vat_rate, 0) > 0) DESC LIMIT 1) AS vat_rate) d
    ) x
),
uscite_ditte AS (
  SELECT o.id AS commessa, 'ditta:' || oet.id AS chiave, 'subappalti' AS categoria, et.name AS controparte,
         coalesce(nullif(oet.notes, ''), 'Lavoro della ditta') AS descrizione, NULL::text AS riferimento,
         round(coalesce(oet.total_cost, 0), 2) AS importo,
         NULL::text AS fatture, false AS senza_fattura, false AS ha_ricevuta,
         CASE WHEN oet.is_paid THEN round(coalesce(oet.total_cost, 0), 2) ELSE 0 END AS pagato,
         oet.paid_date AS pagato_il, oet.payment_date AS scadenza,
         false AS ripartito, 100::numeric AS quota_pct,
         'ditta' AS origine_tipo, oet.id AS origine_id,
         CASE WHEN coalesce(oet.vat_rate, et.vat_rate, 0) > 0 THEN coalesce(oet.vat_rate, et.vat_rate) ELSE o.iva END AS iva_pct,
         NOT (coalesce(oet.vat_rate, et.vat_rate, 0) > 0) AS reverse_charge,
         CASE WHEN NOT (coalesce(oet.vat_rate, et.vat_rate, 0) > 0) THEN round(coalesce(oet.total_cost, 0) * o.iva / 100, 2) END AS iva_da_versare
    FROM public.order_external_teams oet
    JOIN o ON o.id = oet.order_id
    LEFT JOIN public.external_teams et ON et.id = oet.external_team_id
   WHERE oet.order_id = ANY (p_ids) AND coalesce(oet.total_cost, 0) > 0
     AND NOT EXISTS (SELECT 1 FROM public.company_costs cc WHERE cc.order_external_team_id = oet.id AND cc.company_id=o.company_id AND cc.annullato_il IS NULL)
     AND NOT EXISTS (SELECT 1 FROM legami_ce l WHERE l.commessa = o.id AND l.incarico = oet.id)
     AND NOT EXISTS (SELECT 1 FROM contratti k
                       JOIN public.subappaltatori_sicurezza ks ON ks.id = k.subappaltatore_id
                      WHERE k.order_id = o.id AND coalesce(k.stato, '') NOT IN ('annullato', 'bozza')
                        AND et.subappaltatore_id IS NOT NULL
                        AND (ks.campo_subappaltatore_id = et.subappaltatore_id OR ks.id = et.subappaltatore_id)
                        AND EXISTS (SELECT 1 FROM public.sal_subappaltatori sx WHERE sx.contratto_id = k.id))
),
uscite AS (
  SELECT commessa, chiave, categoria, controparte, descrizione, riferimento, importo, fatture, senza_fattura, ha_ricevuta,
         pagato, pagato_il, scadenza, ripartito, quota_pct, origine_tipo, origine_id,
         NULL::numeric AS contratto, NULL::numeric AS maturato_lordo, NULL::numeric AS ritenute,
         NULL::numeric AS iva_pct, NULL::boolean AS reverse_charge, NULL::numeric AS iva_da_versare
    FROM uscite_costi
  UNION ALL SELECT commessa, chiave, categoria, controparte, descrizione, riferimento, importo, fatture, senza_fattura, ha_ricevuta,
         pagato, pagato_il, scadenza, ripartito, quota_pct, origine_tipo, origine_id, NULL, NULL, NULL, NULL, NULL, NULL FROM uscite_oda
  UNION ALL SELECT commessa, chiave, categoria, controparte, descrizione, riferimento,
         case when assorbito then 0 else round(importo * f, 2) end, fatture, senza_fattura, ha_ricevuta,
         case when assorbito then 0 else round(pagato * f, 2) end, pagato_il, scadenza, ripartito, quota_pct, origine_tipo, origine_id,
         round(contratto * f, 2), round(maturato_lordo * f, 2), round(ritenute * f, 2),
         iva_pct, reverse_charge, iva_da_versare FROM (
           SELECT us.*, (cov.netto=us.importo and us.importo>0 and
             ((cov.pagato=0 and us.pagato=0) or (cov.pagato=cov.lordo and us.pagato=us.importo))) as assorbito,
             CASE WHEN us.reverse_charge THEN 1 ELSE 1 + us.iva_pct / 100 END AS f,
                  CASE WHEN us.reverse_charge THEN round(us.maturato_lordo * us.iva_pct / 100, 2) END AS iva_da_versare
             FROM uscite_sub us left join coperto_ce cov on cov.commessa=us.commessa and cov.contratto=us.origine_id) x where assorbito is not true or contratto>maturato_lordo or ritenute>0
  UNION ALL SELECT commessa, chiave, categoria, controparte, descrizione, riferimento, importo, fatture, senza_fattura, ha_ricevuta,
         pagato, pagato_il, scadenza, ripartito, quota_pct, origine_tipo, origine_id, NULL, NULL, NULL, iva_pct, reverse_charge, iva_da_versare FROM uscite_ditte
),
uscite_stato AS (
  SELECT u.*,
         greatest(u.importo - u.pagato, 0) AS residuo,
         CASE
           WHEN u.origine_tipo = 'oda' THEN 'fattura_da_arrivare'
           WHEN u.importo > 0 AND u.pagato >= u.importo - 0.01 THEN 'pagato'
           WHEN u.scadenza IS NOT NULL AND u.scadenza < (SELECT d FROM oggi) AND u.origine_tipo <> 'subappalto' THEN 'scaduto'
           WHEN u.pagato > 0 THEN 'parziale'
           WHEN u.importo = 0 THEN 'da_maturare'
           ELSE 'da_pagare'
         END AS stato
    FROM uscite u
),
-- Calcolati una volta: uniti alle commesse senza MATERIALIZED si rifarebbero per ogni commessa.
elenchi AS MATERIALIZED (
  SELECT u.commessa, jsonb_agg(to_jsonb(u) - 'commessa' ORDER BY
                        CASE u.stato WHEN 'scaduto' THEN 0 WHEN 'da_pagare' THEN 1 WHEN 'parziale' THEN 1
                                     WHEN 'fattura_da_arrivare' THEN 2 WHEN 'da_maturare' THEN 3 ELSE 4 END,
                        u.scadenza NULLS LAST, u.controparte, u.chiave) AS uscite
    FROM uscite_stato u GROUP BY u.commessa
),
mezzi AS MATERIALIZED (
  SELECT m.order_id AS commessa, jsonb_build_object('costo', m.costo_mezzi_stimato, 'mezzi', m.mezzi_usati, 'giorni', m.giorni_mezzo) AS stima
    FROM public.v_ordine_costi_mezzi_stimati m WHERE m.order_id = ANY (p_ids)
)
-- Rate, incassi e SAL del cliente restano vuoti come nel quadro delle uscite: chi li vuole usa il quadro completo.
SELECT o.id, jsonb_build_object(
  'oggi', (SELECT d FROM oggi),
  'rate', '[]'::jsonb, 'sal_cliente', '[]'::jsonb,
  'incassi_unita', null::jsonb, 'crediti_misura', null::jsonb,
  'uscite', CASE WHEN o.vede_costi THEN coalesce(e.uscite, '[]'::jsonb) ELSE '[]'::jsonb END,
  'mezzi_stimati', CASE WHEN o.vede_costi THEN z.stima END)
  FROM o LEFT JOIN elenchi e ON e.commessa = o.id LEFT JOIN mezzi z ON z.commessa = o.id
$f$;
revoke all on function private.commesse_uscite_insieme(uuid,uuid[]) from public,anon,authenticated,service_role;
grant execute on function private.commesse_uscite_insieme(uuid,uuid[]) to authenticated;

-- Il ramo senza criteri commerciali, con le stesse porte di private.commessa_uscite_legacy_protetta.
create or replace function private.commesse_uscite_insieme_protette(p_company uuid,p_ids uuid[])
returns table(order_id uuid,quadro jsonb) language plpgsql stable security definer rows 100 set search_path='' as $f$
begin
 if auth.uid() is null or public.utente_bloccato() then raise exception 'Commessa non disponibile' using errcode='42501';end if;
 perform private.commercial_rpc_assert_legacy(p_company,p_ids);
 return query select u.order_id,u.quadro from private.commesse_uscite_insieme(p_company,p_ids) u;
end $f$;
revoke all on function private.commesse_uscite_insieme_protette(uuid,uuid[]) from public,anon,authenticated,service_role;
grant execute on function private.commesse_uscite_insieme_protette(uuid,uuid[]) to authenticated;

create or replace function public.commesse_costi_da_pagare(p_company uuid,p_ids uuid[])
returns table(order_id uuid,quadro jsonb) language plpgsql stable set search_path='' as $f$
declare ids uuid[];lette integer;
begin
 if auth.uid() is null or public.utente_bloccato() or public.user_can_access_company(p_company) is not true
   or public.has_permission_for_company(auth.uid(),'can_view_orders',p_company) is not true
   or public.has_permission_for_company(auth.uid(),'can_view_costs',p_company) is not true then
  raise exception 'Costi commesse non disponibili' using errcode='42501';
 end if;
 if cardinality(coalesce(p_ids,'{}'::uuid[]))>100 then raise exception 'Lotto costi troppo grande' using errcode='22023';end if;
 ids:=array(select distinct x from unnest(coalesce(p_ids,'{}'::uuid[])) x where x is not null);
 if cardinality(ids)=0 then return;end if;
 if private.commercial_rpc_restricted(p_company,ids) then
  if coalesce(current_setting('role',true),'')<>'authenticated' or current_user<>'authenticated' then
   raise exception 'Authenticated resource-aware reader required' using errcode='42501';
  end if;
  return query select u.order_id,u.quadro from private.commesse_uscite_insieme(p_company,ids) u;
 else
  return query select u.order_id,u.quadro from private.commesse_uscite_insieme_protette(p_company,ids) u;
 end if;
 -- Una commessa sola che non si può leggere ferma tutto il blocco, come prima: mai un totale con un pezzo in meno.
 get diagnostics lette=row_count;
 if lette<>cardinality(ids) then raise exception 'Commessa non disponibile' using errcode='42501';end if;
end $f$;
revoke all on function public.commesse_costi_da_pagare(uuid,uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.commesse_costi_da_pagare(uuid,uuid[]) to authenticated;

do $lettori$
begin
  if exists(select 1 from private.commessa_importi_lettori_scoperti) then
    raise exception 'Costi da pagare: un lettore degli importi è scoperto e bloccherebbe l''accesso commerciale di tutte le aziende';
  end if;
end $lettori$;
