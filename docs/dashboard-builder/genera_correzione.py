import re, sys, hashlib
S, OUT = sys.argv[1], sys.argv[2]
body = open(S + '/get_metric.sql').read()
md5_gm = hashlib.md5(body.encode()).hexdigest()
md5_pp = hashlib.md5(open(S + '/_dashboard_parse_period.sql').read().encode()).hexdigest()
log = []

# Sostituzioni tutte globali e in quest'ordine: le stesse si ripetono in SQL per la prova
# (prova_patch.sql), e l'impronta del risultato deve coincidere.
def sost(vecchio, nuovo_, attese):
    global body
    n = body.count(vecchio); assert n == attese, (vecchio, n)
    body = body.replace(vecchio, nuovo_); log.append((vecchio[:40], n))
def sostre(modello, nuovo_, attese):
    global body
    body, n = re.subn(modello, nuovo_, body); assert n == attese, (modello, n); log.append((modello[:40], n))

# 1. Opportunità vinte: lo stato vero è 'won' e la data è won_at ('closed_won' non esiste: dava sempre 0).
sost("commercial_raw.updated_at", "commercial_raw.@@UA@@", 9)
sost("updated_at", "won_at", 5)
sost("commercial_raw.@@UA@@", "commercial_raw.updated_at", 9)
sost("'closed_won'", "'won'", 3)
# 2. Etichette dei mesi in italiano (lc_time del server è en_US: 'Mon YY' dava «Dec 26»).
MESI = "(ARRAY['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])"
sostre(r"to_char\(date_trunc\('month', ([a-z_.]+)\), 'Mon YY'\)", MESI + r"[EXTRACT(MONTH FROM \1)::int] || to_char(\1, ' YY')", 10)
# 3. Contatti per fonte: la colonna source, non il primo tag raggruppato per l'intero elenco di tag.
sost("COALESCE(NULLIF(tags[1], ''), 'Diretto') AS key", "COALESCE(NULLIF(btrim(source), ''), 'senza_fonte') AS key", 1)
sost("COALESCE(NULLIF(tags[1], ''), 'Diretto') AS label", "COALESCE(NULLIF(btrim(source), ''), 'Senza fonte') AS label", 1)
sost("GROUP BY tags", "GROUP BY 1, 2", 1)
# 4. Appuntamenti: fuori gli annullati e gli slot bloccati; «svolti» anche dallo stato.
sostre(r"(FROM appointments\n\s+WHERE company_id = v_company_id)", r"\1 AND status IS DISTINCT FROM 'annullato' AND cancelled_at IS NULL AND appointment_type IS DISTINCT FROM 'blocked'", 7)
sost("WHERE a.company_id = v_company_id", "WHERE a.company_id = v_company_id AND a.status IS DISTINCT FROM 'annullato' AND a.cancelled_at IS NULL AND a.appointment_type IS DISTINCT FROM 'blocked'", 2)
sost("a.is_completed = true", "@@AC@@", 1)
sost("is_completed = true", "(is_completed = true OR status IN ('completato','presentato'))", 2)
sost("@@AC@@", "(a.is_completed = true OR a.status IN ('completato','presentato'))", 1)
# 5. Classifiche: prima si ordina, poi si taglia (LIMIT senza ORDER BY dava righe a caso, non le prime).
sostre(r"(GROUP BY [^\n]+\n)(\s+)(LIMIT \d+)", r"\1\2ORDER BY 3 DESC\n\2\3", 8)
assert "$fn$" not in body

