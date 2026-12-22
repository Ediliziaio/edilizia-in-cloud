-- RITORNO da 20291227110000_ce_resi_prezzo_certo.sql. NON è una migrazione: per usarlo va
-- copiato in un file di migrazione nuovo. Rimette la vista com'era dopo 20291225150000 e
-- riallinea i due lettori. Nessun dato cambia. Rieseguibile.
do $fix$
declare
  percorso text := current_setting('search_path');
  attesa text := current_setting('lock_timeout');
  target regclass := 'private.office_order_economics_base'::regclass;
  api regprocedure;
  lettore regprocedure;
  prima text;
  dopo text;
  blocco text;
  sorgente text;
  chiamata text;
begin
  perform set_config('lock_timeout','3s',true);
  perform set_config('search_path','',true);
  prima := rtrim(pg_get_viewdef(target,true), E' ;\n\r\t');
  if strpos(prima,'ce_voci')=0 then raise notice 'Regola nuova non presente'; end if;
  execute $vista$create or replace view private.office_order_economics_base as
 SELECT o.id,
    o.company_id,
    o.order_code,
    o.description,
    o.total_amount AS preventivo_contratto,
    COALESCE(k.variazioni_approvate, 0::numeric) AS variazioni_approvate,
        CASE
            WHEN o.valorizzazione = 'a_misura'::text AND COALESCE(o.total_amount, 0::numeric) <= 0::numeric THEN COALESCE(( SELECT sum(rr_ricavo.importo) AS sum
               FROM public.appalto_rendiconto_righe rr_ricavo
              WHERE rr_ricavo.order_id = o.id AND rr_ricavo.stato <> 'bozza'::text), 0::numeric)
            ELSE o.total_amount
        END + COALESCE(k.variazioni_approvate, 0::numeric) AS preventivo_totale,
    o.work_start_date,
    o.work_end_date,
    o.created_at,
    COALESCE((c.first_name || ' '::text) || c.last_name, ''::text) AS cliente_nome,
    COALESCE(k.costo_acquisti, 0::numeric) AS costo_acquisti,
    COALESCE(k.costo_errori, 0::numeric) AS costo_errori,
    COALESCE(k.costo_acquisti, 0::numeric) + COALESCE(k.costo_materiali_magazzino, 0::numeric) + COALESCE(k.costo_errori, 0::numeric) + COALESCE(k.costo_manodopera, 0::numeric) + COALESCE(k.costo_provvigioni, 0::numeric) + COALESCE(k.costo_diretto, 0::numeric) + COALESCE(k.costo_rimborsi_km, 0::numeric) AS consuntivo,
        CASE
            WHEN o.valorizzazione = 'a_misura'::text AND COALESCE(o.total_amount, 0::numeric) <= 0::numeric THEN COALESCE(( SELECT sum(rr_ricavo.importo) AS sum
               FROM public.appalto_rendiconto_righe rr_ricavo
              WHERE rr_ricavo.order_id = o.id AND rr_ricavo.stato <> 'bozza'::text), 0::numeric)
            ELSE o.total_amount
        END + COALESCE(k.variazioni_approvate, 0::numeric) - (COALESCE(k.costo_acquisti, 0::numeric) + COALESCE(k.costo_materiali_magazzino, 0::numeric) + COALESCE(k.costo_errori, 0::numeric) + COALESCE(k.costo_manodopera, 0::numeric) + COALESCE(k.costo_provvigioni, 0::numeric) + COALESCE(k.costo_diretto, 0::numeric) + COALESCE(k.costo_rimborsi_km, 0::numeric)) AS margine,
        CASE
            WHEN (
            CASE
                WHEN o.valorizzazione = 'a_misura'::text AND COALESCE(o.total_amount, 0::numeric) <= 0::numeric THEN COALESCE(( SELECT sum(rr_ricavo.importo) AS sum
                   FROM public.appalto_rendiconto_righe rr_ricavo
                  WHERE rr_ricavo.order_id = o.id AND rr_ricavo.stato <> 'bozza'::text), 0::numeric)
                ELSE o.total_amount
            END + COALESCE(k.variazioni_approvate, 0::numeric)) > 0::numeric THEN round((
            CASE
                WHEN o.valorizzazione = 'a_misura'::text AND COALESCE(o.total_amount, 0::numeric) <= 0::numeric THEN COALESCE(( SELECT sum(rr_ricavo.importo) AS sum
                   FROM public.appalto_rendiconto_righe rr_ricavo
                  WHERE rr_ricavo.order_id = o.id AND rr_ricavo.stato <> 'bozza'::text), 0::numeric)
                ELSE o.total_amount
            END + COALESCE(k.variazioni_approvate, 0::numeric) - (COALESCE(k.costo_acquisti, 0::numeric) + COALESCE(k.costo_materiali_magazzino, 0::numeric) + COALESCE(k.costo_errori, 0::numeric) + COALESCE(k.costo_manodopera, 0::numeric) + COALESCE(k.costo_provvigioni, 0::numeric) + COALESCE(k.costo_diretto, 0::numeric) + COALESCE(k.costo_rimborsi_km, 0::numeric))) / (
            CASE
                WHEN o.valorizzazione = 'a_misura'::text AND COALESCE(o.total_amount, 0::numeric) <= 0::numeric THEN COALESCE(( SELECT sum(rr_ricavo.importo) AS sum
                   FROM public.appalto_rendiconto_righe rr_ricavo
                  WHERE rr_ricavo.order_id = o.id AND rr_ricavo.stato <> 'bozza'::text), 0::numeric)
                ELSE o.total_amount
            END + COALESCE(k.variazioni_approvate, 0::numeric)) * 100::numeric, 1)
            ELSE 0::numeric
        END AS margine_perc,
    COALESCE(k.costo_manodopera, 0::numeric) AS costo_manodopera,
    COALESCE(k.costo_provvigioni, 0::numeric) AS costo_provvigioni,
    COALESCE(k.costo_diretto, 0::numeric) AS costo_diretto,
    COALESCE(k.costo_materiali_magazzino, 0::numeric) AS costo_materiali_magazzino,
    COALESCE(k.movimenti_magazzino_senza_costo, 0::bigint) AS movimenti_magazzino_senza_costo,
    COALESCE(o.percentuale_avanzamento::numeric, 0::numeric) AS percentuale_avanzamento,
    COALESCE(k.costo_rimborsi_km, 0::numeric) AS costo_rimborsi_km,
    COALESCE(k.rimborsi_km_da_approvare, 0::numeric) AS rimborsi_km_da_approvare,
    COALESCE(k.numero_rimborsi_da_approvare, 0::bigint) AS numero_rimborsi_km_da_approvare
   FROM public.orders o
     LEFT JOIN public.profiles c ON c.id = o.customer_id
     LEFT JOIN ( SELECT ripartite.order_id,
            sum(ripartite.importo) AS costo_ripartito
           FROM public.company_costs cc_1
             CROSS JOIN LATERAL private.ce_quote_attive(cc_1.amount, cc_1.allocations) ripartite(order_id, importo)
             JOIN public.orders destinazione ON destinazione.id = ripartite.order_id AND destinazione.company_id = cc_1.company_id
          WHERE cc_1.annullato_il IS NULL AND cc_1.purchase_order_id IS NULL AND cc_1.order_external_team_id IS NULL AND jsonb_typeof(cc_1.allocations) = 'array'::text AND cc_1.allocations <> '[]'::jsonb
          GROUP BY ripartite.order_id) rip ON rip.order_id = o.id
     CROSS JOIN LATERAL ( SELECT ( SELECT sum(ov.impatto_economico) AS sum
                   FROM public.ordini_variazione ov
                  WHERE ov.order_id = o.id AND ov.status = 'approvato'::text) AS variazioni_approvate,
            ( SELECT sum(a.importo) AS sum
                   FROM ( SELECT co.importo
                           FROM public.marginalita_costo_oda(o.id) co(order_id, importo)
                        UNION ALL
                         SELECT -
                                CASE
                                    WHEN count(DISTINCT ce_lotti_resi.stock_item_id) > 1 AND bool_and(ce_lotti_resi.certo AND ce_lotti_resi.tornato <= ce_lotti_resi.uscito AND ce_lotti_resi.minimo = ce_lotti_resi.massimo) AND min(ce_lotti_resi.valore_oda) > 0::numeric AND round(sum(ce_lotti_resi.uscito * ce_lotti_resi.minimo), 2) = round(min(ce_lotti_resi.valore_oda), 2) THEN LEAST(min(ce_lotti_resi.valore_oda), sum(ce_lotti_resi.tornato * ce_lotti_resi.minimo))
                                    ELSE min(ce_lotti_resi.valore_oda) * LEAST(1::numeric, sum(ce_lotti_resi.tornato) / NULLIF(GREATEST(sum(ce_lotti_resi.uscito), min(ce_lotti_resi.coperta), sum(ce_lotti_resi.tornato)), 0::numeric))
                                END AS importo
                           FROM ( SELECT wm.order_item_id,
                                    wm.stock_item_id,
                                    wm.lot_number,
                                    cop.coperta,
                                    cop.valore_oda,
                                    sum(
CASE
 WHEN wm.movement_type = 'scarico'::text THEN wm.quantity
 WHEN wm.rientro_commessa AND COALESCE(wm.notes, ''::text) ~~ 'Divisione tra le fasi:%'::text THEN - wm.quantity
 ELSE 0::numeric
END) AS uscito,
                                    sum(
CASE
 WHEN wm.movement_type = 'carico'::text AND wm.rientro_commessa AND COALESCE(wm.notes, ''::text) !~~ 'Divisione tra le fasi:%'::text THEN wm.quantity
 ELSE 0::numeric
END) AS tornato,
                                    min(wm.unit_cost) AS minimo,
                                    max(wm.unit_cost) AS massimo,
                                    bool_and(wm.stock_item_id IS NOT NULL AND NULLIF(btrim(wm.lot_number), ''::text) IS NOT NULL AND COALESCE(wm.unit_cost, 0::numeric) > 0::numeric AND COALESCE(wm.quantity, 0::numeric) > 0::numeric AND NOT COALESCE(wm.costo_provvisorio, false) AND COALESCE(wm.notes, ''::text) !~~ 'Divisione tra le fasi:%'::text) AS certo
                                   FROM public.warehouse_movements wm
                                     JOIN public.oda_copertura_righe(o.id) cop(order_item_id, order_id, coperta, valore_oda) ON cop.order_item_id = wm.order_item_id AND cop.order_id = wm.order_id
                                  WHERE wm.order_id = o.id AND wm.company_id = o.company_id AND (wm.movement_type = 'scarico'::text OR wm.movement_type = 'carico'::text AND wm.rientro_commessa)
                                  GROUP BY wm.order_item_id, wm.stock_item_id, wm.lot_number, cop.coperta, cop.valore_oda) ce_lotti_resi
                          GROUP BY ce_lotti_resi.order_item_id
                         HAVING sum(ce_lotti_resi.tornato) > 0::numeric) a) AS costo_acquisti,
            ( SELECT GREATEST(sum(x.costo), 0::numeric) AS "greatest"
                   FROM ( SELECT u.costo -
                                CASE
                                    WHEN u.netto > 0::numeric AND u.da_oda > 0::numeric THEN LEAST(u.da_oda, u.netto) * u.costo / u.netto
                                    ELSE 0::numeric
                                END AS costo
                           FROM ( SELECT wm.stock_item_id,
                                    sum(
CASE
 WHEN wm.movement_type = 'scarico'::text THEN wm.quantity * COALESCE(wm.unit_cost, 0::numeric)
 WHEN wm.movement_type = 'carico'::text AND wm.rientro_commessa THEN (- wm.quantity) * COALESCE(wm.unit_cost, 0::numeric)
 ELSE 0::numeric
END) AS costo,
                                    sum(
CASE
 WHEN wm.movement_type = 'scarico'::text THEN wm.quantity
 WHEN wm.movement_type = 'carico'::text AND wm.rientro_commessa THEN - wm.quantity
 ELSE 0::numeric
END) AS netto,
                                    sum(
CASE
 WHEN wm.movement_type = 'carico'::text AND NOT COALESCE(wm.rientro_commessa, false) AND wm.order_item_id IS NULL THEN wm.quantity
 ELSE 0::numeric
END) AS da_oda
                                   FROM public.warehouse_movements wm
                                     LEFT JOIN public.oda_copertura_righe(o.id) cov(order_item_id, order_id, coperta, valore_oda) ON cov.order_item_id = wm.order_item_id AND cov.order_id = wm.order_id
                                  WHERE wm.order_id = o.id AND (wm.movement_type = ANY (ARRAY['carico'::text, 'scarico'::text])) AND cov.order_item_id IS NULL
                                  GROUP BY wm.stock_item_id) u) x) AS costo_materiali_magazzino,
            ( SELECT count(*) FILTER (WHERE wm.movement_type = 'scarico'::text AND (COALESCE(wm.unit_cost, 0::numeric) <= 0::numeric OR COALESCE(wm.costo_provvisorio, false) OR private.ddt_ordinario_scarico_con_storno(wm.company_id, wm.stock_item_id, wm.created_at) OR private.ricezione_autonoma_scarico_incerto(wm.company_id, wm.stock_item_id, wm.created_at))) AS count
                   FROM public.warehouse_movements wm
                     LEFT JOIN public.oda_copertura_righe(o.id) cov(order_item_id, order_id, coperta, valore_oda) ON cov.order_item_id = wm.order_item_id AND cov.order_id = wm.order_id
                  WHERE wm.order_id = o.id AND (wm.movement_type = ANY (ARRAY['carico'::text, 'scarico'::text])) AND cov.order_item_id IS NULL) AS movimenti_magazzino_senza_costo,
            ( SELECT sum(oe.amount) AS sum
                   FROM public.order_errors oe
                  WHERE oe.order_id = o.id) AS costo_errori,
            ( SELECT sum(x.total_cost) AS sum
                   FROM ( SELECT oe.total_cost
                           FROM public.order_employees oe
                          WHERE oe.order_id = o.id
                        UNION ALL
                         SELECT ot.total_cost / (1::numeric + COALESCE(ot.vat_rate, 0::numeric) / 100::numeric)
                           FROM public.order_external_teams ot
                          WHERE ot.order_id = o.id) x) AS costo_manodopera,
            ( SELECT sum(GREATEST(GREATEST(osp.commission_amount, 0::numeric) - GREATEST(osp.deduction_amount, 0::numeric), 0::numeric)) AS sum
                   FROM public.order_salespeople osp
                  WHERE osp.order_id = o.id) AS costo_provvigioni,
            ( SELECT COALESCE(( SELECT sum(cc_1.amount) AS sum
                           FROM public.company_costs cc_1
                          WHERE cc_1.order_id = o.id AND cc_1.company_id = o.company_id AND cc_1.annullato_il IS NULL AND cc_1.purchase_order_id IS NULL AND cc_1.order_external_team_id IS NULL AND (cc_1.allocations IS NULL OR jsonb_typeof(cc_1.allocations) <> 'array'::text OR jsonb_array_length(cc_1.allocations) = 0)), 0::numeric) + COALESCE(rip.costo_ripartito, 0::numeric) + COALESCE(private.sal_sub_da_fatturare(o.id), 0::numeric)) AS costo_diretto,
            ( SELECT sum(r.importo) FILTER (WHERE r.stato = ANY (ARRAY['approvato'::text, 'rimborsato'::text])) AS sum
                   FROM public.hr_rimborsi_km r
                  WHERE r.order_id = o.id AND r.stato <> 'annullato'::text) AS costo_rimborsi_km,
            ( SELECT sum(r.importo) FILTER (WHERE r.stato = ANY (ARRAY['da_confermare'::text, 'da_rimborsare'::text])) AS sum
                   FROM public.hr_rimborsi_km r
                  WHERE r.order_id = o.id AND r.stato <> 'annullato'::text) AS rimborsi_km_da_approvare,
            ( SELECT count(*) FILTER (WHERE r.stato = ANY (ARRAY['da_confermare'::text, 'da_rimborsare'::text])) AS count
                   FROM public.hr_rimborsi_km r
                  WHERE r.order_id = o.id AND r.stato <> 'annullato'::text) AS numero_rimborsi_da_approvare
         OFFSET 0) k
  WHERE NOT public.e_solo_campo()$vista$;
  -- Riprendere la forma canonica salvata da PostgreSQL, inclusi cast e alias.
  dopo := rtrim(pg_get_viewdef(target,true), E' ;\n\r\t');
  foreach lettore in array array['public.oda_copertura_righe(uuid)'::regprocedure,
                                 'public.marginalita_costo_oda(uuid)'::regprocedure]
  loop
    select 'public.' || proname || '(o.id)' into strict chiamata from pg_proc where oid=lettore;
    if strpos(prima,chiamata)=0 or strpos(dopo,chiamata)=0 then raise exception 'Lettore mancante %',lettore; end if;
    blocco := format('private.commercial_raw_rpc_%s(o.id)',lettore::oid);
    prima := replace(prima,chiamata,blocco);
    dopo := replace(dopo,chiamata,blocco);
  end loop;
  -- Non cambiare i controlli esterni alla query né accettare lettori divergenti.
  foreach api in array array['private.office_order_economics_projection()'::regprocedure,
                             'public.ordine_margine_valuta(uuid,text)'::regprocedure]
  loop
    select prosrc into strict sorgente from pg_proc where oid=api;
    if strpos(sorgente,dopo)>0 then continue; end if;
    if strpos(sorgente,prima)=0 then raise exception 'Definizione inattesa in %',api; end if;
    execute replace(pg_get_functiondef(api),sorgente,replace(sorgente,prima,dopo));
    if strpos((select prosrc from pg_proc where oid=api),dopo)=0 then raise exception 'Lettore non aggiornato %',api; end if;
  end loop;
  perform set_config('search_path',percorso,true);
  perform set_config('lock_timeout',attesa,true);
end
$fix$;
