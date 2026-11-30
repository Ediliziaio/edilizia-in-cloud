-- L6 — La regola del 15 del mese successivo, e il prospetto dei movimenti a cavallo.
--
-- NORMA, RILETTA SU FONTE PRIMARIA (Normattiva, 30/11/2026)
-- Art. 1 c. 1 DPR 100/1998, testo consolidato in vigore dal 06/08/2024. Il comma ha TRE
-- periodi; il secondo dice alla lettera:
--   «Entro il medesimo termine di cui al periodo precedente può essere esercitato il diritto
--    alla detrazione dell'imposta relativa ai documenti di acquisto ricevuti e annotati entro
--    il 15 del mese successivo a quello di effettuazione dell'operazione, fatta eccezione per
--    i documenti di acquisto relativi ad operazioni effettuate nell'anno precedente.»
--   https://www.normattiva.it/eli/id/1998/04/16/098G0158/CONSOLIDATED
-- Due cose che il testo impone e che prima non facevamo:
--   «RICEVUTI E ANNOTATI»: servono entrambi, quindi conta il più TARDO dei due momenti.
--     Prima guardavamo solo la ricezione: una fattura ricevuta il 10/04 ma annotata il 20/04
--     veniva detratta a marzo, e non si può.
--   «fatta eccezione … anno precedente»: la retro-detrazione non scavalca il 31 dicembre.
--     Questa c'era già, e resta.
--
-- I TRIMESTRALI RESTANO COME PRIMA, E NON PER DIMENTICANZA
-- La domanda §3.1 dell'analisi normativa non si chiude sul testo. Il comma 1-bis estende ai
-- trimestrali su opzione «le disposizioni di cui al comma 1, ULTIMO periodo»; ma l'ultimo
-- periodo del comma 1 non è quello sulla detrazione — è il terzo, che comincia «Il
-- contribuente, qualora richiesto dagli organi dell'Amministrazione finanziaria, fornisce gli
-- elementi…». La frase sulla detrazione è il SECONDO periodo. Letto alla lettera, dunque, il
-- comma 1-bis NON estende ai trimestrali la finestra del 15; le fonti professionali, sulla
-- scorta di una risposta dell'Agenzia del 23/01/2019, dicono il contrario e spostano la
-- finestra al 15 del secondo mese successivo al trimestre. Il testo non scioglie il dubbio e
-- io non lo scioglio: il comportamento dei trimestrali NON è cambiato da questa migrazione
-- (vale la regola mensile, che è la lettera della norma). Va chiesto al commercialista prima
-- di toccarlo. Edilizia Scavolo è mensile, quindi i suoi dati non rispondono alla domanda.
--
-- COSA CAMBIA, IN CONCRETO
-- Due date per ogni acquisto, distinte e dedotte quando nessuno le ha confermate:
--   competenza    = `data_competenza_iva`, altrimenti la data della fattura;
--   registrazione = `data_registrazione_iva`, altrimenti la data del protocollo IVA,
--                   altrimenti la ricezione (SdI o dichiarata), altrimenti la data della
--                   fattura.
-- Con le colonne nuove vuote e senza protocollo, la registrazione dedotta è la ricezione: cioè
-- esattamente quello che la vista faceva prima. Misurato su tutte le 19.950 fatture ricevute
-- di produzione: ZERO documenti cambiano mese di detrazione. Nessuna liquidazione già
-- calcolata si muove (ottobre 2026 di Edilizia Scavolo: VP3 128.509,66 e VP5 20.309,76, come
-- prima e come dopo).
--
-- NESSUNA MIGRAZIONE DI DATI
-- Le quattro colonne nascono nullable e senza default: metadati, nessuna riscrittura delle
-- 19.950 righe (438 MB) — che è la trappola della sezione «Migrazioni che toccano i dati» del
-- CLAUDE.md. La competenza si SALVA solo quando qualcuno la conferma, con
-- `iva_competenza_salva`, che rifiuta se il periodo da cui esce o quello in cui entra è già
-- dentro una LIPE confermata.
--
-- IL PROSPETTO
-- `iva_movimenti_a_cavallo(azienda, dal, al)` dà i due elenchi che lo studio stampa accanto
-- alla liquidazione: competenza nel periodo e registrazione fuori; registrazione nel periodo e
-- competenza fuori. Per documento: imponibile, imposta, le due date e la data in cui la
-- detrazione cade davvero; in coda il riepilogo per numerazione IVA.
--
-- COLLAUDO SU MARZO 2026 — SU DATI SINTETICI, E LO DICO
-- I dati veri di Edilizia Scavolo NON permettono di riprodurre marzo: le 69 fatture di quel
-- mese sono gusci senza riepilogo IVA (526 documenti così da gennaio a luglio), e la
-- liquidazione di marzo torna tutta a zero. Quindi i totali dello studio sono stati riprodotti
-- su dati sintetici, inseriti in una transazione annullata:
--   competenza nel periodo, registrazione fuori (12 fatture del 31/03 annotate il 15/04)
--     12 documenti — 122.589,14 di imponibile — 26.969,63 di imposta   = i totali dello studio
--   registrazione nel periodo, competenza fuori (9 fatture del 20/02 annotate il 10/03)
--      9 documenti — 109.051,31 di imponibile — 23.553,46 di imposta   = i totali dello studio
-- Lo studio elenca 12 documenti nel primo elenco, come noi; del secondo non conosciamo il
-- numero di documenti, solo i totali, che tornano. La prova sui dati veri resta impossibile
-- finché i riepiloghi IVA di gennaio-luglio non ci sono: è l'incarico di bonifica, non questo.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