periodo = r"""DECLARE
  v_period TEXT := COALESCE(p_filters->>'period', 'this_month');
  v_now TIMESTAMPTZ := NOW();
  v_a TEXT := p_filters->>'to';
  -- Un periodo chiuso finisce un istante PRIMA dell'inizio del successivo: le metriche su colonne
  -- data fanno BETWEEN v_from::date AND v_to::date, e con la fine sul confine il «mese scorso»
  -- prendeva anche il primo giorno di questo mese.
  v_istante CONSTANT INTERVAL := INTERVAL '1 microsecond';
BEGIN
  CASE v_period
    WHEN 'today'        THEN from_ts := date_trunc('day', v_now);  to_ts := v_now;
    WHEN 'yesterday'    THEN from_ts := date_trunc('day', v_now - INTERVAL '1 day'); to_ts := date_trunc('day', v_now) - v_istante;
    WHEN 'last_7_days'  THEN from_ts := v_now - INTERVAL '7 days';  to_ts := v_now;
    WHEN 'last_30_days' THEN from_ts := v_now - INTERVAL '30 days'; to_ts := v_now;
    WHEN 'last_90_days' THEN from_ts := v_now - INTERVAL '90 days'; to_ts := v_now;
    WHEN 'this_week'    THEN from_ts := date_trunc('week', v_now);  to_ts := v_now;
    WHEN 'this_month'   THEN from_ts := date_trunc('month', v_now); to_ts := v_now;
    WHEN 'last_month'   THEN from_ts := date_trunc('month', v_now) - INTERVAL '1 month';
                             to_ts   := date_trunc('month', v_now) - v_istante;
    WHEN 'this_quarter' THEN from_ts := date_trunc('quarter', v_now); to_ts := v_now;
    WHEN 'last_quarter' THEN from_ts := date_trunc('quarter', v_now) - INTERVAL '3 months';
                             to_ts   := date_trunc('quarter', v_now) - v_istante;
    WHEN 'this_year'    THEN from_ts := date_trunc('year', v_now);  to_ts := v_now;
    WHEN 'ytd'          THEN from_ts := date_trunc('year', v_now);  to_ts := v_now;
    WHEN 'last_year'    THEN from_ts := date_trunc('year', v_now) - INTERVAL '1 year';
                             to_ts   := date_trunc('year', v_now) - v_istante;
    WHEN 'custom'       THEN
      from_ts := COALESCE((p_filters->>'from')::TIMESTAMPTZ, date_trunc('month', v_now));
      -- «al 31/03» scritto come sola data vuol dire fino alla fine del 31, non fino alla mezzanotte.
      to_ts   := CASE
                   WHEN v_a IS NULL OR v_a = '' THEN v_now
                   WHEN v_a ~ '^\d{4}-\d{2}-\d{2}$' THEN v_a::date + INTERVAL '1 day' - v_istante
                   ELSE v_a::TIMESTAMPTZ
                 END;
    ELSE from_ts := date_trunc('month', v_now); to_ts := v_now;
  END CASE;
  RETURN NEXT;
END"""

sql = f"""-- Dashboard Studio — correzioni ai KPI di get_metric e ai periodi.
-- NON È UNA MIGRAZIONE APPLICATA. Sta fuori da supabase/migrations di proposito: un file lì
-- dentro va in produzione al primo push. Per applicarla: apply_migration, poi riallineare la
-- versione (vedi CLAUDE.md) e solo allora copiare il file in supabase/migrations.
--
-- Generata da una copia byte per byte delle funzioni vive (18/12/2026). Se nel frattempo
-- qualcuno le ha cambiate, il blocco qui sotto ferma tutto invece di sovrascrivere.
--
-- Cosa corregge (solo sostituzione di due funzioni: nessuna riga di dati, nessun permesso):
--   1. Opportunità vinte: cercava lo stato 'closed_won', che non esiste → sempre 0.
--      Ora stato 'won' e data di vittoria (won_at).
--   2. Periodi chiusi (ieri, mese/trimestre/anno scorso): la fine cadeva sull'inizio del
--      periodo successivo e le metriche su colonne data ne prendevano il primo giorno.
--   3. Periodo a mano con «al» scritto come sola data: l'ultimo giorno restava fuori.
--   4. Classifiche (clienti, venditori, fonti): LIMIT senza ORDER BY → righe a caso.
--   5. Contatti per fonte: usava il primo tag raggruppando per l'intero elenco di tag.
--   6. Appuntamenti: contava annullati e slot bloccati; «svolti» ignorava lo stato.
--   7. Etichette dei mesi in italiano.
--   8. _dashboard_parse_period era IMMUTABLE pur usando NOW(): ora STABLE.

DO $guardia$
BEGIN
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.get_metric(text,jsonb,text,text)'::regprocedure) <> '{md5_gm}' THEN
    RAISE EXCEPTION 'get_metric è cambiata dopo il 18/12/2026: rigenerare la correzione dalla versione viva';
  END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public._dashboard_parse_period(jsonb)'::regprocedure) <> '{md5_pp}' THEN
    RAISE EXCEPTION '_dashboard_parse_period è cambiata dopo il 18/12/2026: rigenerare la correzione dalla versione viva';
  END IF;
END
$guardia$;

CREATE OR REPLACE FUNCTION public._dashboard_parse_period(p_filters jsonb)
 RETURNS TABLE(from_ts timestamp with time zone, to_ts timestamp with time zone)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $fn$
{periodo}
$fn$;

CREATE OR REPLACE FUNCTION public.get_metric(p_metric_id text, p_filters jsonb DEFAULT '{{}}'::jsonb, p_aggregation text DEFAULT NULL::text, p_breakdown text DEFAULT 'none'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
{body}
$fn$;

-- I permessi restano quelli di prima (CREATE OR REPLACE non li tocca); ribaditi per chiarezza.
REVOKE ALL ON FUNCTION public.get_metric(text,jsonb,text,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public._dashboard_parse_period(jsonb) FROM PUBLIC, anon;
"""
open(OUT, 'w').write(sql)
for k, v in log: print(f"{k}: {v}")
print('md5 corpo get_metric:', hashlib.md5(body.encode()).hexdigest())
print('md5 corpo periodo:', hashlib.md5(('\n'+periodo+'\n').encode()).hexdigest())
open(S+'/periodo.txt','w').write(periodo)
print(len(sql), 'caratteri')
