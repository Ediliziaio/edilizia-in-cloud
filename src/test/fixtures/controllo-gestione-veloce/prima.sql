-- Le funzioni com'erano prima di 20300122190000_controllo_gestione_veloce, nello schema «prima».
-- Solo per i test: le versioni nuove devono restituire le stesse righe. Non è una migrazione, e non si aggiorna.
-- Le copie dietro il controllo commerciale hanno un numero diverso in ogni database: qui 7001 (marginalità) e 7002
-- (costo degli ordini d'acquisto).
create schema if not exists prima;

CREATE OR REPLACE FUNCTION prima.cg_debiti_fornitori_al(p_company uuid, p_rif date)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH compensazioni AS (
    SELECT a.costo_id,sum(a.importo) importo FROM private.anticipi_compensazioni_al($1,$2) a GROUP BY a.costo_id
  ), costi AS (
    SELECT c.id, c.is_paid, c.paid_date,
      coalesce(c.mese_competenza,c.documento_data,f.data,c.due_date,c.created_at::date) data,
      greatest(coalesce(f.lordo,c.amount*(1+coalesce(c.vat_rate,0)/100))-public.costo_stornato_da_note(c.id),0) lordo,
      coalesce(p.versato,0)+coalesce(b.versato,0)+coalesce(a.importo,0) versato,
      coalesce(p.numero,0)+coalesce(b.numero,0) fonti_pagamento
    FROM public.company_costs c
    LEFT JOIN LATERAL (
      SELECT sum(CASE WHEN f.tipo_documento IN ('TD04','TD08','passive_credit_note')
        THEN -abs(coalesce(f.netto_a_pagare,f.totale_documento)) ELSE coalesce(f.netto_a_pagare,f.totale_documento) END) lordo,
        count(*) numero,min(f.data_fattura) data
      FROM public.fatture_ricevute f WHERE f.company_cost_id=c.id AND f.company_id=c.company_id
        AND coalesce(f.stato,'') NOT IN ('annullata','scartata','rifiutata')
    ) f ON true
    LEFT JOIN LATERAL (
      SELECT sum(CASE WHEN n.direction='uscita' THEN n.amount ELSE -n.amount END) versato,count(*) numero
      FROM public.prima_nota_entries n WHERE n.company_id=c.company_id AND n.entry_date<=$2
        AND (n.cost_id=c.id OR n.scadenza_id IN(SELECT s.id FROM public.scadenze s WHERE s.company_id=c.company_id AND s.cost_id=c.id))
    ) p ON true
    LEFT JOIN LATERAL (
      SELECT sum(abs(coalesce(t.amount_eur,t.amount))) versato,count(*) numero
      FROM public.bank_transactions t WHERE t.company_id=c.company_id AND t.linked_cost_id=c.id
        AND t.transaction_type='debit' AND coalesce(t.status,'booked')='booked'
        AND coalesce(t.value_date,t.booking_date)<=$2
        AND NOT EXISTS(SELECT 1 FROM public.prima_nota_entries n WHERE n.company_id=c.company_id AND n.bank_transaction_id=t.id)
    ) b ON true
    LEFT JOIN compensazioni a ON a.costo_id=c.id
    WHERE c.company_id=$1 AND c.amount IS NOT NULL AND (c.annullato_il IS NULL OR c.annullato_il::date>$2)
      AND (f.numero>0 OR c.supplier_id IS NOT NULL)
  )
  SELECT coalesce((
    SELECT sum(CASE WHEN c.fonti_pagamento=0 AND c.versato=0 AND c.is_paid AND c.paid_date<=$2 THEN 0
      ELSE greatest(c.lordo-c.versato,0) END)
    FROM costi c WHERE c.data<=$2
  ),0) + coalesce((
    SELECT sum(greatest(s.amount-CASE WHEN s.paid_date>$2 THEN 0
      WHEN s.status='pagata' THEN s.amount ELSE coalesce(s.paid_amount,0) END,0))
    FROM public.scadenze s WHERE s.company_id=$1 AND s.direction='uscita' AND NOT coalesce(s.is_previsionale,false)
      AND s.status NOT IN ('annullata','cancelled') AND s.invoice_id IS NULL
      AND NOT EXISTS(SELECT 1 FROM costi c WHERE c.id=s.cost_id)
      AND (s.due_date<=$2 OR s.created_at::date<=$2)
      AND (s.tipo='pagamento_fornitore' OR (s.tipo='costo_aziendale' AND s.due_date<=$2))
  ),0)
$function$;

CREATE OR REPLACE FUNCTION prima.cg_personale_da_cedolini(p_company uuid, p_anno integer, p_da integer, p_al integer)
 RETURNS TABLE(mese integer, importo numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with buste as (
   select c.mese::int m, sum(coalesce(c.lordo,0)+coalesce(c.contributi_datore,0)) base,
    sum(round(coalesce(c.lordo,0)/13.5,2)) tfr
   from public.cedolini c
   where c.company_id=$1 and c.anno=$2 and c.mese between $3 and $4 and c.stato in ('emesso','pagato')
   group by 1 having sum(coalesce(c.lordo,0)+coalesce(c.contributi_datore,0))>0
  ), nota as (
   -- Chi legge coi soli propri permessi vede la prima nota solo se può leggere la contabilità.
   select p.* from private.cg_personale_prima_nota($1,$2,$3,$4) p
   where current_user<>'authenticated' or public.contabilita_puo_leggere($1)
  )
  select coalesce(b.m,n.mese),
   case when n.sostituisce then n.importo + case when n.con_tfr then 0 else coalesce(b.tfr,0) end
        else b.base+b.tfr+coalesce(n.importo,0) end
   + private.cg_tfr_rivalutazione_mesi($1,$2,coalesce(b.m,n.mese),coalesce(b.m,n.mese))
  from buste b full join nota n on n.mese=b.m
  where b.m is not null or n.sostituisce
$function$;

CREATE OR REPLACE FUNCTION prima.cg_tfr_mesi_cedolini(p_company uuid, p_anno integer, p_mese integer)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select count(distinct c.mese)::integer from public.cedolini c
   where c.company_id = p_company and c.anno = p_anno and c.mese <= p_mese
     and c.stato in ('emesso', 'pagato')
$function$;

CREATE OR REPLACE FUNCTION prima.cg_tfr_rivalutazione_anni(p_company uuid, p_fino_anno integer)
 RETURNS TABLE(anno integer, fondo_inizio numeric, coefficiente_pct numeric, stimato boolean, rivalutazione numeric, imposta numeric, fondo_fine numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_base integer;
  v_fondo numeric := 0;
  v_liq numeric;
  v_acc numeric;
  v_ced boolean;
  y integer;
begin
  select pn.esercizio, coalesce(pn.fondo_tfr, 0) into v_base, v_fondo
    from public.patrimonio_netto pn
   where pn.company_id = p_company and pn.esercizio <= p_fino_anno
   order by pn.esercizio desc limit 1;
  v_base := coalesce(v_base, p_fino_anno);
  v_fondo := coalesce(v_fondo, 0);

  for y in greatest(v_base, p_fino_anno - 10) .. p_fino_anno loop
    select coalesce(sum(m.importo), 0) into v_liq
      from public.cg_tfr_movimenti m
     where m.company_id = p_company and m.annullato_il is null
       and m.data >= make_date(y, 1, 1) and m.data <= make_date(y, 12, 31);

    select coalesce(sum(round(coalesce(c.lordo, 0) / 13.5, 2)), 0), count(*) > 0 into v_acc, v_ced
      from public.cedolini c
      left join public.cg_tfr_destinazioni d on d.employee_id = c.employee_id and d.company_id = p_company
                                            and d.destinazione <> 'azienda'
     where c.company_id = p_company and c.anno = y and c.stato in ('emesso', 'pagato')
       and (d.employee_id is null or make_date(c.anno, c.mese, 1) < date_trunc('month', d.dal)::date);
    -- Anche chi versa tutto ai fondi ha cedolini: l'anno conta se ce n'è almeno uno.
    v_ced := v_ced or exists (select 1 from public.cedolini c
                               where c.company_id = p_company and c.anno = y and c.stato in ('emesso', 'pagato'));

    anno := y;
    fondo_inizio := v_fondo;
    select k.coefficiente_pct, k.stimato into coefficiente_pct, stimato from private.cg_tfr_coefficiente_anno(y) k;
    rivalutazione := case when v_ced then round(greatest(v_fondo - v_liq, 0) * coefficiente_pct / 100, 2) else 0 end;
    imposta := round(rivalutazione * 0.17, 2);
    fondo_fine := v_fondo + v_acc + rivalutazione - imposta - v_liq;
    return next;
    v_fondo := fondo_fine;
  end loop;
end $function$;

CREATE OR REPLACE FUNCTION prima.cg_tfr_movimenti_al(p_company uuid, p_dal_anno integer, p_rif date)
 RETURNS TABLE(liquidato numeric, maturato_fondi numeric, da_versare numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with fondi as (
    select round(coalesce(c.lordo, 0) / 13.5, 2) as quota, d.destinazione,
           make_date(c.anno, c.mese, 1) as mese
      from public.cedolini c
      join public.cg_tfr_destinazioni d on d.employee_id = c.employee_id and d.company_id = p_company
                                     and d.destinazione <> 'azienda'
     where c.company_id = p_company
       and c.stato in ('emesso', 'pagato')
       and make_date(c.anno, c.mese, 1) <= p_rif
       and make_date(c.anno, c.mese, 1) >= date_trunc('month', d.dal)::date
  )
  select
    coalesce((select sum(m.importo) from public.cg_tfr_movimenti m
               where m.company_id = p_company and m.annullato_il is null
                 and m.data >= make_date(p_dal_anno, 1, 1) and m.data <= p_rif), 0),
    coalesce((select sum(f.quota) from fondi f where f.mese >= make_date(p_dal_anno, 1, 1)), 0),
    -- Ancora da versare alla data: Tesoreria INPS il 16 del mese dopo, fondi pensione
    -- il 16 del mese dopo la fine del trimestre.
    coalesce((select sum(f.quota) from fondi f
               where case when f.destinazione = 'tesoreria_inps'
                          then (f.mese + interval '1 month' + interval '15 days')::date
                          else (date_trunc('quarter', f.mese) + interval '3 months' + interval '15 days')::date
                     end > p_rif), 0)
$function$;

CREATE OR REPLACE FUNCTION prima.ricezione_iva_il(p_sdi timestamp with time zone, p_dichiarata date)
 RETURNS timestamp with time zone
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select coalesce(p_sdi, p_dichiarata::timestamp at time zone 'Europe/Rome');
$function$;

CREATE OR REPLACE FUNCTION prima.iva_competenza_il(p_data_fattura date, p_salvata date)
 RETURNS date
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT coalesce(p_salvata, p_data_fattura);
$function$;

CREATE OR REPLACE FUNCTION prima.iva_registrazione_il(p_salvata date, p_protocollo date, p_ricevuta_il timestamp with time zone, p_data_fattura date)
 RETURNS date
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT coalesce(p_salvata, p_protocollo,
                  (p_ricevuta_il AT TIME ZONE 'Europe/Rome')::date, p_data_fattura);
$function$;

CREATE OR REPLACE FUNCTION prima.iva_ha_riepilogo(p jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_typeof(p) = 'array' and jsonb_array_length(p) > 0, false);
$function$;

CREATE OR REPLACE FUNCTION prima.iva_ricevuta_e_integrazione(p_tipo text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select upper(coalesce(p_tipo, '')) in ('TD16', 'TD17', 'TD18', 'TD19', 'SELF_INVOICE');
$function$;

CREATE OR REPLACE FUNCTION prima.iva_imposta_versata_dal_cessionario(p_esigibilita text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  -- «S» nel tracciato della fattura elettronica è la scissione dei pagamenti:
  -- l'imposta la versa il cessionario (art. 17-ter DPR 633/72; DM 23/1/2015 art. 1
  -- c. 2 e art. 4 c. 1), quindi non concorre all'imposta dovuta da noi nel periodo.
  -- «I» (immediata) e «D» (differita) restano nostre: la «D» entra nel VP4 quando
  -- l'imposta diventa esigibile, non è esclusa.
  SELECT upper(btrim(coalesce(p_esigibilita, ''))) = 'S';
$function$;

CREATE OR REPLACE FUNCTION prima.iva_detrazione_scadenza(p_anno_diritto integer)
 RETURNS date
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT CASE WHEN p_anno_diritto IS NULL THEN NULL ELSE make_date(p_anno_diritto + 3, 4, 30) END;
$function$;

CREATE OR REPLACE FUNCTION prima.data_detrazione_iva(p_competenza date, p_ricevuta_il timestamp with time zone, p_registrata_il date)
 RETURNS date
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  WITH d AS (
    SELECT p_competenza AS comp,
           greatest((p_ricevuta_il AT TIME ZONE 'Europe/Rome')::date, p_registrata_il) AS quando
  )
  SELECT CASE
    WHEN comp IS NULL THEN NULL
    WHEN quando IS NULL THEN comp
    WHEN quando <= (date_trunc('month', comp) + interval '1 month' - interval '1 day')::date THEN comp
    WHEN date_trunc('month', quando) = date_trunc('month', comp) + interval '1 month'
         AND extract(day from quando) <= 15
         AND extract(year from quando) = extract(year from comp)
      THEN comp
    ELSE quando
  END FROM d;
$function$;

CREATE OR REPLACE FUNCTION prima.office_order_rights(p_order uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select case when public.utente_e_cliente_esterno()
 then jsonb_build_object('amounts',true,'payments',true,'costs',false,'margins',false,'personal',false)
 else coalesce(private.office_company_rights(o.company_id),'{}'::jsonb) end
 from public.orders o where o.id=p_order and private.office_visible_order(o.id)
$function$;

CREATE OR REPLACE FUNCTION prima.ce_incarichi_sal(p_ordine uuid)
 RETURNS TABLE(incarico uuid, contratto uuid, netto numeric, storico boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with candidati as (
    select t.id incarico, k.id contratto,
      t.netto,
      t.ce_contratto_id is null storico, count(*) over(partition by t.id) quanti
    from public.orders o
    join private.ce_incarichi_importi(p_ordine) t on t.order_id=o.id
    join public.external_teams e on e.id=t.external_team_id and e.company_id=o.company_id
    join public.subappaltatori_sicurezza x on x.company_id=o.company_id and x.order_id=o.id
      and x.campo_subappaltatore_id=e.subappaltatore_id
    join public.contratti_subappalto k on k.order_id=o.id and k.company_id=o.company_id
      and k.subappaltatore_id=x.id and k.stato <> 'annullato'
    where o.id=p_ordine and (
      t.ce_contratto_id=k.id or (
        t.ce_contratto_id is null and o.company_id='d2000000-0000-4000-a000-000000000002'
        and (t.notes like '[DEMO HISTORY %] Maturato sul SAL, preventivo distinto.'
          or t.notes like '[DEMO 5.5M %] Consuntivo subappalto; SAL e contratto non aggiungono un secondo costo.'
          or t.notes='[DEMO CFO 2026-09 v1] Quota contratto '||o.order_code||' · non sommare nuovamente i SAL.'
          -- scripts/demo-integrated.mjs deriva il contratto dalla coppia
          -- commessa/squadra e il SAL dal contratto. Verifica gli UUID
          -- originali, entrambi i marcatori e il netto del gruppo (sotto).
          or (k.note='[DEMO INTEGRATA 2026-10 v1] Quota economica già nelle assegnazioni; non duplicare il costo.'
            and k.id=overlay(overlay(left(encode(sha256(convert_to(
                '[DEMO INTEGRATA 2026-10 v1]:contract-'||o.id::text||'-'||t.external_team_id::text,'UTF8')), 'hex'),32)
                placing '4' from 13 for 1) placing 'a' from 17 for 1)::uuid
            and exists (
              select from public.sal_subappaltatori s
              where s.company_id=k.company_id and s.order_id=k.order_id
                and s.contratto_id=k.id and s.subappaltatore_id=k.subappaltatore_id
                and s.numero_sal=1 and s.stato in ('verificato','pagato')
                and s.note='[DEMO INTEGRATA 2026-10 v1] SAL di liquidazione, non secondo costo.'
                and s.id=overlay(overlay(left(encode(sha256(convert_to(
                '[DEMO INTEGRATA 2026-10 v1]:sub-sal-'||k.id::text,'UTF8')), 'hex'),32)
                placing '4' from 13 for 1) placing 'a' from 17 for 1)::uuid
            )
            and not exists (
              select from public.sal_subappaltatori extra
              where extra.company_id=k.company_id and extra.order_id=k.order_id
                and extra.contratto_id=k.id and extra.numero_sal is distinct from 1
                and extra.stato in ('verificato','pagato')
            )
          ))
      )
    )
  ), legami as (
    select c.*, sum(c.netto) over(partition by c.contratto) totale
    from candidati c where c.quanti=1
  )
  select l.incarico,l.contratto,l.netto,l.storico from legami l
  where exists(select 1 from public.sal_subappaltatori s
    join public.orders o on o.company_id=s.company_id and o.id=s.order_id
    where s.order_id=p_ordine and s.contratto_id=l.contratto and s.stato in ('verificato','pagato'))
    and (not l.storico or round(l.totale,2)=(
    select sum(s.importo_lordo) from public.sal_subappaltatori s
    join public.orders o on o.company_id=s.company_id and o.id=s.order_id
    where s.order_id=p_ordine and s.contratto_id=l.contratto and s.stato in ('verificato','pagato')
  ))
$function$;

CREATE OR REPLACE FUNCTION prima.commercial_storage_source_table(p_type text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 SELECT CASE p_type WHEN 'quote' THEN 'quotes' WHEN 'order' THEN 'orders' WHEN 'opportunity' THEN 'marketing_opportunities' WHEN 'contact' THEN 'marketing_contacts' WHEN 'survey' THEN 'surveys' WHEN 'signature_request' THEN 'signature_requests' WHEN 'order_item' THEN 'order_items' WHEN 'purchase_order' THEN 'purchase_orders' WHEN 'sal' THEN 'appalto_sal' WHEN 'personal_upload' THEN 'profiles' WHEN 'company_catalog' THEN 'companies' ELSE CASE WHEN p_type=ANY(ARRAY['quotes','orders','marketing_opportunities','marketing_contacts','appointments','surveys','survey_media','tasks','invoices','marketing_documents','signature_requests','order_attachments','order_item_attachments','order_items','purchase_orders','appalto_sal','computo_uploads','document_analysis_results','documento_sessioni','contratti_subappalto','ordini_variazione','fv_progetti','sr_progetti','sr_preventivi','rst_progetti','bgn_progetti','tet_progetti','clm_progetti','ele_progetti','idr_progetti','pav_progetti','pis_progetti','fv_template_pdf','sr_template_pdf','quote_pdf_materials','email_outbox','email_inbox','rapportini','rapportini_lavoro','order_work_reports','preventivo_da_foto_runs','computo_preventivo_drafts']) THEN p_type END END
$function$;

CREATE OR REPLACE FUNCTION prima.commercial_raw_rpc_7001(p_company_id uuid DEFAULT NULL::uuid, p_anno integer DEFAULT NULL::integer, p_status_filter text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_company_id uuid;
  v_result jsonb;
BEGIN
  PERFORM public._cg_assert_lettura(p_company_id);
  v_company_id := COALESCE(p_company_id, public.get_my_company_id());
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'company_id non risolvibile'; END IF;
  -- Servizi interni (bot WhatsApp, Silvio dal server): chiamano con il service
  -- role e l'azienda già verificata; vale lo stesso interruttore dell'app.
  IF coalesce(auth.role(), '') = 'service_role' THEN
    PERFORM public._cg_assert_enabled(v_company_id);
  ELSIF v_company_id IS DISTINCT FROM public.get_my_company_id()
     AND NOT public.has_role(auth.uid(), 'super_admin'::public.app_role) THEN
    RAISE EXCEPTION 'Accesso negato';
  END IF;

  WITH lifecycle AS (
    SELECT o.*,
      CASE WHEN os.is_support_phase THEN 'support'
           WHEN os.id IS NOT NULL THEN CASE WHEN os.position = terminal.position THEN 'completed' ELSE 'open' END
           WHEN o.status IN ('annullato','cancelled','canceled') THEN 'cancelled'
           WHEN o.fulfillment_status = 'completed' OR o.status = 'completato' THEN 'completed'
           ELSE 'open' END AS work_state
    FROM public.orders o
    LEFT JOIN public.order_statuses os ON os.id=o.current_status_id AND os.company_id=o.company_id
    LEFT JOIN LATERAL (SELECT max(position) AS position FROM public.order_statuses s WHERE s.company_id=o.company_id AND NOT COALESCE(s.is_support_phase,false)) terminal ON true
    WHERE o.company_id=v_company_id AND o.deleted_at IS NULL
  ), base AS (
    SELECT
      v.id,
      v.order_code,
      v.description,
      v.cliente_nome,
      v.work_start_date,
      v.work_end_date,
      o.status, o.work_state, extract(year from o.created_at)::int AS creation_year,
      COALESCE(o.percentuale_avanzamento, 0) AS pct_avanz,
      v.preventivo_contratto,
      v.preventivo_totale, (COALESCE(v.preventivo_contratto,v.preventivo_totale,0)+COALESCE(v.variazioni_approvate,0)) AS ricavo_economico,
      v.consuntivo,
      v.costo_acquisti,
      v.costo_errori,
      v.costo_manodopera,
      v.variazioni_approvate,
      v.margine,
      v.margine_perc
    FROM public.v_ordine_marginalita v
    JOIN lifecycle o ON o.id = v.id
    WHERE v.company_id = v_company_id AND o.order_type <> 'interna'
      AND (p_status_filter IS NULL
           OR (p_status_filter IN ('in_corso','open') AND o.work_state='open')
           OR (p_status_filter IN ('completato','completed') AND o.work_state='completed')
           OR (p_status_filter IN ('assistenza','support') AND o.work_state='support')
           OR (p_status_filter NOT IN ('in_corso','open','completato','completed','assistenza','support') AND o.status=p_status_filter))
      AND (p_anno IS NULL OR extract(year from o.created_at)::int=p_anno
           OR (extract(year from o.created_at)::int<p_anno AND (
             o.work_state IN ('open','support') OR EXISTS (
               SELECT 1 FROM public.order_installments i WHERE i.order_id=o.id AND i.is_paid=false AND i.amount>0
             )
           )))
  ),
  computed AS (
    SELECT b.*,
      CASE
        WHEN b.consuntivo <= 0 OR b.ricavo_economico <= 0 THEN NULL
        WHEN b.pct_avanz >= 100 THEN b.consuntivo
        WHEN b.pct_avanz >= 20 THEN b.consuntivo / LEAST(b.pct_avanz/100.0,1)
        ELSE NULL
      END AS costo_atteso,
      CASE
        WHEN b.consuntivo > 0 AND b.ricavo_economico>0 AND b.pct_avanz >= 20 THEN
          b.ricavo_economico
          - CASE WHEN b.pct_avanz >= 100 THEN b.consuntivo
                 ELSE b.consuntivo / LEAST(b.pct_avanz/100.0,1) END
        ELSE NULL
      END AS margine_atteso
    FROM base b
  ),
  righe AS (
    SELECT jsonb_agg(jsonb_build_object(
        'id',                    c.id,
        'order_code',            c.order_code,
        'description',           c.description,
        'cliente',               c.cliente_nome,
        'status',                c.status,
        'pct_avanzamento',       c.pct_avanz,
        'work_state', c.work_state,
        'creation_year', c.creation_year,
        'work_start',            c.work_start_date,
        'work_end',              c.work_end_date,
        'preventivo',            COALESCE(c.preventivo_contratto, c.preventivo_totale, 0),
        'consuntivo',            COALESCE(c.consuntivo, 0),
        'costo_acquisti',        COALESCE(c.costo_acquisti, 0),
        'costo_errori',          COALESCE(c.costo_errori, 0),
        'costo_manodopera',      c.costo_manodopera,
        'variazioni',            COALESCE(c.variazioni_approvate, 0),
        'margine',               COALESCE(c.margine, 0),
        'margine_perc',          COALESCE(c.margine_perc, 0),
        'costo_atteso',          c.costo_atteso,
        'margine_atteso',        c.margine_atteso,
        'margine_atteso_perc',   CASE
                                    WHEN c.ricavo_economico <> 0 AND c.margine_atteso IS NOT NULL
                                      THEN (c.margine_atteso / c.ricavo_economico) * 100
                                    ELSE NULL
                                 END,
        'semaforo',              CASE
                                    WHEN c.margine_atteso IS NULL THEN 'grigio'
                                    WHEN c.ricavo_economico > 0
                                         AND (c.margine_atteso / c.ricavo_economico) >= 0.15
                                         THEN 'verde'
                                    WHEN c.margine_atteso < 0 THEN 'rosso'
                                    ELSE 'giallo'
                                 END
      ) ORDER BY COALESCE(c.preventivo_contratto, c.preventivo_totale, 0) DESC) AS items
    FROM computed c
  ),
  kpi AS (
    SELECT jsonb_build_object(
      'n_commesse',           count(*),
      'n_in_corso',           count(*) FILTER (WHERE work_state='open'),
      'n_completate',         count(*) FILTER (WHERE work_state='completed'),
      'n_assistenza', count(*) FILTER (WHERE work_state='support'),
      'n_annullate', count(*) FILTER (WHERE work_state='cancelled'),
      'n_anno', count(*) FILTER (WHERE creation_year=p_anno),
      'n_pregresso', count(*) FILTER (WHERE creation_year<p_anno),
      'preventivo_totale',    COALESCE(sum(ricavo_economico), 0),
      'consuntivo_totale',    COALESCE(sum(consuntivo), 0),
      'margine_totale',       COALESCE(sum(margine), 0),
      'margine_atteso_totale', COALESCE(sum(margine_atteso) FILTER (WHERE margine_atteso IS NOT NULL), 0),
      'n_in_perdita',         count(*) FILTER (WHERE margine_atteso < 0)
    ) AS data
    FROM computed
  )
  SELECT jsonb_build_object(
    'meta', jsonb_build_object(
      'company_id', v_company_id,
      'anno', p_anno,
      'status_filter', p_status_filter,
      'generato_il', now()
    ),
    'kpi',  (SELECT data FROM kpi),
    'righe', COALESCE((SELECT items FROM righe), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION prima.commercial_rls_rpc_7001(p_company_id uuid DEFAULT NULL::uuid, p_anno integer DEFAULT NULL::integer, p_status_filter text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_company_id uuid;
  v_result jsonb;
BEGIN
  PERFORM private._cg_assert_lettura(p_company_id);
  v_company_id := COALESCE(p_company_id, public.get_my_company_id());
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'company_id non risolvibile'; END IF;
  -- Servizi interni (bot WhatsApp, Silvio dal server): chiamano con il service
  -- role e l'azienda già verificata; vale lo stesso interruttore dell'app.
  IF coalesce(auth.role(), '') = 'service_role' THEN
    PERFORM public._cg_assert_enabled(v_company_id);
  ELSIF v_company_id IS DISTINCT FROM public.get_my_company_id()
     AND NOT public.has_role(auth.uid(), 'super_admin'::public.app_role) THEN
    RAISE EXCEPTION 'Accesso negato';
  END IF;

  WITH lifecycle AS (
    SELECT o.*,
      CASE WHEN os.is_support_phase THEN 'support'
           WHEN os.id IS NOT NULL THEN CASE WHEN os.position = terminal.position THEN 'completed' ELSE 'open' END
           WHEN o.status IN ('annullato','cancelled','canceled') THEN 'cancelled'
           WHEN o.fulfillment_status = 'completed' OR o.status = 'completato' THEN 'completed'
           ELSE 'open' END AS work_state
    FROM public.orders o
    LEFT JOIN public.order_statuses os ON os.id=o.current_status_id AND os.company_id=o.company_id
    LEFT JOIN LATERAL (SELECT max(position) AS position FROM public.order_statuses s WHERE s.company_id=o.company_id AND NOT COALESCE(s.is_support_phase,false)) terminal ON true
    WHERE o.company_id=v_company_id AND o.deleted_at IS NULL
  ), base AS (
    SELECT
      v.id,
      v.order_code,
      v.description,
      v.cliente_nome,
      v.work_start_date,
      v.work_end_date,
      o.status, o.work_state, extract(year from o.created_at)::int AS creation_year,
      COALESCE(o.percentuale_avanzamento, 0) AS pct_avanz,
      v.preventivo_contratto,
      v.preventivo_totale, (COALESCE(v.preventivo_contratto,v.preventivo_totale,0)+COALESCE(v.variazioni_approvate,0)) AS ricavo_economico,
      v.consuntivo,
      v.costo_acquisti,
      v.costo_errori,
      v.costo_manodopera,
      v.variazioni_approvate,
      v.margine,
      v.margine_perc
    FROM public.v_ordine_marginalita v
    JOIN lifecycle o ON o.id = v.id
    WHERE v.company_id = v_company_id AND o.order_type <> 'interna'
      AND (p_status_filter IS NULL
           OR (p_status_filter IN ('in_corso','open') AND o.work_state='open')
           OR (p_status_filter IN ('completato','completed') AND o.work_state='completed')
           OR (p_status_filter IN ('assistenza','support') AND o.work_state='support')
           OR (p_status_filter NOT IN ('in_corso','open','completato','completed','assistenza','support') AND o.status=p_status_filter))
      AND (p_anno IS NULL OR extract(year from o.created_at)::int=p_anno
           OR (extract(year from o.created_at)::int<p_anno AND (
             o.work_state IN ('open','support') OR EXISTS (
               SELECT 1 FROM public.order_installments i WHERE i.order_id=o.id AND i.is_paid=false AND i.amount>0
             )
           )))
  ),
  computed AS (
    SELECT b.*,
      CASE
        WHEN b.consuntivo <= 0 OR b.ricavo_economico <= 0 THEN NULL
        WHEN b.pct_avanz >= 100 THEN b.consuntivo
        WHEN b.pct_avanz >= 20 THEN b.consuntivo / LEAST(b.pct_avanz/100.0,1)
        ELSE NULL
      END AS costo_atteso,
      CASE
        WHEN b.consuntivo > 0 AND b.ricavo_economico>0 AND b.pct_avanz >= 20 THEN
          b.ricavo_economico
          - CASE WHEN b.pct_avanz >= 100 THEN b.consuntivo
                 ELSE b.consuntivo / LEAST(b.pct_avanz/100.0,1) END
        ELSE NULL
      END AS margine_atteso
    FROM base b
  ),
  righe AS (
    SELECT jsonb_agg(jsonb_build_object(
        'id',                    c.id,
        'order_code',            c.order_code,
        'description',           c.description,
        'cliente',               c.cliente_nome,
        'status',                c.status,
        'pct_avanzamento',       c.pct_avanz,
        'work_state', c.work_state,
        'creation_year', c.creation_year,
        'work_start',            c.work_start_date,
        'work_end',              c.work_end_date,
        'preventivo',            COALESCE(c.preventivo_contratto, c.preventivo_totale, 0),
        'consuntivo',            COALESCE(c.consuntivo, 0),
        'costo_acquisti',        COALESCE(c.costo_acquisti, 0),
        'costo_errori',          COALESCE(c.costo_errori, 0),
        'costo_manodopera',      c.costo_manodopera,
        'variazioni',            COALESCE(c.variazioni_approvate, 0),
        'margine',               COALESCE(c.margine, 0),
        'margine_perc',          COALESCE(c.margine_perc, 0),
        'costo_atteso',          c.costo_atteso,
        'margine_atteso',        c.margine_atteso,
        'margine_atteso_perc',   CASE
                                    WHEN c.ricavo_economico <> 0 AND c.margine_atteso IS NOT NULL
                                      THEN (c.margine_atteso / c.ricavo_economico) * 100
                                    ELSE NULL
                                 END,
        'semaforo',              CASE
                                    WHEN c.margine_atteso IS NULL THEN 'grigio'
                                    WHEN c.ricavo_economico > 0
                                         AND (c.margine_atteso / c.ricavo_economico) >= 0.15
                                         THEN 'verde'
                                    WHEN c.margine_atteso < 0 THEN 'rosso'
                                    ELSE 'giallo'
                                 END
      ) ORDER BY COALESCE(c.preventivo_contratto, c.preventivo_totale, 0) DESC) AS items
    FROM computed c
  ),
  kpi AS (
    SELECT jsonb_build_object(
      'n_commesse',           count(*),
      'n_in_corso',           count(*) FILTER (WHERE work_state='open'),
      'n_completate',         count(*) FILTER (WHERE work_state='completed'),
      'n_assistenza', count(*) FILTER (WHERE work_state='support'),
      'n_annullate', count(*) FILTER (WHERE work_state='cancelled'),
      'n_anno', count(*) FILTER (WHERE creation_year=p_anno),
      'n_pregresso', count(*) FILTER (WHERE creation_year<p_anno),
      'preventivo_totale',    COALESCE(sum(ricavo_economico), 0),
      'consuntivo_totale',    COALESCE(sum(consuntivo), 0),
      'margine_totale',       COALESCE(sum(margine), 0),
      'margine_atteso_totale', COALESCE(sum(margine_atteso) FILTER (WHERE margine_atteso IS NOT NULL), 0),
      'n_in_perdita',         count(*) FILTER (WHERE margine_atteso < 0)
    ) AS data
    FROM computed
  )
  SELECT jsonb_build_object(
    'meta', jsonb_build_object(
      'company_id', v_company_id,
      'anno', p_anno,
      'status_filter', p_status_filter,
      'generato_il', now()
    ),
    'kpi',  (SELECT data FROM kpi),
    'righe', COALESCE((SELECT items FROM righe), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION prima.commercial_raw_rpc_7002(p_order_id uuid)
 RETURNS TABLE(order_id uuid, importo numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$/* CE_fattura_una_volta */ /* CE_oda_attive */ 
  select po.order_id,
         (case
            when cc.tot is null and qf.tot is null then po.subtotal
            else greatest(0, greatest(coalesce(po.subtotal, 0),
                                      coalesce(cc.tot, 0) - coalesce(dq.tot, 0) + coalesce(qf.tot, 0) + (coalesce(nc.tot, 0) - coalesce(rf.tot, 0)))
                             - (coalesce(nc.tot, 0) - coalesce(rf.tot, 0)))
          end)::numeric
    from public.purchase_orders po
    left join (select c.purchase_order_id, c.company_id, sum(coalesce(c.amount, 0)) as tot
                 from public.company_costs c
                where c.purchase_order_id is not null and c.annullato_il is null
                group by c.purchase_order_id, c.company_id) cc
           on cc.purchase_order_id = po.id and cc.company_id = po.company_id
    -- le quote delle fatture divise tra più ordini
    left join (select q.purchase_order_id, q.company_id, sum(q.importo) as tot
                 from public.fattura_ricevuta_ordini q
                 join public.fatture_ricevute fr on fr.id = q.fattura_id and fr.company_id = q.company_id
                 join public.purchase_orders p2 on p2.id = q.purchase_order_id
                where p2.order_id = p_order_id
                  and fr.stato = 'contabilizzata' and exists (select 1 from public.company_costs attivo where attivo.id=fr.company_cost_id and attivo.company_id=fr.company_id and attivo.annullato_il is null)
                group by q.purchase_order_id, q.company_id) qf
           on qf.purchase_order_id = po.id and qf.company_id = po.company_id
    -- le note di credito già tolte dai costi dell'ordine
    left join (select c.purchase_order_id, c.company_id, sum(abs(coalesce(fr.imponibile_totale, 0))) as tot
                 from public.fatture_ricevute fr
                 join public.company_costs c on c.id = fr.company_cost_id and c.company_id = fr.company_id
                where c.purchase_order_id is not null and c.annullato_il is null
                  and public.e_nota_credito_ricevuta(fr.tipo_documento)
                group by c.purchase_order_id, c.company_id) nc
           on nc.purchase_order_id = po.id and nc.company_id = po.company_id
    -- le quote della stessa fattura che ha già il costo su un ordine
    left join (select c.purchase_order_id, c.company_id, sum(q.importo) as tot
                 from public.company_costs c
                 join public.purchase_orders p3 on p3.id = c.purchase_order_id and p3.company_id = c.company_id
                 join public.fatture_ricevute fr on fr.company_cost_id = c.id and fr.company_id = c.company_id
                  and fr.stato = 'contabilizzata'
                 join public.fattura_ricevuta_ordini q on q.fattura_id = fr.id and q.company_id = fr.company_id
                where p3.order_id = p_order_id and c.annullato_il is null
                group by c.purchase_order_id, c.company_id) dq
           on dq.purchase_order_id = po.id and dq.company_id = po.company_id
    -- le fatture annullate per intero e poi rifatte sullo stesso ordine
    left join (select z.purchase_order_id, z.company_id, sum(least(z.credito, coalesce(r.tot, 0))) as tot
                 from (select c.id, c.purchase_order_id, c.company_id, min(fr.data_fattura) as dal,
                              sum(abs(coalesce(fr.imponibile_totale, 0))) as credito
                         from public.company_costs c
                         join public.purchase_orders p3 on p3.id = c.purchase_order_id and p3.company_id = c.company_id
                         join public.fatture_ricevute fr on fr.company_cost_id = c.id and fr.company_id = c.company_id
                        where p3.order_id = p_order_id and c.annullato_il is null and coalesce(c.amount, 0) <= 0.005
                          and public.e_nota_credito_ricevuta(fr.tipo_documento)
                        group by c.id, c.purchase_order_id, c.company_id) z
                 cross join lateral (
                   select sum(n.importo) as tot from (
                     select coalesce(fr.imponibile_totale, 0) as importo
                       from public.company_costs c
                       join public.fatture_ricevute fr on fr.company_cost_id = c.id and fr.company_id = c.company_id
                      where c.purchase_order_id = z.purchase_order_id and c.company_id = z.company_id
                        and c.id <> z.id and c.annullato_il is null and fr.stato = 'contabilizzata'
                        and not public.e_nota_credito_ricevuta(fr.tipo_documento) and fr.data_fattura >= z.dal
                     union all
                     select q.importo
                       from public.fattura_ricevuta_ordini q
                       join public.fatture_ricevute fr on fr.id = q.fattura_id and fr.company_id = q.company_id
                       join public.company_costs c on c.id = fr.company_cost_id and c.company_id = fr.company_id
                      where q.purchase_order_id = z.purchase_order_id and q.company_id = z.company_id
                        and c.id <> z.id and c.annullato_il is null and fr.stato = 'contabilizzata'
                        and fr.data_fattura >= z.dal) n) r
                group by z.purchase_order_id, z.company_id) rf
           on rf.purchase_order_id = po.id and rf.company_id = po.company_id
   where po.order_id = p_order_id
     and po.status in ('inviato', 'confermato', 'parziale', 'ricevuto')
     and (auth.uid() is null
          or public.user_can_access_company(po.company_id))
$function$;

CREATE OR REPLACE FUNCTION prima.commercial_rls_rpc_7002(p_order_id uuid)
 RETURNS TABLE(order_id uuid, importo numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$/* CE_fattura_una_volta */ /* CE_oda_attive */ 
  select po.order_id,
         (case
            when cc.tot is null and qf.tot is null then po.subtotal
            else greatest(0, greatest(coalesce(po.subtotal, 0),
                                      coalesce(cc.tot, 0) - coalesce(dq.tot, 0) + coalesce(qf.tot, 0) + (coalesce(nc.tot, 0) - coalesce(rf.tot, 0)))
                             - (coalesce(nc.tot, 0) - coalesce(rf.tot, 0)))
          end)::numeric
    from public.purchase_orders po
    left join (select c.purchase_order_id, c.company_id, sum(coalesce(c.amount, 0)) as tot
                 from public.company_costs c
                where c.purchase_order_id is not null and c.annullato_il is null
                group by c.purchase_order_id, c.company_id) cc
           on cc.purchase_order_id = po.id and cc.company_id = po.company_id
    -- le quote delle fatture divise tra più ordini
    left join (select q.purchase_order_id, q.company_id, sum(q.importo) as tot
                 from public.fattura_ricevuta_ordini q
                 join public.fatture_ricevute fr on fr.id = q.fattura_id and fr.company_id = q.company_id
                 join public.purchase_orders p2 on p2.id = q.purchase_order_id
                where p2.order_id = p_order_id
                  and fr.stato = 'contabilizzata' and exists (select 1 from public.company_costs attivo where attivo.id=fr.company_cost_id and attivo.company_id=fr.company_id and attivo.annullato_il is null)
                group by q.purchase_order_id, q.company_id) qf
           on qf.purchase_order_id = po.id and qf.company_id = po.company_id
    -- le note di credito già tolte dai costi dell'ordine
    left join (select c.purchase_order_id, c.company_id, sum(abs(coalesce(fr.imponibile_totale, 0))) as tot
                 from public.fatture_ricevute fr
                 join public.company_costs c on c.id = fr.company_cost_id and c.company_id = fr.company_id
                where c.purchase_order_id is not null and c.annullato_il is null
                  and public.e_nota_credito_ricevuta(fr.tipo_documento)
                group by c.purchase_order_id, c.company_id) nc
           on nc.purchase_order_id = po.id and nc.company_id = po.company_id
    -- le quote della stessa fattura che ha già il costo su un ordine
    left join (select c.purchase_order_id, c.company_id, sum(q.importo) as tot
                 from public.company_costs c
                 join public.purchase_orders p3 on p3.id = c.purchase_order_id and p3.company_id = c.company_id
                 join public.fatture_ricevute fr on fr.company_cost_id = c.id and fr.company_id = c.company_id
                  and fr.stato = 'contabilizzata'
                 join public.fattura_ricevuta_ordini q on q.fattura_id = fr.id and q.company_id = fr.company_id
                where p3.order_id = p_order_id and c.annullato_il is null
                group by c.purchase_order_id, c.company_id) dq
           on dq.purchase_order_id = po.id and dq.company_id = po.company_id
    -- le fatture annullate per intero e poi rifatte sullo stesso ordine
    left join (select z.purchase_order_id, z.company_id, sum(least(z.credito, coalesce(r.tot, 0))) as tot
                 from (select c.id, c.purchase_order_id, c.company_id, min(fr.data_fattura) as dal,
                              sum(abs(coalesce(fr.imponibile_totale, 0))) as credito
                         from public.company_costs c
                         join public.purchase_orders p3 on p3.id = c.purchase_order_id and p3.company_id = c.company_id
                         join public.fatture_ricevute fr on fr.company_cost_id = c.id and fr.company_id = c.company_id
                        where p3.order_id = p_order_id and c.annullato_il is null and coalesce(c.amount, 0) <= 0.005
                          and public.e_nota_credito_ricevuta(fr.tipo_documento)
                        group by c.id, c.purchase_order_id, c.company_id) z
                 cross join lateral (
                   select sum(n.importo) as tot from (
                     select coalesce(fr.imponibile_totale, 0) as importo
                       from public.company_costs c
                       join public.fatture_ricevute fr on fr.company_cost_id = c.id and fr.company_id = c.company_id
                      where c.purchase_order_id = z.purchase_order_id and c.company_id = z.company_id
                        and c.id <> z.id and c.annullato_il is null and fr.stato = 'contabilizzata'
                        and not public.e_nota_credito_ricevuta(fr.tipo_documento) and fr.data_fattura >= z.dal
                     union all
                     select q.importo
                       from public.fattura_ricevuta_ordini q
                       join public.fatture_ricevute fr on fr.id = q.fattura_id and fr.company_id = q.company_id
                       join public.company_costs c on c.id = fr.company_cost_id and c.company_id = fr.company_id
                      where q.purchase_order_id = z.purchase_order_id and q.company_id = z.company_id
                        and c.id <> z.id and c.annullato_il is null and fr.stato = 'contabilizzata'
                        and fr.data_fattura >= z.dal) n) r
                group by z.purchase_order_id, z.company_id) rf
           on rf.purchase_order_id = po.id and rf.company_id = po.company_id
   where po.order_id = p_order_id
     and po.status in ('inviato', 'confermato', 'parziale', 'ricevuto')
     and (auth.uid() is null
          or public.user_can_access_company(po.company_id))
$function$;