ALTER TABLE public.fatture_ricevute
  ADD COLUMN IF NOT EXISTS data_competenza_iva date,
  ADD COLUMN IF NOT EXISTS data_registrazione_iva date,
  ADD COLUMN IF NOT EXISTS competenza_iva_confermata_da uuid,
  ADD COLUMN IF NOT EXISTS competenza_iva_confermata_at timestamptz;

COMMENT ON COLUMN public.fatture_ricevute.data_competenza_iva IS
  'Data di competenza IVA (effettuazione) confermata a mano. NULL = si deduce dalla data della fattura.';
COMMENT ON COLUMN public.fatture_ricevute.data_registrazione_iva IS
  'Data di annotazione sul registro IVA confermata a mano. NULL = si deduce dal protocollo, poi dalla ricezione, poi dalla data della fattura.';

CREATE OR REPLACE FUNCTION public.iva_competenza_il(p_data_fattura date, p_salvata date)
RETURNS date LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $fn$
  SELECT coalesce(p_salvata, p_data_fattura);
$fn$;

CREATE OR REPLACE FUNCTION public.iva_registrazione_il(
  p_salvata date, p_protocollo date, p_ricevuta_il timestamptz, p_data_fattura date)
RETURNS date LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $fn$
  SELECT coalesce(p_salvata, p_protocollo,
                  (p_ricevuta_il AT TIME ZONE 'Europe/Rome')::date, p_data_fattura);
$fn$;

-- Il 2-arg resta com'è: lo usa l'impianto di prova PGlite e non si tocca senza bisogno.
CREATE OR REPLACE FUNCTION public.data_detrazione_iva(
  p_competenza date, p_ricevuta_il timestamptz, p_registrata_il date)
RETURNS date LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $fn$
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
$fn$;

COMMENT ON FUNCTION public.data_detrazione_iva(date, timestamptz, date) IS
  'Art. 1 c. 1 secondo periodo DPR 100/1998, riletto su Normattiva: si detrae nel periodo dell''operazione l''imposta dei documenti RICEVUTI E ANNOTATI entro il 15 del mese successivo, «fatta eccezione per i documenti di acquisto relativi ad operazioni effettuate nell''anno precedente». Serve il più tardo dei due momenti: ricevere non basta.';

