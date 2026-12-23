-- Pagina /admin/consumi: una riga per azienda con costi AI, quanto è stato scalato, email, render, automazioni e problemi.
-- Solo lettura e solo superadmin. Va applicata PRIMA di pubblicare la pagina (la vecchia admin_consumi_aziende(integer) resta).
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';

CREATE OR REPLACE FUNCTION private.consumi_solo_superadmin(p_giorni integer) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $f$
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.has_role(auth.uid(),'super_admin'::public.app_role),false)
     OR coalesce(public.utente_bloccato(),true) THEN
    RAISE EXCEPTION 'Accesso riservato al superadmin' USING ERRCODE='42501';
  END IF;
  IF p_giorni IS NULL OR p_giorni NOT IN (1,7,30) THEN RAISE EXCEPTION 'Periodo non valido' USING ERRCODE='22023'; END IF;
END $f$;
REVOKE ALL ON FUNCTION private.consumi_solo_superadmin(integer) FROM PUBLIC,anon,authenticated,service_role;

-- AI per azienda e compito. Lo stesso lavoro del router sta in due registri: ai_router_usage_log (ogni risposta del provider)
-- e ai_call_ledger (gli addebiti). Non si sommano: per compito vale il più completo dei due. Le chiamate dirette stanno a parte.
-- interne = ricerche per somiglianza (embedding), regalate e quasi gratuite: contarle con le altre falsava la classifica.
-- omaggio e portafoglio sono i movimenti veri scritti nei registri, rimborsi tolti: una chiamata a debito non ne ha.
DROP FUNCTION IF EXISTS private.consumi_ai(timestamptz,timestamptz,uuid);
CREATE FUNCTION private.consumi_ai(p_dal timestamptz, p_al timestamptz, p_azienda uuid DEFAULT NULL)
RETURNS TABLE(company_id uuid, compito text, richieste bigint, interne bigint, errori bigint, costo numeric, prezzo numeric, omaggio numeric, portafoglio numeric, ultima timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' SET jit=off AS $f$
  WITH cambio AS (
    SELECT coalesce((SELECT nullif(value,'')::numeric FROM public.platform_settings WHERE key='usd_eur_rate'),0.92) v
  ), risposte AS (
    SELECT r.company_id, r.task_key, count(*) n, count(*) FILTER (WHERE r.status IN ('error','timeout','failed')) ko, sum(r.cost_usd)*(SELECT v FROM cambio) costo, max(r.created_at) ultima
    FROM public.ai_router_usage_log r
    WHERE r.created_at>=p_dal AND r.created_at<p_al AND r.company_id IS NOT NULL AND (p_azienda IS NULL OR r.company_id=p_azienda)
    GROUP BY 1,2
  ), addebiti AS (
    SELECT l.company_id, l.task_key, count(*) FILTER (WHERE l.status<>'refunded') n,
      count(*) FILTER (WHERE l.status IN ('error','timeout','failed')) ko,
      sum(l.cost_real_eur) costo, sum(l.cost_billed_eur) prezzo,
      sum(coalesce((l.metadata->>'da_omaggio')::numeric,0)-coalesce((l.metadata->>'rimborso_omaggio')::numeric,0)) omaggio,
      sum(coalesce((l.metadata->>'da_portafoglio')::numeric,0)+coalesce((l.metadata->>'da_ricarica')::numeric,0)-coalesce((l.metadata->>'rimborso_portafoglio')::numeric,0)) portafoglio, max(l.created_at) ultima
    FROM public.ai_call_ledger l
    WHERE l.created_at>=p_dal AND l.created_at<p_al AND l.company_id IS NOT NULL AND (p_azienda IS NULL OR l.company_id=p_azienda)
    GROUP BY 1,2
  ), dirette AS (
    SELECT m.company_id, m.task_kind AS task_key, count(*) FILTER (WHERE m.error_code IS DISTINCT FROM 'rimborso') n,
      count(*) FILTER (WHERE NOT m.ok) ko, sum(m.cost_real_eur) costo, sum(m.cost_billed_eur) prezzo,
      sum(coalesce((m.metadata->>'da_omaggio')::numeric,0)-coalesce((m.metadata->>'rimborso_omaggio')::numeric,0)) omaggio,
      sum(coalesce((m.metadata->>'da_portafoglio')::numeric,0)+coalesce((m.metadata->>'da_ricarica')::numeric,0)-coalesce((m.metadata->>'rimborso_portafoglio')::numeric,0)) portafoglio, max(m.ts) ultima
    FROM public.ai_model_usage_log m
    WHERE m.ts>=p_dal AND m.ts<p_al AND m.company_id IS NOT NULL AND (p_azienda IS NULL OR m.company_id=p_azienda)
    GROUP BY 1,2
  ), tutte AS (
    SELECT company_id, task_key, greatest(coalesce(r.n,0),coalesce(a.n,0)) n, greatest(coalesce(r.ko,0),coalesce(a.ko,0)) ko,
      greatest(coalesce(r.costo,0),coalesce(a.costo,0)) costo, coalesce(a.prezzo,0) prezzo, coalesce(a.omaggio,0) omaggio, coalesce(a.portafoglio,0) portafoglio, greatest(r.ultima,a.ultima) ultima
    FROM risposte r FULL JOIN addebiti a USING (company_id,task_key)
    UNION ALL
    SELECT company_id, task_key, n, ko, coalesce(costo,0), coalesce(prezzo,0), coalesce(omaggio,0), coalesce(portafoglio,0), ultima FROM dirette
  )
  SELECT company_id, task_key,
    coalesce(sum(n) FILTER (WHERE task_key NOT LIKE '%embedding%'),0)::bigint, coalesce(sum(n) FILTER (WHERE task_key LIKE '%embedding%'),0)::bigint,
    sum(ko)::bigint, sum(costo), sum(prezzo), sum(omaggio), sum(portafoglio), max(ultima)
  FROM tutte GROUP BY 1,2
$f$;
REVOKE ALL ON FUNCTION private.consumi_ai(timestamptz,timestamptz,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Render ed email: quanto costano a noi. Le planimetrie non ci sono: passano dal router e sono già nel costo AI.
-- Render: con OpenAI diretto il registro scrive un importo fisso (0,039 € a tentativo, da 1 a 3, più pochi millesimi per
-- testo e controlli), non il costo vero. Gli infissi non salvano la qualità scelta: contano come standard.
-- Lì vale il listino OpenAI di gpt-image-2 in formato rettangolare (22/12/2026): 0,165 $ in qualità alta, 0,041 $ standard.
-- Ogni altro importo registrato resta com'è. La stima vale solo per i render vecchi: quelli nuovi hanno una riga
-- per immagine pagata in render_costi (20291231105000, da applicare prima), comprese le scartate e le rifatte. Email: 20 $ ogni 50.000, il primo piano a pagamento di Resend (Elastic è quasi uguale);
-- le caselle proprie (smtp) non costano a invio.
CREATE OR REPLACE FUNCTION private.consumi_render_email(p_dal timestamptz, p_al timestamptz)
RETURNS TABLE(company_id uuid, quando timestamptz, render numeric, email numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' SET jit=off AS $f$
  WITH cambio AS (
    SELECT coalesce((SELECT nullif(value,'')::numeric FROM public.platform_settings WHERE key='usd_eur_rate'),0.92) v
  ), fatti AS (
    SELECT s.id, s.company_id, coalesce(s.processing_completed_at,s.created_at) quando, s.provider_key, s.cost_real, s.config, s.config_snapshot FROM public.render_sessions s WHERE s.status='completed'
    UNION ALL SELECT s.id, s.company_id, coalesce(s.processing_completed_at,s.created_at), s.provider_key, s.cost_real, s.config, s.config_snapshot FROM public.render_facciata_sessions s WHERE s.status='completed'
    UNION ALL SELECT s.id, s.company_id, coalesce(s.processing_completed_at,s.created_at), s.provider_key, s.cost_real, s.config, s.config_snapshot FROM public.render_pavimento_sessions s WHERE s.status='completed'
    UNION ALL SELECT s.id, s.company_id, coalesce(s.processing_completed_at,s.created_at), s.provider_key, s.cost_real, s.config, s.config_snapshot FROM public.render_pergole_sessions s WHERE s.status='completed'
    UNION ALL SELECT s.id, s.company_id, coalesce(s.processing_completed_at,s.created_at), s.provider_key, s.cost_real, s.config, s.config_snapshot FROM public.render_piscine_sessions s WHERE s.status='completed'
    UNION ALL SELECT s.id, s.company_id, coalesce(s.processing_completed_at,s.created_at), s.provider_key, s.cost_real, s.config, s.config_snapshot FROM public.render_stanza_sessions s WHERE s.status='completed'
    UNION ALL SELECT s.id, s.company_id, coalesce(s.processing_completed_at,s.created_at), s.provider_key, s.cost_real, s.config, s.config_snapshot FROM public.render_technical_sessions s WHERE s.status='completed'
    UNION ALL SELECT s.id, s.company_id, coalesce(s.processing_completed_at,s.created_at), s.provider_key, s.cost_real, s.config, s.config_snapshot FROM public.render_tetto_sessions s WHERE s.status='completed'
    UNION ALL SELECT s.id, s.company_id, coalesce(s.processing_completed_at,s.created_at), s.provider_key, s.cost_real, s.config, NULL FROM public.render_persiane_sessions s WHERE s.status='completed'
    UNION ALL SELECT s.id, s.company_id, coalesce(s.processing_completed_at,s.created_at), s.provider_key, s.cost_real, s.configurazione, NULL FROM public.render_bagno_sessions s WHERE s.stato='completato'
  )
  SELECT f.company_id, f.quando,
    CASE WHEN f.provider_key='openai' AND (coalesce(f.cost_real,0)=0 OR (t.n BETWEEN 1 AND 3 AND f.cost_real-t.n*0.039 BETWEEN 0 AND 0.006))
      THEN (SELECT v FROM cambio)
        * CASE WHEN 'alta' IN (f.config->>'qualita_render',f.config#>>'{legacy_config,qualita_render}',f.config_snapshot->>'qualita_render',f.config_snapshot#>>'{legacy_config,qualita_render}') THEN 0.165 ELSE 0.041 END
        * greatest(t.n,1,CASE WHEN f.config_snapshot->>'generation_attempts' IN ('2','3') THEN (f.config_snapshot->>'generation_attempts')::integer END)
        + greatest(0,coalesce(f.cost_real,0)-t.n*0.039)
      ELSE coalesce(f.cost_real,0) END, 0::numeric
  FROM fatti f CROSS JOIN LATERAL (SELECT floor(coalesce(f.cost_real,0)/0.039)::integer n) t
  WHERE f.quando>=p_dal AND f.quando<p_al AND NOT EXISTS (SELECT 1 FROM public.render_costi r WHERE r.session_id=f.id)
  UNION ALL
  SELECT r.company_id, r.created_at, r.costo_usd*(SELECT v FROM cambio), 0
  FROM public.render_costi r WHERE r.created_at>=p_dal AND r.created_at<p_al
  UNION ALL
  SELECT e.company_id, e.sent_at, 0, 0.0004*(SELECT v FROM cambio)
  FROM public.email_delivery_log e
  WHERE e.sent_at>=p_dal AND e.sent_at<p_al AND e.status NOT IN ('failed','queued') AND e.provider IN ('resend','elastic_email')
$f$;
REVOKE ALL ON FUNCTION private.consumi_render_email(timestamptz,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

-- Il credito AI di adesso, per azienda cliente. Non dipende dal periodo scelto: blocchi e uso guardano sempre 30 giorni.
-- Stessa regola di precheck_ai_credit, in sola lettura: portafoglio unico + omaggio del mese.
CREATE OR REPLACE FUNCTION private.consumi_credito()
RETURNS TABLE(company_id uuid, azienda text, portafoglio numeric, omaggio numeric, soglia numeric, debito numeric, fermata boolean, usata boolean, bloccate bigint, bloccate_ancora boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $f$
  WITH registro AS (
    SELECT l.company_id, l.created_at quando, l.status IN ('error','failed','timeout') AND (l.error_message LIKE '%insufficient_balance%' OR l.error_message LIKE '%hard_cap_exceeded%') bloccata,
      l.status='success' AND l.cost_billed_eur>0 AND coalesce((l.metadata->>'da_debito')::numeric,0)=0 pagata
    FROM public.ai_call_ledger l WHERE l.created_at>=now()-interval '30 days' AND l.company_id IS NOT NULL
    UNION ALL
    SELECT m.company_id, m.ts, false, m.ok AND m.cost_billed_eur>0 AND m.error_code IS NULL
    FROM public.ai_model_usage_log m WHERE m.ts>=now()-interval '30 days' AND m.company_id IS NOT NULL AND m.task_kind NOT LIKE '%embedding%'
  ), uso AS (
    -- «ancora» = dopo l'ultimo blocco nessuna chiamata è stata pagata. Quelle a debito non provano che il credito ci sia.
    SELECT r.company_id, count(*) FILTER (WHERE r.bloccata) bloccate,
      coalesce(max(r.quando) FILTER (WHERE r.bloccata)>coalesce(max(r.quando) FILTER (WHERE r.pagata),'-infinity'),false) ancora
    FROM registro r GROUP BY 1
  )
  SELECT c.id, c.name, round(coalesce(p.balance_eur,k.balance_eur,0),4),
    -- L'omaggio si rinnova alla prima chiamata del mese: se non è ancora successo, vale la quota del piano.
    round(CASE WHEN c.subscription_plan_id='b757a5a2-f1e7-4e16-86a6-915c0636ba99' OR k.free_period_start=date_trunc('month',now())::date
      THEN coalesce(k.free_balance_eur,0) ELSE coalesce(s.monthly_free_ai_eur,0) END,4),
    coalesce(k.alert_threshold_eur,5), coalesce((SELECT round(sum(d.residuo_eur),4) FROM public.ai_debiti d WHERE d.company_id=c.id AND d.residuo_eur>0),0),
    coalesce(k.calls_blocked,false), u.company_id IS NOT NULL, coalesce(u.bloccate,0), coalesce(u.ancora,false)
  FROM public.companies c
  LEFT JOIN public.ai_credits k ON k.company_id=c.id
  LEFT JOIN public.company_credit_pool p ON p.company_id=c.id
  LEFT JOIN public.subscription_plans s ON s.id=c.subscription_plan_id
  LEFT JOIN uso u ON u.company_id=c.id
  WHERE NOT coalesce(c.is_platform_admin_company,false) AND c.deleted_at IS NULL
$f$;
REVOKE ALL ON FUNCTION private.consumi_credito() FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.admin_consumi_riepilogo(p_giorni integer DEFAULT 30) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' SET statement_timeout='20s' AS $f$
DECLARE v_al timestamptz:=now(); v_dal timestamptz; v_prima timestamptz; v_righe jsonb; v_interni jsonb; v_posta jsonb; v_crediti jsonb;
BEGIN
  PERFORM private.consumi_solo_superadmin(p_giorni);
  v_dal:=v_al-make_interval(days=>p_giorni); v_prima:=v_dal-make_interval(days=>p_giorni);
  WITH ai AS (
    SELECT company_id, sum(richieste) richieste, sum(interne) interne, sum(errori) errori, sum(costo) costo, sum(prezzo) prezzo, sum(omaggio) omaggio, sum(portafoglio) portafoglio, max(ultima) ultima
    FROM private.consumi_ai(v_dal,v_al) GROUP BY 1
  ), prima AS (SELECT company_id, sum(costo) costo FROM private.consumi_ai(v_prima,v_dal) GROUP BY 1
  ), extra AS (
    SELECT company_id, coalesce(sum(render) FILTER (WHERE quando>=v_dal),0) render, coalesce(sum(render) FILTER (WHERE quando<v_dal),0) render_prima,
      coalesce(sum(email) FILTER (WHERE quando>=v_dal),0) email, coalesce(sum(email) FILTER (WHERE quando<v_dal),0) email_prima
    FROM private.consumi_render_email(v_prima,v_al) GROUP BY 1
  ), email AS (
    SELECT company_id, count(*) FILTER (WHERE status NOT IN ('failed','queued')) partite, count(*) FILTER (WHERE status='failed') fallite, max(sent_at) ultima
    FROM public.email_delivery_log WHERE sent_at>=v_dal AND sent_at<v_al GROUP BY 1
  ), render AS (
    SELECT company_id, greatest(0,count(*) FILTER (WHERE reason='consume')-count(*) FILTER (WHERE reason='refund')) n, max(created_at) ultima
    FROM public.render_credit_ledger WHERE created_at>=v_dal AND created_at<v_al AND reason IN ('consume','refund') GROUP BY 1
  ), automazioni AS (
    SELECT company_id, count(*) n, count(*) FILTER (WHERE status IN ('error','failed','timeout')) ko, max(created_at) ultima
    FROM public.automation_execution_log WHERE created_at>=v_dal AND created_at<v_al GROUP BY 1
  ), api AS (
    SELECT company_id, count(*) n, count(*) FILTER (WHERE status_code>=400) ko, max(created_at) ultima
    FROM public.api_usage_log WHERE created_at>=v_dal AND created_at<v_al GROUP BY 1
  ), aziende AS (
    SELECT company_id FROM ai UNION SELECT company_id FROM prima UNION SELECT company_id FROM extra UNION SELECT company_id FROM email UNION SELECT company_id FROM render
    UNION SELECT company_id FROM automazioni UNION SELECT company_id FROM api
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'company_id',a.company_id,
    'azienda',coalesce(c.name,CASE WHEN a.company_id IS NULL THEN 'Senza azienda' ELSE 'Azienda rimossa' END),
    'piattaforma',coalesce(c.is_platform_admin_company,false),
    'ai_richieste',coalesce(ai.richieste,0),'ai_interne',coalesce(ai.interne,0),'ai_errori',coalesce(ai.errori,0),
    'ai_costo',round(coalesce(ai.costo,0),4),'ai_costo_prima',round(coalesce(p.costo,0),4),
    'render_costo',round(coalesce(x.render,0),4),'render_costo_prima',round(coalesce(x.render_prima,0),4),
    'email_costo',round(coalesce(x.email,0),4),'email_costo_prima',round(coalesce(x.email_prima,0),4),
    'ai_portafoglio',round(coalesce(ai.portafoglio,0),4),'ai_omaggio',round(coalesce(ai.omaggio,0),4),
    'email',coalesce(e.partite,0),'email_fallite',coalesce(e.fallite,0),'render',coalesce(r.n,0),
    'passaggi',coalesce(u.n,0),'passaggi_errori',coalesce(u.ko,0),'api',coalesce(i.n,0),'api_errori',coalesce(i.ko,0),
    'ultima',greatest(ai.ultima,e.ultima,r.ultima,u.ultima,i.ultima)
  ) ORDER BY coalesce(ai.costo,0) DESC, c.name),'[]'::jsonb) INTO v_righe
  FROM aziende a
  LEFT JOIN public.companies c ON c.id=a.company_id
  LEFT JOIN ai ON ai.company_id=a.company_id
  LEFT JOIN prima p ON p.company_id=a.company_id
  LEFT JOIN extra x ON x.company_id IS NOT DISTINCT FROM a.company_id
  LEFT JOIN email e ON e.company_id IS NOT DISTINCT FROM a.company_id
  LEFT JOIN render r ON r.company_id=a.company_id
  LEFT JOIN automazioni u ON u.company_id IS NOT DISTINCT FROM a.company_id
  LEFT JOIN api i ON i.company_id IS NOT DISTINCT FROM a.company_id;

  -- Le aziende dell'elenco, più quelle che hanno usato l'AI negli ultimi 30 giorni: un blocco va detto anche se oggi non fanno niente.
  SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') INTO v_crediti FROM private.consumi_credito() q
  WHERE q.usata OR q.company_id IN (SELECT (x->>'company_id')::uuid FROM jsonb_array_elements(v_righe) x);

  -- Email non partite dopo l'ultimo invio riuscito di ogni servizio e tipo: bastano a dire se è fermo adesso.
  -- Sempre 30 giorni: lo stato di oggi non dipende dal periodo scelto. Le 50 più recenti e la più vecchia, per la durata.
  WITH invii AS (
    SELECT provider, stream, status, sent_at, error_message, company_id FROM public.email_delivery_log
    WHERE sent_at>=v_al-interval '30 days' AND sent_at<v_al AND status<>'queued'
  ), riusciti AS (SELECT provider, stream, max(sent_at) ultimo FROM invii WHERE status<>'failed' GROUP BY 1,2
  ), dopo AS (
    SELECT i.*, row_number() OVER (PARTITION BY i.provider,i.stream ORDER BY i.sent_at DESC) recente,
      row_number() OVER (PARTITION BY i.provider,i.stream ORDER BY i.sent_at) vecchia
    FROM invii i LEFT JOIN riusciti r ON r.provider IS NOT DISTINCT FROM i.provider AND r.stream IS NOT DISTINCT FROM i.stream
    WHERE i.status='failed' AND (r.ultimo IS NULL OR i.sent_at>r.ultimo)
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('provider',provider,'stream',stream,'sent_at',sent_at,'company_id',company_id,
    'error_message',regexp_replace(error_message,'[^[:space:]"<>]+@[^[:space:]"<>]+','…','g'))),'[]') INTO v_posta
  FROM dopo WHERE recente<=50 OR vecchia=1;

  -- Le chiamate AI senza un'azienda che le paga (Silvio del pannello, prove dei modelli): le paga la piattaforma.
  WITH cambio AS (SELECT coalesce((SELECT nullif(value,'')::numeric FROM public.platform_settings WHERE key='usd_eur_rate'),0.92) v
  ), guasti AS (
    -- Come nel dettaglio: per compito vale il registro con più guasti.
    SELECT coalesce(sum(greatest(coalesce(i.n,0),coalesce(r.n,0))),0) n FROM
      (SELECT operation_key k, count(*) n FROM public.platform_ai_usage_log WHERE created_at>=v_dal AND created_at<v_al AND status IN ('error','failed','timeout') GROUP BY 1) i
      FULL JOIN (SELECT task_key k, count(*) n FROM public.ai_router_usage_log WHERE company_id IS NULL AND created_at>=v_dal AND created_at<v_al AND status IN ('error','failed','timeout') GROUP BY 1) r USING (k)
  )
  SELECT jsonb_build_object('richieste',count(*) FILTER (WHERE created_at>=v_dal),'errori',(SELECT n FROM guasti),
    'costo',round(coalesce(sum(cost_real_usd) FILTER (WHERE created_at>=v_dal),0)*(SELECT v FROM cambio),4),
    'costo_prima',round(coalesce(sum(cost_real_usd) FILTER (WHERE created_at<v_dal),0)*(SELECT v FROM cambio),4),
    'ultima',max(created_at) FILTER (WHERE created_at>=v_dal)) INTO v_interni
  FROM public.platform_ai_usage_log WHERE created_at>=v_prima AND created_at<v_al;
  RETURN jsonb_build_object('dal',v_dal,'al',v_al,'giorni',p_giorni,'righe',v_righe,
    'interni',v_interni,'posta',v_posta,'crediti',v_crediti);
END $f$;
REVOKE ALL ON FUNCTION public.admin_consumi_riepilogo(integer) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.admin_consumi_riepilogo(integer) TO authenticated;

-- Che cosa c'è dietro la riga di un'azienda (NULL = attività senza azienda).
CREATE OR REPLACE FUNCTION public.admin_consumi_dettaglio(p_azienda uuid, p_giorni integer DEFAULT 30) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' SET statement_timeout='20s' AS $f$
DECLARE v_al timestamptz:=now(); v_dal timestamptz; v_compiti jsonb:='[]'; v_problemi jsonb;
BEGIN
  PERFORM private.consumi_solo_superadmin(p_giorni);
  v_dal:=v_al-make_interval(days=>p_giorni);
  IF p_azienda IS NOT NULL THEN
    SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.costo DESC, x.richieste DESC),'[]') INTO v_compiti FROM (
      SELECT a.compito, (SELECT c.task_label FROM public.ai_router_config c WHERE c.task_key=a.compito LIMIT 1) etichetta,
        a.richieste+a.interne richieste, a.errori, round(a.costo,4) costo, round(a.prezzo,4) prezzo
      FROM private.consumi_ai(v_dal,v_al,p_azienda) a ORDER BY a.costo DESC, a.richieste DESC LIMIT 40
    ) x;
  ELSE
    SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.costo DESC, x.richieste DESC),'[]') INTO v_compiti FROM (
      SELECT i.operation_key compito, (SELECT c.task_label FROM public.ai_router_config c WHERE c.task_key=i.operation_key LIMIT 1) etichetta,
        count(*) richieste, count(*) FILTER (WHERE i.status IN ('error','failed','timeout')) errori,
        round(coalesce(sum(i.cost_real_usd),0)*coalesce((SELECT nullif(value,'')::numeric FROM public.platform_settings WHERE key='usd_eur_rate'),0.92),4) costo, 0 prezzo
      FROM public.platform_ai_usage_log i WHERE i.created_at>=v_dal AND i.created_at<v_al GROUP BY 1 ORDER BY 5 DESC, 3 DESC LIMIT 40
    ) x;
  END IF;
  WITH due_registri AS (
    -- Un guasto del router sta in due registri, ma quello gratuito o interno solo nel primo: per compito vale il più completo.
    SELECT 'router' registro, r.task_key, r.error_message, r.created_at FROM public.ai_router_usage_log r
    WHERE (r.company_id=p_azienda OR (p_azienda IS NULL AND r.company_id IS NULL)) AND r.created_at>=v_dal AND r.created_at<v_al AND r.status IN ('error','failed','timeout')
    UNION ALL
    SELECT 'addebiti', l.task_key, l.error_message, l.created_at FROM public.ai_call_ledger l
    WHERE l.company_id=p_azienda AND l.created_at>=v_dal AND l.created_at<v_al AND l.status IN ('error','failed','timeout')
    UNION ALL
    SELECT 'addebiti', i.operation_key, i.error_message, i.created_at FROM public.platform_ai_usage_log i
    WHERE p_azienda IS NULL AND i.created_at>=v_dal AND i.created_at<v_al AND i.status IN ('error','failed','timeout')
  ), scelto AS (
    SELECT DISTINCT ON (task_key) task_key, registro FROM (SELECT task_key, registro, count(*) n FROM due_registri GROUP BY 1,2) x ORDER BY task_key, n DESC, registro
  ), errori AS (
    SELECT 'ai' fonte, d.task_key dove, d.error_message motivo, d.created_at quando FROM due_registri d JOIN scelto USING (task_key,registro)
    UNION ALL
    SELECT 'ai', m.task_kind, coalesce(m.error_detail,m.error_code), m.ts
    FROM public.ai_model_usage_log m WHERE m.company_id=p_azienda AND m.ts>=v_dal AND m.ts<v_al AND NOT m.ok
    UNION ALL
    SELECT 'automazioni', coalesce(f.name,'Automazione eliminata'), l.error_message, l.created_at
    FROM public.automation_execution_log l LEFT JOIN public.automation_flows f ON f.id=l.flow_id
    WHERE (l.company_id=p_azienda OR (p_azienda IS NULL AND l.company_id IS NULL)) AND l.created_at>=v_dal AND l.created_at<v_al AND l.status IN ('error','failed','timeout')
    UNION ALL
    SELECT 'api', a.method||' '||split_part(a.endpoint,'?',1), 'Risposta '||a.status_code, a.created_at
    FROM public.api_usage_log a WHERE (a.company_id=p_azienda OR (p_azienda IS NULL AND a.company_id IS NULL)) AND a.created_at>=v_dal AND a.created_at<v_al AND a.status_code>=400
    UNION ALL
    SELECT 'email', coalesce(e.provider,''), e.error_message, e.sent_at
    FROM public.email_delivery_log e WHERE (e.company_id=p_azienda OR (p_azienda IS NULL AND e.company_id IS NULL)) AND e.sent_at>=v_dal AND e.sent_at<v_al AND e.status='failed'
  ), puliti AS (
    -- Toglie indirizzi, codici lunghi, codici fiscali, importi e numeri di telefono: servono i motivi, e messaggi uguali devono stare insieme.
    SELECT fonte, dove, left(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(coalesce(nullif(btrim(motivo),''),'Motivo non registrato'),
      '[^[:space:]"<>]+@[^[:space:]"<>]+','…','g'), '([?&][A-Za-z_]+=|\m(?:sk|pk|re|key|whsec)[_-])[^[:space:]&"<>]+','\1…','g'), '\m[A-Za-z]{6}[0-9]{2}[A-Za-z][0-9]{2}[A-Za-z][0-9]{3}[A-Za-z]\M','…','g'),
      '\m(?=[A-Za-z_-]*[0-9])[A-Za-z0-9_-]{20,}','…','g'), '€ ?[0-9.,]+','€ …','g'), '\+?[0-9](?:[ ./()-]?[0-9]){7,}','…','g'),200) motivo, quando FROM errori
  )
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.volte DESC, x.ultimo DESC),'[]') INTO v_problemi FROM (
    SELECT fonte, dove, motivo, count(*) volte, max(quando) ultimo FROM puliti GROUP BY 1,2,3 ORDER BY 4 DESC, 5 DESC LIMIT 40
  ) x;
  RETURN jsonb_build_object('compiti',v_compiti,'problemi',v_problemi);
