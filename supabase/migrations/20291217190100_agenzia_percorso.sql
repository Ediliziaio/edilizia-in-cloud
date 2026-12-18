-- Area agenzia, percorso dal lead all'ordine (rivista e applicata il 17/12/2026; scritta come
-- proposta in docs/sql-proposte/20291216172000_agenzia_percorso.sql). Va dopo
-- 20291216170000_quadro_studio_e_agenzia (usa agenzia_pretendi, agenzia_periodo_valido,
-- agenzia_lead_stato, agenzia_campagne).
--
-- Correzione in revisione: il valore degli ordini (orders.total_amount) è protetto, il ruolo
-- authenticated non ha il GRANT di colonna e orders_visibili lo mostra solo con il diritto
-- «amounts» di private.office_diritti_commessa_visibile. Questa funzione gira da proprietario:
-- senza quel diritto il numero degli ordini resta, il valore no (valore_ordini nullo e
-- importi_ordini = false nel risultato).
--
-- Il percorso dal lead all'ordine di UN cliente, campagna per campagna, in due letture:
--
--   coorte   «Cosa hanno prodotto i lead di quel periodo?» I lead arrivati fra p_dal e p_al,
--            seguiti per p_finestra giorni ciascuno, anche oltre la fine del periodo.
--            Un lead di gennaio con ordine a marzo resta a gennaio, se è nella finestra.
--   periodo  «Cosa è successo in quel periodo?» Ogni passo contato per la data del SUO
--            evento, anche per lead arrivati prima.
--
-- L'unità è la persona: un lead con due sopralluoghi e tre revisioni dello stesso preventivo
-- conta una volta in ogni passo. Gli ordini invece si contano per ordine: due ordini
-- distinti della stessa persona restano due.
--
-- Passi e definizioni:
--   lead        contatti arrivati nel periodo (esclusi import freddi e anagrafiche da fattura)
--   contattati  prima azione di una persona registrata (agenzia_lead_stato), dentro la finestra
--   fissati     almeno un appuntamento prenotato (non slot bloccati), anche se poi annullato
--   svolti      almeno un appuntamento con esito di incontro avvenuto, data già passata
--   senza_esito appuntamenti passati ancora «confermato»/«in attesa»: non sono assenze
--   preventivi  almeno un preventivo non in bozza, legato al contatto o a una sua opportunità
--   ordini      ordini non in bozza legati al lead via opportunità o preventivo (non c'è
--               contact_id sugli ordini); valore = somma di total_amount, una volta per ordine
--   vinte       opportunità vinte (valore dell'opportunità): per chi non usa gli ordini
--   spesa       spesa delle campagne nei giorni del periodo, una volta per campagna e giorno
-- «Validi» e «qualificati» non sono registrati in modo uniforme: non si inventano.
--
-- ordini_scollegati: ordini del periodo senza opportunità né preventivo. Non si possono
-- attribuire a nessuna campagna e si dichiarano, non si spalmano.

SET LOCAL lock_timeout = '3s';

CREATE OR REPLACE FUNCTION public.agenzia_percorso(p_azienda uuid, p_dal date, p_al date, p_modo text DEFAULT 'coorte', p_finestra integer DEFAULT 90)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_da timestamptz := p_dal::timestamp AT TIME ZONE 'Europe/Rome';
  v_a timestamptz := (p_al + 1)::timestamp AT TIME ZONE 'Europe/Rome';
  v_oggi date := (now() AT TIME ZONE 'Europe/Rome')::date;
  v_fin interval;
  v_out jsonb;
  v_importi boolean;
BEGIN
  PERFORM private.agenzia_pretendi(p_azienda);
  PERFORM private.agenzia_periodo_valido(p_dal, p_al);
  IF p_modo NOT IN ('coorte', 'periodo') OR p_finestra NOT IN (30, 60, 90, 180) THEN
    RAISE EXCEPTION 'Lettura non valida' USING ERRCODE = '22023';
  END IF;
  v_fin := make_interval(days => p_finestra);
  v_importi := coalesce((private.office_diritti_commessa_visibile(p_azienda) ->> 'amounts')::boolean, false);

  WITH base AS MATERIALIZED (
    -- coorte: solo i lead del periodo. periodo: anche i lead vecchi con un evento nel periodo.
    SELECT mc.id, mc.created_at, mc.created_at >= v_da AND mc.created_at < v_a AS nuovo,
           coalesce(nullif(btrim(mc.meta_campaign_id), ''), nullif(btrim(mc.google_campaign_id), ''), nullif(btrim(mc.attr_campaign), '')) AS k,
           nullif(btrim(mc.attr_campaign), '') AS nome,
           CASE WHEN nullif(btrim(mc.meta_campaign_id), '') IS NOT NULL THEN 'meta' WHEN nullif(btrim(mc.google_campaign_id), '') IS NOT NULL THEN 'google'
                ELSE private.agenzia_canale(mc.source, mc.source_channel, mc.meta_lead_id, mc.fbclid, mc.gclid) END AS canale,
           CASE WHEN p_modo = 'coorte' THEN mc.created_at ELSE v_da END AS w_da,
           CASE WHEN p_modo = 'coorte' THEN least(mc.created_at + v_fin, now()) ELSE least(v_a, now()) END AS w_a
      FROM public.marketing_contacts mc
     WHERE mc.company_id = p_azienda AND mc.deleted_at IS NULL
       AND coalesce(mc.source, '') NOT ILIKE 'fatturazione%'
       AND coalesce(mc.source_channel, '') NOT IN ('cold_import', 'cliente_servizio')
       AND ((mc.created_at >= v_da AND mc.created_at < v_a)
         OR (p_modo = 'periodo' AND (
              EXISTS (SELECT 1 FROM public.appointments p WHERE p.company_id = p_azienda AND p.contact_id = mc.id
                       AND ((p.created_at >= v_da AND p.created_at < v_a) OR (p.appointment_date BETWEEN p_dal AND p_al)))
           OR EXISTS (SELECT 1 FROM public.quotes q WHERE q.company_id = p_azienda AND q.contact_id = mc.id AND q.deleted_at IS NULL
                       AND coalesce(q.sent_at, q.created_at) >= v_da AND coalesce(q.sent_at, q.created_at) < v_a)
           OR EXISTS (SELECT 1 FROM public.marketing_opportunities o WHERE o.company_id = p_azienda AND o.contact_id = mc.id AND o.deleted_at IS NULL
                       AND ((o.won_at >= v_da AND o.won_at < v_a)
                         OR EXISTS (SELECT 1 FROM public.orders r WHERE r.company_id = p_azienda AND r.opportunity_id = o.id AND r.created_at >= v_da AND r.created_at < v_a)
                         OR EXISTS (SELECT 1 FROM public.quotes q WHERE q.company_id = p_azienda AND q.opportunity_id = o.id AND q.deleted_at IS NULL
                                     AND coalesce(q.sent_at, q.created_at) >= v_da AND coalesce(q.sent_at, q.created_at) < v_a))))))
  ),
  stato AS (
    SELECT s.contact_id, s.prima_azione FROM private.agenzia_lead_stato(ARRAY[p_azienda], v_da, v_a) s
  ),
  opp AS MATERIALIZED (
    SELECT o.id, o.contact_id, o.status, o.won_at, private.commercial_reporting_value(o.company_id, o.id, o.value) AS valore
      FROM public.marketing_opportunities o JOIN base b ON b.id = o.contact_id
     WHERE o.company_id = p_azienda AND o.deleted_at IS NULL
  ),
  quo AS MATERIALIZED (
    SELECT DISTINCT q.id, coalesce(q.contact_id, op.contact_id) AS contact_id, coalesce(q.sent_at, q.created_at) AS quando
      FROM public.quotes q LEFT JOIN opp op ON op.id = q.opportunity_id
     WHERE q.company_id = p_azienda AND q.deleted_at IS NULL AND coalesce(q.status, '') <> 'bozza'
       AND (q.contact_id IN (SELECT id FROM base) OR op.id IS NOT NULL)
  ),
  ord AS MATERIALIZED (
    SELECT DISTINCT ON (r.id) r.id, coalesce(op.contact_id, qq.contact_id) AS contact_id, r.created_at, CASE WHEN v_importi THEN coalesce(r.total_amount, 0) END AS valore
      FROM public.orders r
      LEFT JOIN opp op ON op.id = r.opportunity_id
      LEFT JOIN public.quotes qq ON qq.id = r.quote_id AND qq.company_id = p_azienda
     WHERE r.company_id = p_azienda AND r.deleted_at IS NULL AND coalesce(r.status, '') <> 'bozza'
       AND coalesce(op.contact_id, qq.contact_id) IN (SELECT id FROM base)
     ORDER BY r.id
  ),
  per_lead AS (
    SELECT b.id, b.k, b.nome, b.canale, b.nuovo,
           b.nuovo AND st.prima_azione IS NOT NULL AND st.prima_azione < b.w_a AS contattato,
           EXISTS (SELECT 1 FROM public.appointments p WHERE p.company_id = p_azienda AND p.contact_id = b.id AND NOT coalesce(p.is_blocked_slot, false)
                    AND p.created_at >= b.w_da AND p.created_at < b.w_a) AS fissato,
           EXISTS (SELECT 1 FROM public.appointments p WHERE p.company_id = p_azienda AND p.contact_id = b.id AND NOT coalesce(p.is_blocked_slot, false)
                    AND p.appointment_date >= (b.w_da AT TIME ZONE 'Europe/Rome')::date AND p.appointment_date < (b.w_a AT TIME ZONE 'Europe/Rome')::date
                    AND p.appointment_date <= v_oggi
                    AND (coalesce(p.is_completed, false) OR p.status IN ('completato', 'presentato', 'da_preventivare', 'preventivo_inviato', 'perso', 'non_qualificato'))) AS svolto,
           (SELECT count(*) FROM public.appointments p WHERE p.company_id = p_azienda AND p.contact_id = b.id AND NOT coalesce(p.is_blocked_slot, false)
                    AND p.appointment_date >= (b.w_da AT TIME ZONE 'Europe/Rome')::date AND p.appointment_date < least((b.w_a AT TIME ZONE 'Europe/Rome')::date, v_oggi)
                    AND NOT coalesce(p.is_completed, false) AND coalesce(p.status, '') IN ('confermato', 'in_attesa', '')) AS senza_esito,
           EXISTS (SELECT 1 FROM quo q WHERE q.contact_id = b.id AND q.quando >= b.w_da AND q.quando < b.w_a) AS preventivo,
           (SELECT count(*) FROM ord r WHERE r.contact_id = b.id AND r.created_at >= b.w_da AND r.created_at < b.w_a) AS ordini,
           (SELECT sum(r.valore) FROM ord r WHERE r.contact_id = b.id AND r.created_at >= b.w_da AND r.created_at < b.w_a) AS valore_ordini,
           (SELECT count(*) FROM opp o WHERE o.contact_id = b.id AND o.status = 'won' AND o.won_at >= b.w_da AND o.won_at < b.w_a) AS vinte,
           (SELECT coalesce(sum(o.valore), 0) FROM opp o WHERE o.contact_id = b.id AND o.status = 'won' AND o.won_at >= b.w_da AND o.won_at < b.w_a) AS valore_vinte
      FROM base b LEFT JOIN stato st ON st.contact_id = b.id
  ),
  gruppi AS (
    SELECT coalesce(l.k, '') AS k, max(l.nome) AS nome, max(l.canale) AS canale,
           count(*) FILTER (WHERE l.nuovo) AS lead, count(*) FILTER (WHERE l.contattato) AS contattati,
           count(*) FILTER (WHERE l.fissato) AS fissati, count(*) FILTER (WHERE l.svolto) AS svolti, sum(l.senza_esito) AS senza_esito,
           count(*) FILTER (WHERE l.preventivo) AS preventivi, sum(l.ordini) AS ordini, count(*) FILTER (WHERE l.ordini > 0) AS clienti,
           sum(l.valore_ordini) AS valore_ordini, sum(l.vinte) AS vinte, sum(l.valore_vinte) AS valore_vinte
      FROM per_lead l GROUP BY coalesce(l.k, '')
  ),
  spe AS (SELECT c.chiave, c.campagna, c.canale, c.spesa FROM private.agenzia_campagne(ARRAY[p_azienda], p_dal, p_al) c WHERE c.spesa IS NOT NULL)
  SELECT jsonb_build_object(
    'modo', p_modo, 'finestra', p_finestra, 'osservato_il', now(), 'importi_ordini', v_importi,
    'lead', (SELECT count(*) FROM base WHERE nuovo),
    -- Coorte matura: tutti i lead hanno finito la loro finestra. Prima, i numeri possono solo salire.
    'maturi', CASE WHEN p_modo = 'coorte' THEN (SELECT count(*) FROM base WHERE nuovo AND created_at + v_fin <= now()) END,
    'ordini_scollegati', (SELECT count(*) FROM public.orders r WHERE r.company_id = p_azienda AND r.deleted_at IS NULL AND coalesce(r.status, '') <> 'bozza'
                            AND r.opportunity_id IS NULL AND r.quote_id IS NULL AND r.created_at >= v_da AND r.created_at < v_a),
    'righe', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'chiave', nullif(coalesce(g.k, s.chiave), ''), 'campagna', coalesce(s.campagna, g.nome, nullif(g.k, ''), 'Senza campagna'),
        'canale', coalesce(s.canale, g.canale), 'spesa', s.spesa,
        'lead', coalesce(g.lead, 0), 'contattati', coalesce(g.contattati, 0), 'fissati', coalesce(g.fissati, 0), 'svolti', coalesce(g.svolti, 0),
        'senza_esito', coalesce(g.senza_esito, 0), 'preventivi', coalesce(g.preventivi, 0), 'ordini', coalesce(g.ordini, 0), 'clienti', coalesce(g.clienti, 0),
        'valore_ordini', CASE WHEN v_importi THEN coalesce(g.valore_ordini, 0) END, 'vinte', coalesce(g.vinte, 0), 'valore_vinte', coalesce(g.valore_vinte, 0))
        ORDER BY coalesce(s.spesa, 0) DESC, coalesce(g.lead, 0) DESC)
      FROM gruppi g FULL JOIN spe s ON s.chiave = g.k), '[]')
  ) INTO v_out;
  RETURN v_out;
END;
$function$;

REVOKE ALL ON FUNCTION public.agenzia_percorso(uuid, date, date, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agenzia_percorso(uuid, date, date, text, integer) TO authenticated;