REVOKE ALL ON FUNCTION public.iva_competenza_il(date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.iva_registrazione_il(date, date, timestamptz, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.data_detrazione_iva(date, timestamptz, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.iva_competenza_il(date, date) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.iva_registrazione_il(date, date, timestamptz, date) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.data_detrazione_iva(date, timestamptz, date) TO authenticated, service_role;

CREATE OR REPLACE VIEW public.fatture_ricevute_periodo_iva AS
 SELECT f.id, f.company_id, f.numero_fattura, f.data_fattura, f.data_ricezione_sdi,
    data_detrazione_iva(
      iva_competenza_il(f.data_fattura, f.data_competenza_iva),
      ricezione_iva_il(f.data_ricezione_sdi, f.ricezione_dichiarata_il),
      iva_registrazione_il(f.data_registrazione_iva, px.prot,
        ricezione_iva_il(f.data_ricezione_sdi, f.ricezione_dichiarata_il), f.data_fattura)
    ) AS data_detrazione,
    f.tipo_documento, f.cedente_ragione_sociale, f.imponibile_totale, f.iva_totale, f.totale_documento,
        CASE WHEN iva_ha_riepilogo(f.riepilogo_iva) THEN f.riepilogo_iva ELSE rr.riepilogo END AS riepilogo_iva,
    f.stato, f.aliquota_reverse_charge, f.ricezione_dichiarata_il,
    ricezione_iva_origine(f.data_fattura, f.data_ricezione_sdi, f.ricezione_dichiarata_il) AS ricezione_origine,
    iva_ricevuta_e_integrazione(f.tipo_documento) AS integrazione,
    f.cedente_piva, f.detraibilita_percentuale,
    iva_competenza_il(f.data_fattura, f.data_competenza_iva) AS data_competenza,
    iva_registrazione_il(f.data_registrazione_iva, px.prot,
      ricezione_iva_il(f.data_ricezione_sdi, f.ricezione_dichiarata_il), f.data_fattura) AS data_registrazione,
    (f.data_competenza_iva IS NOT NULL) AS competenza_confermata
   FROM fatture_ricevute f
     LEFT JOIN LATERAL (
       SELECT (SELECT p.data_registrazione FROM iva_protocolli p
                WHERE p.company_id = f.company_id AND p.lato = 'acquisti'
                  AND p.documento_id = f.id AND p.annullato_il IS NULL
                LIMIT 1) AS prot
     ) px ON true
     LEFT JOIN LATERAL ( WITH r AS (
                 SELECT CASE WHEN btrim(x.value ->> 'aliquota_iva'::text) ~ '^-?[0-9]+(\.[0-9]+)?$'::text
                             THEN btrim(x.value ->> 'aliquota_iva'::text)::numeric ELSE NULL::numeric END AS aliq,
                    NULLIF(COALESCE(x.value ->> 'natura'::text, x.value ->> 'natura_iva'::text), ''::text) AS nat,
                    num_da_json(x.value ->> 'imponibile'::text) AS imp,
                    num_da_json(x.value ->> 'imposta'::text) AS iva
                   FROM jsonb_array_elements(CASE WHEN jsonb_typeof(f.righe) = 'array'::text THEN f.righe
                        ELSE '[]'::jsonb END) x(value)
                ), g AS (SELECT r.aliq, r.nat, sum(r.imp) AS imp, sum(r.iva) AS iva FROM r GROUP BY r.aliq, r.nat
                ), t AS (SELECT count(*) AS n, count(*) FILTER (WHERE g.aliq IS NULL) AS nulle,
                    sum(g.imp) AS s_imp, sum(g.iva) AS s_iva FROM g
                ), o AS (SELECT g.aliq, g.nat, g.imp, g.iva,
                    row_number() OVER (ORDER BY (abs(g.iva)) DESC, (abs(g.imp)) DESC,
                      ((iva_aliquota_testo(g.aliq) || '|'::text) || COALESCE(g.nat, ''::text))) AS rn FROM g)
         SELECT CASE WHEN t.n > 0 AND t.nulle = 0
                   AND abs(t.s_imp - COALESCE(f.imponibile_totale, 0::numeric)) < 0.05
                   AND abs(t.s_iva - COALESCE(f.iva_totale, 0::numeric)) < 0.05
                 THEN ( SELECT jsonb_agg(jsonb_build_object('aliquota', iva_aliquota_testo(o.aliq),
                          'natura', o.nat, 'imponibile', round(o.imp + CASE WHEN o.rn = 1
                            THEN COALESCE(f.imponibile_totale, 0::numeric) - t.s_imp ELSE 0::numeric END, 2),
                          'imposta', round(o.iva + CASE WHEN o.rn = 1
                            THEN COALESCE(f.iva_totale, 0::numeric) - t.s_iva ELSE 0::numeric END, 2),
                          'fonte', 'righe') ORDER BY o.aliq, (COALESCE(o.nat, ''::text))) AS jsonb_agg FROM o)
                 ELSE NULL::jsonb END AS riepilogo
           FROM t) rr ON true;

-- CREATE OR REPLACE VIEW non conserva security_invoker: va rimesso, sempre.
ALTER VIEW public.fatture_ricevute_periodo_iva SET (security_invoker = true);
GRANT SELECT ON public.fatture_ricevute_periodo_iva TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.iva_movimenti_a_cavallo(
  p_company_id uuid, p_dal date, p_al date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE v_out jsonb;
BEGIN
  IF public.contabilita_puo_leggere(p_company_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  IF p_dal IS NULL OR p_al IS NULL OR p_al < p_dal THEN
    RAISE EXCEPTION 'periodo non valido: % – %', p_dal, p_al USING ERRCODE = '22023';
  END IF;
  WITH f AS (
    SELECT r.id, r.numero_fattura, r.cedente_ragione_sociale AS fornitore, r.data_fattura,
           public.iva_competenza_il(r.data_fattura, r.data_competenza_iva) AS data_competenza,
           public.iva_registrazione_il(r.data_registrazione_iva, pr.data_registrazione,
             public.ricezione_iva_il(r.data_ricezione_sdi, r.ricezione_dichiarata_il),
             r.data_fattura) AS data_registrazione,
           public.data_detrazione_iva(
             public.iva_competenza_il(r.data_fattura, r.data_competenza_iva),
             public.ricezione_iva_il(r.data_ricezione_sdi, r.ricezione_dichiarata_il),
             public.iva_registrazione_il(r.data_registrazione_iva, pr.data_registrazione,
               public.ricezione_iva_il(r.data_ricezione_sdi, r.ricezione_dichiarata_il),
               r.data_fattura)) AS data_detrazione,
           round(coalesce(r.imponibile_totale, 0), 2) AS imponibile,
           round(coalesce(r.iva_totale, 0), 2) AS imposta,
           coalesce(sz.codice || ' — ' || sz.nome, 'senza numerazione IVA') AS numerazione
      FROM public.fatture_ricevute r
      LEFT JOIN public.iva_protocolli pr
             ON pr.company_id = r.company_id AND pr.lato = 'acquisti'
            AND pr.documento_id = r.id AND pr.annullato_il IS NULL
      LEFT JOIN public.iva_sezionali sz ON sz.id = pr.sezionale_id
     WHERE r.company_id = p_company_id
       AND r.stato IN ('non_letta', 'letta', 'contabilizzata')
       AND r.data_fattura >= (p_dal - interval '25 months')::date
       AND r.data_fattura <= (p_al + interval '25 months')::date
  ),
  dentro AS (
    SELECT *, (data_competenza BETWEEN p_dal AND p_al) AS comp_dentro,
              (data_registrazione BETWEEN p_dal AND p_al) AS reg_dentro FROM f
  ),
  elenchi AS (
    SELECT 'competenza_dentro_registrazione_fuori'::text AS lista, *
      FROM dentro WHERE comp_dentro AND NOT reg_dentro
    UNION ALL
    SELECT 'registrazione_dentro_competenza_fuori'::text, *
      FROM dentro WHERE reg_dentro AND NOT comp_dentro
  )
  SELECT jsonb_build_object(
    'periodo', jsonb_build_object('dal', p_dal, 'al', p_al),
    'norma', 'Art. 1 c. 1 secondo periodo DPR 100/1998: entro il termine del 16 si detrae l''imposta dei documenti di acquisto ricevuti e annotati entro il 15 del mese successivo a quello di effettuazione, fatta eccezione per i documenti relativi a operazioni effettuate nell''anno precedente.',
    'liste', coalesce((
      SELECT jsonb_object_agg(e.lista, jsonb_build_object(
               'documenti', e.n, 'imponibile', e.imp, 'imposta', e.iva,
               'righe', e.righe, 'per_numerazione', e.num))
        FROM (SELECT lista, count(*) AS n, round(sum(imponibile), 2) AS imp, round(sum(imposta), 2) AS iva,
                 jsonb_agg(jsonb_build_object('id', id, 'numero', numero_fattura, 'fornitore', fornitore,
                   'data_fattura', data_fattura, 'data_competenza', data_competenza,
                   'data_registrazione', data_registrazione, 'data_detrazione', data_detrazione,
                   'imponibile', imponibile, 'imposta', imposta, 'numerazione', numerazione)
                   ORDER BY data_competenza, numero_fattura) AS righe,
                 (SELECT jsonb_agg(jsonb_build_object('numerazione', q.numerazione, 'documenti', q.n,
                           'imponibile', q.imp, 'imposta', q.iva) ORDER BY q.numerazione)
                    FROM (SELECT numerazione, count(*) AS n, round(sum(imponibile), 2) AS imp,
                                 round(sum(imposta), 2) AS iva
                            FROM elenchi e2 WHERE e2.lista = e1.lista GROUP BY numerazione) q) AS num
                FROM elenchi e1 GROUP BY lista) e
      ), '{}'::jsonb)
  ) INTO v_out;
  RETURN v_out;
END;
$fn$;

COMMENT ON FUNCTION public.iva_movimenti_a_cavallo(uuid, date, date) IS
  'I due elenchi che lo studio stampa: competenza nel periodo e registrazione fuori, registrazione nel periodo e competenza fuori. Per documento imponibile, imposta e la data in cui la detrazione cade davvero; in coda il riepilogo per numerazione IVA.';

REVOKE ALL ON FUNCTION public.iva_movimenti_a_cavallo(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.iva_movimenti_a_cavallo(uuid, date, date) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.iva_competenza_salva(
  p_fattura_id uuid, p_competenza date DEFAULT NULL, p_registrazione date DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE
  v_company uuid;
  v_data date;
  v_prima date;
  v_bloccata date;
BEGIN
  SELECT company_id, data_fattura,
         public.iva_competenza_il(data_fattura, data_competenza_iva)
    INTO v_company, v_data, v_prima
    FROM public.fatture_ricevute WHERE id = p_fattura_id;
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'fattura inesistente: %', p_fattura_id USING ERRCODE = '22023';
  END IF;
  IF public.contabilita_puo_scrivere(v_company) IS NOT TRUE THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  IF p_competenza IS NOT NULL AND abs(p_competenza - v_data) > 800 THEN
    RAISE EXCEPTION 'la competenza % è troppo lontana dalla data della fattura (%): oltre il termine che la detrazione concede',
      p_competenza, v_data USING ERRCODE = '22023';
  END IF;
  IF p_competenza IS NOT NULL AND p_registrazione IS NOT NULL AND p_registrazione < p_competenza THEN
    RAISE EXCEPTION 'la registrazione (%) non può precedere la competenza (%)',
      p_registrazione, p_competenza USING ERRCODE = '22023';
  END IF;
  SELECT min(d) INTO v_bloccata FROM (
    SELECT unnest(ARRAY[v_prima, coalesce(p_competenza, v_data)]) AS d) s
   WHERE EXISTS (
     SELECT 1 FROM public.fiscal_reports fr
      WHERE fr.company_id = v_company AND fr.report_type = 'lipe'
        AND s.d BETWEEN fr.period_start AND fr.period_end
        AND fr.status IN ('reviewed_commercialista', 'submitted', 'accepted_ade'));
  IF v_bloccata IS NOT NULL THEN
    RAISE EXCEPTION 'il periodo del % è già in una LIPE confermata: la competenza non si sposta da qui',
      to_char(v_bloccata, 'DD/MM/YYYY') USING ERRCODE = '42501';
  END IF;
  UPDATE public.fatture_ricevute
     SET data_competenza_iva = p_competenza,
         data_registrazione_iva = p_registrazione,
         competenza_iva_confermata_da = auth.uid(),
         competenza_iva_confermata_at = now()
   WHERE id = p_fattura_id;
  RETURN p_fattura_id;
END;
$fn$;

COMMENT ON FUNCTION public.iva_competenza_salva(uuid, date, date) IS
  'Conferma a mano competenza e data di registrazione IVA di un acquisto. Passare NULL torna al valore dedotto. Rifiuta se il periodo di partenza o di arrivo è già in una LIPE confermata.';

REVOKE ALL ON FUNCTION public.iva_competenza_salva(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.iva_competenza_salva(uuid, date, date) TO authenticated, service_role;