END $f$;
REVOKE ALL ON FUNCTION public.admin_consumi_dettaglio(uuid,integer) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.admin_consumi_dettaglio(uuid,integer) TO authenticated;

-- L'andamento: gli stessi importi del riepilogo, divisi per giorno italiano (per ora se il periodo è di 24 ore).
-- Il registro si sceglie sull'intero periodo, come in consumi_ai: scelto giorno per giorno la somma non tornerebbe col totale.
CREATE OR REPLACE FUNCTION public.admin_consumi_andamento(p_giorni integer DEFAULT 30) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' SET statement_timeout='20s' SET jit=off AS $f$
DECLARE v_al timestamptz:=now(); v_dal timestamptz; v_passo text; v_momenti jsonb; v_valori jsonb;
BEGIN
  PERFORM private.consumi_solo_superadmin(p_giorni);
  v_dal:=v_al-make_interval(days=>p_giorni); v_passo:=CASE WHEN p_giorni=1 THEN 'hour' ELSE 'day' END;
  IF p_giorni=1 THEN
    SELECT jsonb_agg(m ORDER BY m) INTO v_momenti FROM generate_series(date_trunc('hour',v_dal),v_al,interval '1 hour') m;
  ELSE
    SELECT jsonb_agg(g AT TIME ZONE 'Europe/Rome' ORDER BY g) INTO v_momenti
    FROM generate_series(date_trunc('day',v_dal AT TIME ZONE 'Europe/Rome'),v_al AT TIME ZONE 'Europe/Rome',interval '1 day') g;
  END IF;
  WITH cambio AS (
    SELECT coalesce((SELECT nullif(value,'')::numeric FROM public.platform_settings WHERE key='usd_eur_rate'),0.92) v
  ), risposte AS (
    SELECT r.company_id, r.task_key, date_trunc(v_passo,r.created_at,'Europe/Rome') momento, sum(r.cost_usd)*(SELECT v FROM cambio) costo
    FROM public.ai_router_usage_log r WHERE r.created_at>=v_dal AND r.created_at<v_al AND r.company_id IS NOT NULL GROUP BY 1,2,3
  ), addebiti AS (
    SELECT l.company_id, l.task_key, date_trunc(v_passo,l.created_at,'Europe/Rome') momento, sum(l.cost_real_eur) costo,
      sum(coalesce((l.metadata->>'da_omaggio')::numeric,0)-coalesce((l.metadata->>'rimborso_omaggio')::numeric,0)) omaggio,
      sum(coalesce((l.metadata->>'da_portafoglio')::numeric,0)+coalesce((l.metadata->>'da_ricarica')::numeric,0)-coalesce((l.metadata->>'rimborso_portafoglio')::numeric,0)) portafoglio
    FROM public.ai_call_ledger l WHERE l.created_at>=v_dal AND l.created_at<v_al AND l.company_id IS NOT NULL GROUP BY 1,2,3
  ), scelta AS (
    SELECT company_id, task_key, coalesce(r.costo,0)>coalesce(a.costo,0) dal_router
    FROM (SELECT x.company_id, x.task_key, sum(x.costo) costo FROM risposte x GROUP BY 1,2) r
    FULL JOIN (SELECT x.company_id, x.task_key, sum(x.costo) costo FROM addebiti x GROUP BY 1,2) a USING (company_id,task_key)
  ), tutte AS (
    SELECT r.company_id, r.momento, r.costo, 0::numeric portafoglio, 0::numeric omaggio, 0::numeric render, 0::numeric email FROM risposte r JOIN scelta s USING (company_id,task_key) WHERE s.dal_router
    UNION ALL
    SELECT a.company_id, a.momento, CASE WHEN s.dal_router THEN 0 ELSE a.costo END, a.portafoglio, a.omaggio, 0, 0 FROM addebiti a JOIN scelta s USING (company_id,task_key)
    UNION ALL
    SELECT m.company_id, date_trunc(v_passo,m.ts,'Europe/Rome'), m.cost_real_eur,
      coalesce((m.metadata->>'da_portafoglio')::numeric,0)+coalesce((m.metadata->>'da_ricarica')::numeric,0)-coalesce((m.metadata->>'rimborso_portafoglio')::numeric,0),
      coalesce((m.metadata->>'da_omaggio')::numeric,0)-coalesce((m.metadata->>'rimborso_omaggio')::numeric,0), 0, 0
    FROM public.ai_model_usage_log m WHERE m.ts>=v_dal AND m.ts<v_al AND m.company_id IS NOT NULL
    UNION ALL
    SELECT NULL, date_trunc(v_passo,i.created_at,'Europe/Rome'), i.cost_real_usd*(SELECT v FROM cambio), 0, 0, 0, 0
    FROM public.platform_ai_usage_log i WHERE i.created_at>=v_dal AND i.created_at<v_al
    UNION ALL
    SELECT x.company_id, date_trunc(v_passo,x.quando,'Europe/Rome'), 0, 0, 0, x.render, x.email FROM private.consumi_render_email(v_dal,v_al) x
  )
  SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]') INTO v_valori FROM (
    SELECT t.company_id, t.momento, round(coalesce(sum(t.costo),0),6) costo, round(coalesce(sum(t.portafoglio),0),6) portafoglio, round(coalesce(sum(t.omaggio),0),6) omaggio,
      round(coalesce(sum(t.render),0),6) render, round(coalesce(sum(t.email),0),6) email
    FROM tutte t GROUP BY 1,2 HAVING coalesce(sum(t.costo),0)<>0 OR coalesce(sum(t.portafoglio),0)<>0 OR coalesce(sum(t.omaggio),0)<>0 OR sum(t.render)<>0 OR sum(t.email)<>0
  ) x;
  RETURN jsonb_build_object('dal',v_dal,'al',v_al,'momenti',v_momenti,'valori',v_valori);
END $f$;
REVOKE ALL ON FUNCTION public.admin_consumi_andamento(integer) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.admin_consumi_andamento(integer) TO authenticated;
COMMIT;
