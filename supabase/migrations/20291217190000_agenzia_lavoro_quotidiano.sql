-- Area agenzia, lavoro quotidiano (rivista e applicata il 17/12/2026; scritta come proposta
-- in docs/sql-proposte/20291216171000_agenzia_lavoro_quotidiano.sql). Va dopo
-- 20291216170000_quadro_studio_e_agenzia, di cui usa le funzioni private agenzia_*.
-- Le cinque tabelle non esistevano (controllato il 17/12): niente CREATE TABLE a vuoto.
--
-- Il lavoro quotidiano dell'agenzia: lead e campagne di tutti i clienti, obiettivi
-- e budget, report salvati, attività. Le tabelle sono chiuse: si entra solo dalle
-- funzioni qui sotto, che ogni volta ricontrollano l'accesso al cliente. Tolto
-- l'accesso, spariscono anche obiettivi, report e attività di quel cliente.
--
-- «Agenzia» = l'azienda di casa di chi è entrato (profiles.company_id): i colleghi
-- vedono lo stesso lavoro, il cliente no. Chi non ha un'azienda di casa lavora da solo.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE TABLE IF NOT EXISTS public.agenzia_clienti (
  agenzia_id uuid NOT NULL,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  referente_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  note text CHECK (length(note) <= 4000),
  aggiornato_il timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (agenzia_id, company_id)
);

-- Un obiettivo vale dal suo mese finché non ne arriva uno nuovo: cambiare dicembre
-- non riscrive il giudizio su novembre.
CREATE TABLE IF NOT EXISTS public.agenzia_obiettivi (
  agenzia_id uuid NOT NULL,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  mese date NOT NULL CHECK (extract(day FROM mese) = 1),
  lead integer CHECK (lead > 0),
  costo_lead numeric(10,2) CHECK (costo_lead > 0),
  budget numeric(12,2) CHECK (budget > 0),
  vendite integer CHECK (vendite > 0),
  aggiornato_il timestamptz NOT NULL DEFAULT now(),
  aggiornato_da uuid,
  PRIMARY KEY (agenzia_id, company_id, mese)
);

CREATE TABLE IF NOT EXISTS public.agenzia_report (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agenzia_id uuid NOT NULL,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  dal date NOT NULL,
  al date NOT NULL CHECK (al >= dal),
  commento text NOT NULL DEFAULT '' CHECK (length(commento) <= 8000),
  dati jsonb NOT NULL,
  salvato_da uuid,
  salvato_il timestamptz NOT NULL DEFAULT now(),
  UNIQUE (agenzia_id, company_id, dal, al)
);

-- Il logo sta nella riga, già rimpicciolito dal browser: niente bucket da aprire.
CREATE TABLE IF NOT EXISTS public.agenzia_marchi (
  agenzia_id uuid PRIMARY KEY,
  nome text NOT NULL CHECK (length(btrim(nome)) BETWEEN 1 AND 120),
  contatti text CHECK (length(contatti) <= 300),
  logo text CHECK (length(logo) <= 300000 AND logo ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'),
  aggiornato_il timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.agenzia_attivita (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agenzia_id uuid NOT NULL,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  titolo text NOT NULL CHECK (length(btrim(titolo)) BETWEEN 1 AND 200),
  note text CHECK (length(note) <= 4000),
  scadenza date,
  -- Il giorno da cui contano le ripetizioni: il 31 torna 31 anche dopo febbraio.
  partenza date,
  ripete text NOT NULL DEFAULT 'mai' CHECK (ripete IN ('mai', 'settimana', 'mese')),
  assegnata_a uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  creata_da uuid,
  creata_il timestamptz NOT NULL DEFAULT now(),
  fatta_il timestamptz,
  fatta_da uuid,
  CHECK (ripete = 'mai' OR scadenza IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS agenzia_attivita_elenco_idx ON public.agenzia_attivita (agenzia_id, company_id, scadenza);
-- La prossima di un'attività ripetuta nasce una volta sola, anche con due clic.
ALTER TABLE public.agenzia_attivita ADD COLUMN IF NOT EXISTS nata_da uuid REFERENCES public.agenzia_attivita(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS agenzia_attivita_nata_da_idx ON public.agenzia_attivita (nata_da) WHERE nata_da IS NOT NULL;

ALTER TABLE public.agenzia_clienti ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agenzia_obiettivi ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agenzia_report ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agenzia_marchi ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agenzia_attivita ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agenzia_clienti, public.agenzia_obiettivi, public.agenzia_report, public.agenzia_marchi, public.agenzia_attivita FROM PUBLIC, anon, authenticated;

-- ─── Chi sono e con chi lavoro ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION private.agenzia_mia()
RETURNS uuid
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v_mia uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM private.agenzia_aziende() a WHERE a.livello = 'completo') THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  SELECT coalesce(p.company_id, p.id) INTO v_mia FROM public.profiles p WHERE p.id = auth.uid();
  RETURN coalesce(v_mia, auth.uid());
END;
$function$;

-- I colleghi: stessa azienda di casa, non bloccati, staff. Clienti e operai del
-- portale hanno anche loro profiles.company_id: qui non c'entrano.
CREATE OR REPLACE FUNCTION private.agenzia_colleghi()
RETURNS TABLE (uid uuid, nome text)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT p.id, coalesce(nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), p.email)
    FROM public.profiles p
   WHERE p.id = auth.uid()
      OR (p.company_id = (SELECT private.agenzia_mia()) AND NOT coalesce(p.is_blocked, false) AND p.deleted_at IS NULL
          AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p.id AND r.role::text IN ('company_admin', 'company_staff', 'multi_company_user')));
$function$;

-- Si assegna solo a chi può davvero aprire quel cliente.
CREATE OR REPLACE FUNCTION private.agenzia_segue(p_persona uuid, p_azienda uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM private.agenzia_colleghi() c WHERE c.uid = p_persona)
     AND (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_persona AND p.company_id = p_azienda)
       OR EXISTS (SELECT 1 FROM public.multi_company_access a WHERE a.user_id = p_persona AND a.company_id = p_azienda
                   AND a.status = 'active' AND (a.expires_at IS NULL OR a.expires_at > now())));
$function$;

CREATE OR REPLACE FUNCTION public.agenzia_persone()
RETURNS TABLE (id uuid, nome text, io boolean, aziende uuid[])
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  -- I clienti si calcolano una volta sola: chiedere agenzia_segue per ogni coppia
  -- rifarebbe tutti i controlli persone × clienti volte.
  WITH cli AS MATERIALIZED (SELECT a.cid FROM private.agenzia_aziende() a WHERE a.livello = 'completo')
  SELECT c.uid, c.nome, c.uid = auth.uid(),
         coalesce((SELECT array_agg(k.cid) FROM cli k JOIN public.profiles p ON p.id = c.uid
                    WHERE p.company_id = k.cid OR EXISTS (SELECT 1 FROM public.multi_company_access m WHERE m.user_id = c.uid AND m.company_id = k.cid
                          AND m.status = 'active' AND (m.expires_at IS NULL OR m.expires_at > now()))), '{}')
    FROM private.agenzia_colleghi() c ORDER BY c.uid <> auth.uid(), c.nome;
$function$;

-- ─── 1. Lead di tutti i clienti ────────────────────────────────────────────
-- Nomi e telefoni dei lead chiedono il permesso Contatti, oltre a quello sui numeri.
CREATE OR REPLACE FUNCTION public.agenzia_lead(
  p_dal date, p_al date, p_azienda uuid DEFAULT NULL, p_stato text DEFAULT NULL, p_canale text DEFAULT NULL,
  p_cerca text DEFAULT NULL, p_limite integer DEFAULT 50, p_salta integer DEFAULT 0)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v_aziende uuid[]; v_chiuse jsonb; v_out jsonb;
  v_cerca text := lower(nullif(btrim(p_cerca), ''));
  v_cifre text := regexp_replace(coalesce(p_cerca, ''), '[^0-9]', '', 'g');
BEGIN
  PERFORM private.agenzia_periodo_valido(p_dal, p_al);
  SELECT array_agg(a.cid) FILTER (WHERE a.ok), coalesce(jsonb_agg(jsonb_build_object('company_id', a.cid, 'nome', a.nome) ORDER BY a.nome) FILTER (WHERE NOT a.ok), '[]')
    INTO v_aziende, v_chiuse
    FROM (SELECT z.cid, c.name AS nome,
                 z.livello = 'completo' AND public.has_permission_for_company(auth.uid(), 'can_view_marketing_contacts', z.cid) AS ok
            FROM private.agenzia_aziende() z JOIN public.companies c ON c.id = z.cid) a;

  WITH lead AS (
    SELECT l.*, mc.phone, mc.email, mc.city, coalesce(nullif(btrim(concat_ws(' ', mc.first_name, mc.last_name)), ''), nullif(btrim(mc.company_name), ''), mc.email, mc.phone, 'Senza nome') AS nome,
           nullif(btrim(mc.attr_campaign), '') AS campagna, mc.assigned_to,
           (p_azienda IS NULL OR l.company_id = p_azienda) AS di_azienda, (nullif(p_stato, '') IS NULL OR l.stato = p_stato) AS di_stato
      FROM private.agenzia_lead_stato(coalesce(v_aziende, '{}'), p_dal::timestamp AT TIME ZONE 'Europe/Rome', (p_al + 1)::timestamp AT TIME ZONE 'Europe/Rome') l
      JOIN public.marketing_contacts mc ON mc.id = l.contact_id
     WHERE (nullif(p_canale, '') IS NULL OR l.canale = p_canale)
       AND (v_cerca IS NULL OR position(v_cerca IN lower(concat_ws(' ', mc.first_name, mc.last_name, mc.company_name, mc.email, mc.attr_campaign))) > 0
            OR (length(v_cifre) >= 4 AND position(v_cifre IN regexp_replace(coalesce(mc.phone, ''), '[^0-9]', '', 'g')) > 0))
  ),
  pagina AS (
    SELECT * FROM lead l WHERE l.di_azienda AND l.di_stato
     -- Prima chi aspetta: il più urgente è il nuovo più recente, poi chi aspetta da più tempo.
     ORDER BY array_position(ARRAY['senza_risposta', 'nuovo', 'fermo', 'in_lavorazione', 'vinto', 'perso'], l.stato), l.creato DESC, l.contact_id
     LIMIT least(greatest(coalesce(p_limite, 50), 1), 1000) OFFSET greatest(coalesce(p_salta, 0), 0)
  )
  SELECT jsonb_build_object(
    'totale', (SELECT count(*) FROM lead l WHERE l.di_azienda AND l.di_stato),
    'per_stato', coalesce((SELECT jsonb_object_agg(x.stato, x.n) FROM (SELECT l.stato, count(*) AS n FROM lead l WHERE l.di_azienda GROUP BY l.stato) x), '{}'),
    'per_azienda', coalesce((SELECT jsonb_agg(jsonb_build_object('company_id', c.id, 'nome', c.name, 'lead', coalesce(x.n, 0)) ORDER BY c.name)
        FROM public.companies c LEFT JOIN (SELECT l.company_id, count(*) AS n FROM lead l WHERE l.di_stato GROUP BY l.company_id) x ON x.company_id = c.id WHERE c.id = ANY (v_aziende)), '[]'),
    'senza_permesso', v_chiuse,
    'righe', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'contact_id', l.contact_id, 'company_id', l.company_id, 'azienda', c.name, 'nome', l.nome, 'telefono', l.phone, 'email', l.email, 'citta', l.city,
        'creato', l.creato, 'canale', l.canale, 'campagna', l.campagna, 'stato', l.stato, 'prima_azione', l.prima_azione, 'ultima_azione', l.ultima_azione,
        'ha_scritto', CASE WHEN l.ultimo_messaggio > coalesce(l.ultima_azione, '-infinity') THEN l.ultimo_messaggio END,
        'fase', s.name, 'assegnato', nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''))
        ORDER BY array_position(ARRAY['senza_risposta', 'nuovo', 'fermo', 'in_lavorazione', 'vinto', 'perso'], l.stato), l.creato DESC, l.contact_id)
      FROM pagina l JOIN public.companies c ON c.id = l.company_id
      LEFT JOIN public.marketing_opportunities o ON o.id = l.opportunita_id
      LEFT JOIN public.marketing_pipeline_stages s ON s.id = o.stage_id
      LEFT JOIN public.profiles p ON p.id = coalesce(o.assigned_to, l.assigned_to)), '[]'))
    INTO v_out;
  RETURN v_out;
END;
$function$;

-- ─── 2. Campagne di tutti i clienti ────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.agenzia_campagne_clienti(p_dal date, p_al date)
RETURNS TABLE (company_id uuid, azienda text, chiave text, campagna text, canale text, notorieta boolean,
               lead bigint, lead_prec bigint, vendite bigint, valore numeric, spesa numeric, spesa_prec numeric, ultima_spesa date)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v_aziende uuid[]; v_prec date := p_dal - (p_al - p_dal + 1);
BEGIN
  PERFORM private.agenzia_periodo_valido(p_dal, p_al);
  SELECT coalesce(array_agg(a.cid) FILTER (WHERE a.livello = 'completo'), '{}') INTO v_aziende FROM private.agenzia_aziende() a;
  RETURN QUERY
  SELECT c.company_id, z.name, c.chiave, c.campagna, c.canale, c.notorieta, c.lead, coalesce(p.lead, 0), c.vendite, c.valore, c.spesa, p.spesa, c.ultima_spesa
    FROM private.agenzia_campagne(v_aziende, p_dal, p_al) c
    JOIN public.companies z ON z.id = c.company_id
    LEFT JOIN private.agenzia_campagne(v_aziende, v_prec, p_dal - 1) p ON p.company_id = c.company_id AND p.chiave = c.chiave
   ORDER BY coalesce(c.spesa, 0) DESC, c.lead DESC, c.campagna
   LIMIT 1000;
END;
$function$;

-- ─── 3. Obiettivi, budget e chi segue il cliente ───────────────────────────
CREATE OR REPLACE FUNCTION public.agenzia_schede(p_mese date)
RETURNS TABLE (company_id uuid, azienda text, obiettivo_mese date, lead integer, costo_lead numeric, budget numeric, vendite integer, referente_id uuid, referente text, note text)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT a.cid, c.name, o.mese, o.lead, o.costo_lead, o.budget, o.vendite,
         r.id, nullif(btrim(concat_ws(' ', r.first_name, r.last_name)), ''), s.note
    FROM private.agenzia_aziende() a JOIN public.companies c ON c.id = a.cid
    CROSS JOIN (SELECT private.agenzia_mia() AS mia) m
    LEFT JOIN public.agenzia_clienti s ON s.agenzia_id = m.mia AND s.company_id = a.cid
    LEFT JOIN public.profiles r ON r.id = s.referente_id
    LEFT JOIN LATERAL (SELECT x.* FROM public.agenzia_obiettivi x WHERE x.agenzia_id = m.mia AND x.company_id = a.cid
                         AND x.mese <= date_trunc('month', p_mese)::date ORDER BY x.mese DESC LIMIT 1) o ON true
   WHERE a.livello = 'completo' ORDER BY c.name;
$function$;

CREATE OR REPLACE FUNCTION public.agenzia_scheda_salva(
  p_azienda uuid, p_mese date, p_lead integer, p_costo_lead numeric, p_budget numeric, p_vendite integer, p_referente uuid, p_note text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v_mia uuid := private.agenzia_mia();
BEGIN
  PERFORM private.agenzia_pretendi(p_azienda);
  -- Il referente che c'è già resta anche se nel frattempo ha perso l'accesso: si vede e si cambia.
  IF p_referente IS NOT NULL AND NOT private.agenzia_segue(p_referente, p_azienda)
     AND NOT EXISTS (SELECT 1 FROM public.agenzia_clienti s WHERE s.agenzia_id = v_mia AND s.company_id = p_azienda AND s.referente_id = p_referente) THEN
    RAISE EXCEPTION 'Questa persona non ha accesso al cliente' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.agenzia_clienti AS s (agenzia_id, company_id, referente_id, note)
  VALUES (v_mia, p_azienda, p_referente, nullif(btrim(p_note), ''))
  ON CONFLICT (agenzia_id, company_id) DO UPDATE SET referente_id = EXCLUDED.referente_id, note = EXCLUDED.note, aggiornato_il = now();
  INSERT INTO public.agenzia_obiettivi AS o (agenzia_id, company_id, mese, lead, costo_lead, budget, vendite, aggiornato_da)
  VALUES (v_mia, p_azienda, date_trunc('month', p_mese)::date, p_lead, p_costo_lead, p_budget, p_vendite, auth.uid())
  ON CONFLICT (agenzia_id, company_id, mese) DO UPDATE SET lead = EXCLUDED.lead, costo_lead = EXCLUDED.costo_lead, budget = EXCLUDED.budget,
    vendite = EXCLUDED.vendite, aggiornato_il = now(), aggiornato_da = EXCLUDED.aggiornato_da;
END;
$function$;

-- ─── 4. Report ─────────────────────────────────────────────────────────────
-- L'imbuto segue gli stessi lead dall'arrivo alla vendita, anche se la vendita
-- arriva dopo il periodo: è diverso dalle vendite chiuse nel periodo.
CREATE OR REPLACE FUNCTION private.agenzia_imbuto(p_azienda uuid, p_dal date, p_al date)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH l AS (
    SELECT x.contact_id, x.stato, x.prima_azione,
           EXISTS (SELECT 1 FROM public.appointments a WHERE a.contact_id = x.contact_id AND a.company_id = p_azienda
                    AND coalesce(a.status, '') NOT IN ('annullato', 'cancelled', 'cancellato') AND NOT coalesce(a.is_blocked_slot, false))
           OR EXISTS (SELECT 1 FROM public.marketing_opportunities o JOIN public.marketing_opportunity_stage_history h ON h.opportunity_id = o.id
                        JOIN public.marketing_pipeline_stages s ON s.id = h.stage_id
                       WHERE o.contact_id = x.contact_id AND o.company_id = p_azienda AND o.deleted_at IS NULL
                         AND (s.name ILIKE '%appuntament%' OR s.name ILIKE '%incontro%' OR s.name ILIKE '%sopralluogo%')
                         AND s.name NOT ILIKE '%da fissare%' AND s.name NOT ILIKE '%rifissare%' AND s.name NOT ILIKE '%chiamata%') AS appuntamento,
           EXISTS (SELECT 1 FROM public.marketing_contact_activities t WHERE t.contact_id = x.contact_id AND t.company_id = p_azienda AND t.activity_type = 'quote_sent')
           OR EXISTS (SELECT 1 FROM public.marketing_opportunities o JOIN public.marketing_opportunity_stage_history h ON h.opportunity_id = o.id
                        JOIN public.marketing_pipeline_stages s ON s.id = h.stage_id
                       WHERE o.contact_id = x.contact_id AND o.company_id = p_azienda AND o.deleted_at IS NULL
                         AND (s.name ILIKE '%preventiv%' OR s.name ILIKE '%offerta%') AND s.name NOT ILIKE '%da fare%' AND s.name NOT ILIKE '%da inviare%') AS preventivo
      FROM private.agenzia_lead_stato(ARRAY[p_azienda], p_dal::timestamp AT TIME ZONE 'Europe/Rome', (p_al + 1)::timestamp AT TIME ZONE 'Europe/Rome') x
  )
  SELECT jsonb_build_object(
    'lead', count(*),
    -- Chi ha avuto un appuntamento, un preventivo o una vendita è stato contattato per forza.
    'contattati', count(*) FILTER (WHERE l.prima_azione IS NOT NULL OR l.appuntamento OR l.preventivo OR l.stato = 'vinto'),
    'appuntamenti', count(*) FILTER (WHERE l.appuntamento), 'preventivi', count(*) FILTER (WHERE l.preventivo),
    'vendite', count(*) FILTER (WHERE l.stato = 'vinto'), 'persi', count(*) FILTER (WHERE l.stato = 'perso')) FROM l;
$function$;

-- ─── Commerciale: opportunità, appuntamenti, venditori ────────────────────
-- Le regole sono quelle di Reportistica → Venditori (vendite_opportunita e
-- vendite_appuntamenti): l'agenzia e il cliente devono leggere lo stesso numero.
--   chiusura    vinte / (vinte + perse) del periodo; le scartate non contano
--   conversione opportunità nate nel periodo e già vinte / nate nel periodo
--   ferma       aperta senza movimento oltre la soglia della sua fase (14 giorni se manca)
--   venditore nullo = nessuno se ne occupa: si mostra, non si nasconde.
-- Le aziende le passa solo chi le ha già controllate.
CREATE OR REPLACE FUNCTION private.agenzia_commerciale_dati(p_aziende uuid[], p_dal date, p_al date)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  WITH az AS (SELECT a.cid, c.name AS azienda FROM unnest(p_aziende) AS a(cid) JOIN public.companies c ON c.id = a.cid),
  opp AS MATERIALIZED (
    SELECT az.cid, v.*, (v.aperta AND greatest(o.last_activity_at, o.stage_changed_at, o.created_at)
                          < now() - make_interval(days => coalesce(s.stalled_threshold_days, 14))) AS ferma
      FROM az CROSS JOIN LATERAL public.vendite_opportunita(az.cid, p_dal, p_al) v
      JOIN public.marketing_opportunities o ON o.id = v.id
      LEFT JOIN public.marketing_pipeline_stages s ON s.id = v.stage_id
     WHERE v.aperta OR v.creata OR v.vinta OR v.persa
  ),
  app AS MATERIALIZED (
    SELECT az.cid, x.* FROM az CROSS JOIN LATERAL public.vendite_appuntamenti(az.cid, p_dal, p_al) x
  ),
  chi AS (SELECT o.cid, o.venditore FROM opp o UNION SELECT a.cid, a.venditore FROM app a),
  ov AS (
    SELECT o.cid, o.venditore, count(*) FILTER (WHERE o.creata) AS nuove, count(*) FILTER (WHERE o.creata AND o.stato = 'won') AS convertite,
           count(*) FILTER (WHERE o.vinta) AS vinte, count(*) FILTER (WHERE o.persa) AS perse, count(*) FILTER (WHERE o.aperta) AS aperte,
           count(*) FILTER (WHERE o.ferma) AS ferme, coalesce(sum(o.valore) FILTER (WHERE o.vinta), 0) AS venduto,
           coalesce(sum(o.valore) FILTER (WHERE o.aperta), 0) AS in_trattativa, coalesce(sum(o.giorni_ciclo) FILTER (WHERE o.vinta), 0) AS giorni_vinte
      FROM opp o GROUP BY o.cid, o.venditore
  ),
  av AS (
    SELECT a.cid, a.venditore, count(*) AS appuntamenti, count(*) FILTER (WHERE a.effettuato) AS effettuati,
           count(*) FILTER (WHERE a.no_show) AS non_presentati, count(*) FILTER (WHERE a.senza_esito) AS senza_esito
      FROM app a GROUP BY a.cid, a.venditore
  ),
  ven AS (
    SELECT az.azienda, chi.cid, chi.venditore, coalesce(nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), p.email) AS nome,
           coalesce(ov.nuove, 0) AS nuove, coalesce(ov.convertite, 0) AS convertite, coalesce(ov.vinte, 0) AS vinte, coalesce(ov.perse, 0) AS perse,
           coalesce(ov.aperte, 0) AS aperte, coalesce(ov.ferme, 0) AS ferme, coalesce(ov.venduto, 0) AS venduto, coalesce(ov.in_trattativa, 0) AS in_trattativa,
           coalesce(ov.giorni_vinte, 0) AS giorni_vinte, coalesce(av.appuntamenti, 0) AS appuntamenti, coalesce(av.effettuati, 0) AS effettuati,
           coalesce(av.non_presentati, 0) AS non_presentati, coalesce(av.senza_esito, 0) AS senza_esito
      FROM chi JOIN az ON az.cid = chi.cid
      LEFT JOIN ov ON ov.cid = chi.cid AND ov.venditore IS NOT DISTINCT FROM chi.venditore
      LEFT JOIN av ON av.cid = chi.cid AND av.venditore IS NOT DISTINCT FROM chi.venditore
      LEFT JOIN public.profiles p ON p.id = chi.venditore
  ),
  fas AS (
    SELECT o.cid, o.stage_id, count(*) AS n, count(*) FILTER (WHERE o.ferma) AS ferme, sum(o.valore) AS valore FROM opp o WHERE o.aperta GROUP BY o.cid, o.stage_id
  ),
  mot AS (
    SELECT o.cid, coalesce(nullif(btrim(m.lost_reason_category), ''), CASE WHEN m.loss_reason ~ '[[:alnum:]]' THEN left(btrim(m.loss_reason), 80) END,
                           CASE WHEN m.lost_reason ~ '[[:alnum:]]' THEN left(btrim(m.lost_reason), 80) END) AS motivo, count(*) AS n
      FROM opp o JOIN public.marketing_opportunities m ON m.id = o.id WHERE o.persa GROUP BY 1, 2
  )
  SELECT jsonb_build_object(
    'venditori', coalesce((SELECT jsonb_agg(jsonb_build_object('company_id', v.cid, 'azienda', v.azienda, 'venditore_id', v.venditore, 'nome', v.nome,
        'nuove', v.nuove, 'convertite', v.convertite, 'vinte', v.vinte, 'perse', v.perse, 'aperte', v.aperte, 'ferme', v.ferme, 'venduto', v.venduto, 'in_trattativa', v.in_trattativa,
        'giorni_vinte', v.giorni_vinte, 'appuntamenti', v.appuntamenti, 'effettuati', v.effettuati, 'non_presentati', v.non_presentati, 'senza_esito', v.senza_esito)
        ORDER BY v.venduto DESC, v.vinte DESC, v.aperte DESC, v.nome) FROM ven v), '[]'),
    'fasi', coalesce((SELECT jsonb_agg(jsonb_build_object('company_id', f.cid, 'pipeline', k.name, 'fase', s.name, 'n', f.n, 'ferme', f.ferme, 'valore', f.valore)
        ORDER BY f.cid, k.position, k.name, s.position) FROM fas f LEFT JOIN public.marketing_pipeline_stages s ON s.id = f.stage_id LEFT JOIN public.marketing_pipelines k ON k.id = s.pipeline_id), '[]'),
    'motivi', coalesce((SELECT jsonb_agg(jsonb_build_object('company_id', m.cid, 'motivo', m.motivo, 'n', m.n) ORDER BY m.n DESC, m.motivo) FROM mot m), '[]'));
$function$;

-- I totali del periodo prima servono solo per il confronto: niente fasi né motivi.
CREATE OR REPLACE FUNCTION private.agenzia_commerciale_prima(p_aziende uuid[], p_dal date, p_al date)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT coalesce(jsonb_agg(jsonb_build_object('company_id', a.cid, 'nuove', o.nuove, 'vinte', o.vinte, 'perse', o.perse, 'venduto', o.venduto, 'appuntamenti', x.n)), '[]')
    FROM unnest(p_aziende) AS a(cid)
    CROSS JOIN LATERAL (SELECT count(*) FILTER (WHERE v.creata) AS nuove, count(*) FILTER (WHERE v.vinta) AS vinte, count(*) FILTER (WHERE v.persa) AS perse,
                               coalesce(sum(v.valore) FILTER (WHERE v.vinta), 0) AS venduto FROM public.vendite_opportunita(a.cid, p_dal, p_al) v) o
    CROSS JOIN LATERAL (SELECT count(*) AS n FROM public.vendite_appuntamenti(a.cid, p_dal, p_al)) x;
$function$;

CREATE OR REPLACE FUNCTION public.agenzia_commerciale(p_dal date, p_al date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v_aziende uuid[]; v_giorni integer := p_al - p_dal + 1;
BEGIN
  PERFORM private.agenzia_periodo_valido(p_dal, p_al);
  SELECT coalesce(array_agg(a.cid), '{}') INTO v_aziende FROM private.agenzia_aziende() a WHERE a.livello = 'completo';
  RETURN private.agenzia_commerciale_dati(v_aziende, p_dal, p_al)
    || jsonb_build_object('prima', private.agenzia_commerciale_prima(v_aziende, p_dal - v_giorni, p_dal - 1));
END;
$function$;

-- ─── Collegamenti: cosa è collegato e se arrivano i dati ───────────────────
-- Mai un token né l'email di chi ha collegato. Gli account pubblicitari che il cliente
-- non ha scelto si contano soltanto: possono essere di altre aziende di chi ha collegato.
CREATE OR REPLACE FUNCTION public.agenzia_collegamenti()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v_out jsonb; v_oggi date := (now() AT TIME ZONE 'Europe/Rome')::date;
BEGIN
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'company_id', c.id, 'azienda', c.name,
    'meta', (SELECT jsonb_build_object('stato', i.status, 'salute', i.health, 'ultimo_ok', i.last_healthy_at) FROM public.integrations i
              WHERE i.company_id = c.id AND i.provider = 'meta' ORDER BY (i.status = 'connected') DESC, i.updated_at DESC LIMIT 1),
    'google', (SELECT jsonb_build_object('stato', g.status, 'account', g.customer_descriptive_name, 'ultimo_ok', g.last_sync_at, 'errore', g.last_error IS NOT NULL)
                 FROM public.google_ads_connections g WHERE g.company_id = c.id ORDER BY (g.status = 'connected') DESC, g.updated_at DESC LIMIT 1),
    'account', coalesce((SELECT jsonb_agg(jsonb_build_object('id', m.asset_id, 'nome', m.asset_name, 'valuta', m.metadata ->> 'currency',
        'stato', m.metadata ->> 'account_status', 'spesa_30', s.spesa, 'ultima_spesa', s.ultima, 'aggiornato', s.aggiornato) ORDER BY m.asset_name)
        FROM public.meta_assets m LEFT JOIN LATERAL (
          SELECT sum(r.spesa) FILTER (WHERE r.liv = 1) AS spesa, max(r.giorno) FILTER (WHERE r.spesa > 0) AS ultima, max(r.sincronizzato_il) AS aggiornato
            FROM (SELECT k.giorno, k.spesa, k.sincronizzato_il, dense_rank() OVER (PARTITION BY k.campagna_id, k.giorno ORDER BY
                           CASE WHEN k.inserzione_id IS NOT NULL THEN 1 WHEN k.gruppo_id IS NOT NULL THEN 2 ELSE 3 END) AS liv
                    FROM public.mkt_spesa_inserzione k
                   WHERE k.company_id = c.id AND k.account_esterno_id = m.asset_id AND k.giorno > v_oggi - 30) r) s ON true
       WHERE m.company_id = c.id AND m.asset_type = 'ad_account' AND m.selected), '[]'),
    'account_non_scelti', (SELECT count(*) FROM public.meta_assets m WHERE m.company_id = c.id AND m.asset_type = 'ad_account' AND NOT m.selected),
    'pagine', coalesce((SELECT jsonb_agg(jsonb_build_object('nome', m.asset_name, 'business', m.metadata ->> 'biz_name') ORDER BY m.asset_name)
        FROM public.meta_assets m WHERE m.company_id = c.id AND m.asset_type = 'page' AND m.selected), '[]'),
    'moduli', (SELECT count(*) FROM public.meta_lead_forms f WHERE f.company_id = c.id AND f.status = 'active'),
    'ultimo_lead_meta', (SELECT max(mc.created_at) FROM public.marketing_contacts mc WHERE mc.company_id = c.id AND mc.deleted_at IS NULL AND mc.meta_lead_id IS NOT NULL)
  ) ORDER BY c.name), '[]') INTO v_out
    FROM private.agenzia_aziende() a JOIN public.companies c ON c.id = a.cid WHERE a.livello = 'completo';
  RETURN v_out;
END;
$function$;

CREATE OR REPLACE FUNCTION public.agenzia_report_dati(p_azienda uuid, p_dal date, p_al date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v_prec date := p_dal - (p_al - p_dal + 1); v_out jsonb; v_obiettivi jsonb;
BEGIN
  PERFORM private.agenzia_pretendi(p_azienda);
  PERFORM private.agenzia_periodo_valido(p_dal, p_al);
  -- L'obiettivo è mensile: su un trimestre o un anno non c'è niente da confrontare.
  IF date_trunc('month', p_dal) = date_trunc('month', p_al) THEN
    SELECT to_jsonb(s) INTO v_obiettivi FROM (SELECT x.lead, x.costo_lead, x.budget, x.vendite FROM public.agenzia_schede(p_dal) x
      WHERE x.company_id = p_azienda AND x.obiettivo_mese IS NOT NULL) s;
  END IF;
  SELECT jsonb_build_object(
    'cliente', (SELECT to_jsonb(r) FROM public.agenzia_riepilogo_clienti(p_dal, p_al, p_azienda) r),
    'prima', (SELECT to_jsonb(r) - 'lead_giorni' FROM public.agenzia_riepilogo_clienti(v_prec, p_dal - 1, p_azienda) r),
    'imbuto', private.agenzia_imbuto(p_azienda, p_dal, p_al), 'imbuto_prima', private.agenzia_imbuto(p_azienda, v_prec, p_dal - 1),
    'campagne', coalesce((SELECT jsonb_agg(to_jsonb(c)) FROM public.agenzia_campagne_cliente(p_azienda, p_dal, p_al) c), '[]'),
    'commerciale', private.agenzia_commerciale_dati(ARRAY[p_azienda], p_dal, p_al),
    'obiettivi', v_obiettivi) INTO v_out;
  RETURN v_out;
END;
$function$;

-- I numeri salvati li legge il server adesso: il report archiviato non cambia più
-- da solo, e salvare di nuovo lo stesso periodo lo aggiorna.
CREATE OR REPLACE FUNCTION public.agenzia_report_salva(p_azienda uuid, p_dal date, p_al date, p_commento text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v_id uuid;
BEGIN
  INSERT INTO public.agenzia_report AS r (agenzia_id, company_id, dal, al, commento, dati, salvato_da)
  VALUES (private.agenzia_mia(), p_azienda, p_dal, p_al, coalesce(btrim(p_commento), ''), public.agenzia_report_dati(p_azienda, p_dal, p_al), auth.uid())
  ON CONFLICT (agenzia_id, company_id, dal, al) DO UPDATE SET commento = EXCLUDED.commento, dati = EXCLUDED.dati, salvato_da = EXCLUDED.salvato_da, salvato_il = now()
  RETURNING r.id INTO v_id;
  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.agenzia_report_elenco(p_azienda uuid DEFAULT NULL)
RETURNS TABLE (id uuid, company_id uuid, azienda text, dal date, al date, commento text, salvato_il timestamptz, salvato_da text, lead bigint, vendite bigint, valore numeric)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT r.id, r.company_id, c.name, r.dal, r.al, r.commento, r.salvato_il, nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''),
         (r.dati #>> '{cliente,lead}')::bigint, (r.dati #>> '{cliente,vendite}')::bigint, (r.dati #>> '{cliente,valore_vendite}')::numeric
    FROM private.agenzia_aziende() a JOIN public.agenzia_report r ON r.company_id = a.cid JOIN public.companies c ON c.id = a.cid
    LEFT JOIN public.profiles p ON p.id = r.salvato_da
   WHERE a.livello = 'completo' AND r.agenzia_id = (SELECT private.agenzia_mia()) AND (p_azienda IS NULL OR a.cid = p_azienda)
   ORDER BY r.al DESC, r.salvato_il DESC LIMIT 500;
$function$;

-- Riga mia e cliente ancora aperto, o niente: lo stesso errore nei due casi.
CREATE OR REPLACE FUNCTION private.agenzia_report_mio(p_id uuid)
RETURNS uuid
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v_azienda uuid;
BEGIN
  SELECT r.company_id INTO v_azienda FROM public.agenzia_report r WHERE r.id = p_id AND r.agenzia_id = private.agenzia_mia();
  PERFORM private.agenzia_pretendi(v_azienda);
  RETURN p_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.agenzia_report_apri(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.agenzia_report_mio(p_id);
  RETURN (SELECT jsonb_build_object('id', r.id, 'company_id', r.company_id, 'dal', r.dal, 'al', r.al, 'commento', r.commento, 'salvato_il', r.salvato_il, 'dati', r.dati)
            FROM public.agenzia_report r WHERE r.id = p_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.agenzia_report_commenta(p_id uuid, p_commento text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.agenzia_report_mio(p_id);
  UPDATE public.agenzia_report SET commento = coalesce(btrim(p_commento), '') WHERE id = p_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.agenzia_report_elimina(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.agenzia_report_mio(p_id);
  DELETE FROM public.agenzia_report WHERE id = p_id;
END;
$function$;

-- Senza un marchio salvato si parte da nome e logo dell'azienda di casa.
CREATE OR REPLACE FUNCTION public.agenzia_marchio()
RETURNS TABLE (nome text, contatti text, logo text, salvato boolean)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT coalesce(m.nome, c.name, ''), m.contatti, CASE WHEN m.agenzia_id IS NULL THEN c.logo_url ELSE m.logo END, m.agenzia_id IS NOT NULL
    FROM (SELECT private.agenzia_mia() AS mia) x
    LEFT JOIN public.agenzia_marchi m ON m.agenzia_id = x.mia LEFT JOIN public.companies c ON c.id = x.mia;
$function$;

CREATE OR REPLACE FUNCTION public.agenzia_marchio_salva(p_nome text, p_contatti text, p_logo text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  INSERT INTO public.agenzia_marchi AS m (agenzia_id, nome, contatti, logo)
  VALUES (private.agenzia_mia(), btrim(p_nome), nullif(btrim(p_contatti), ''), nullif(p_logo, ''))
  ON CONFLICT (agenzia_id) DO UPDATE SET nome = EXCLUDED.nome, contatti = EXCLUDED.contatti, logo = EXCLUDED.logo, aggiornato_il = now();
END;
$function$;

-- ─── 5. Attività ───────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.agenzia_attivita_elenco(p_fatte boolean DEFAULT false)
RETURNS TABLE (id uuid, company_id uuid, azienda text, titolo text, note text, scadenza date, ripete text, assegnata_a uuid, persona text, creata_il timestamptz, fatta_il timestamptz)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT t.id, t.company_id, c.name, t.titolo, t.note, t.scadenza, t.ripete, t.assegnata_a, nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), t.creata_il, t.fatta_il
    FROM private.agenzia_aziende() a JOIN public.agenzia_attivita t ON t.company_id = a.cid JOIN public.companies c ON c.id = a.cid
    LEFT JOIN public.profiles p ON p.id = t.assegnata_a
   WHERE a.livello = 'completo' AND t.agenzia_id = (SELECT private.agenzia_mia()) AND (t.fatta_il IS NOT NULL) = coalesce(p_fatte, false)
   ORDER BY t.fatta_il DESC NULLS LAST, t.scadenza NULLS LAST, t.creata_il LIMIT 500;
$function$;

CREATE OR REPLACE FUNCTION private.agenzia_attivita_mia(p_id uuid)
RETURNS public.agenzia_attivita
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v_riga public.agenzia_attivita;
BEGIN
  SELECT * INTO v_riga FROM public.agenzia_attivita t WHERE t.id = p_id AND t.agenzia_id = private.agenzia_mia();
  PERFORM private.agenzia_pretendi(v_riga.company_id);
  RETURN v_riga;
END;
$function$;

CREATE OR REPLACE FUNCTION public.agenzia_attivita_salva(
  p_id uuid, p_azienda uuid, p_titolo text, p_note text, p_scadenza date, p_ripete text, p_assegnata uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v_mia uuid := private.agenzia_mia(); v_id uuid := p_id; v_prima uuid;
BEGIN
  PERFORM private.agenzia_pretendi(p_azienda);
  IF p_id IS NOT NULL THEN v_prima := (private.agenzia_attivita_mia(p_id)).assegnata_a; END IF;
  IF p_assegnata IS NOT NULL AND p_assegnata IS DISTINCT FROM v_prima AND NOT private.agenzia_segue(p_assegnata, p_azienda) THEN
    RAISE EXCEPTION 'Questa persona non ha accesso al cliente' USING ERRCODE = '22023';
  END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.agenzia_attivita (agenzia_id, company_id, titolo, note, scadenza, partenza, ripete, assegnata_a, creata_da)
    VALUES (v_mia, p_azienda, btrim(p_titolo), nullif(btrim(p_note), ''), p_scadenza, p_scadenza, coalesce(p_ripete, 'mai'), p_assegnata, auth.uid())
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.agenzia_attivita SET company_id = p_azienda, titolo = btrim(p_titolo), note = nullif(btrim(p_note), ''),
           partenza = CASE WHEN scadenza IS DISTINCT FROM p_scadenza THEN p_scadenza ELSE partenza END, scadenza = p_scadenza,
           ripete = coalesce(p_ripete, 'mai'), assegnata_a = p_assegnata WHERE id = p_id;
  END IF;
  RETURN v_id;
END;
$function$;

-- Chiudere un'attività che si ripete prepara la prossima; riaprirla toglie la
-- prossima, se nessuno l'ha ancora fatta.
CREATE OR REPLACE FUNCTION public.agenzia_attivita_segna(p_id uuid, p_fatta boolean)
RETURNS date
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v public.agenzia_attivita := private.agenzia_attivita_mia(p_id); v_prossima date; v_oggi date := (now() AT TIME ZONE 'Europe/Rome')::date;
  v_passo interval := CASE v.ripete WHEN 'settimana' THEN interval '1 week' WHEN 'mese' THEN interval '1 month' END; v_n integer := 1;
BEGIN
  IF p_fatta THEN
    UPDATE public.agenzia_attivita SET fatta_il = now(), fatta_da = auth.uid() WHERE id = p_id AND fatta_il IS NULL;
    IF FOUND AND v_passo IS NOT NULL THEN
      -- I giri già passati si saltano: chi chiude in ritardo non si ritrova una fila di arretrati.
      LOOP
        v_prossima := (v.partenza + v_n * v_passo)::date;
        EXIT WHEN v_prossima > greatest(v_oggi, v.scadenza) OR v_n >= 2000;
        v_n := v_n + 1;
      END LOOP;
      INSERT INTO public.agenzia_attivita (agenzia_id, company_id, titolo, note, scadenza, partenza, ripete, assegnata_a, creata_da, nata_da)
      VALUES (v.agenzia_id, v.company_id, v.titolo, v.note, v_prossima, v.partenza, v.ripete, v.assegnata_a, auth.uid(), v.id)
      ON CONFLICT DO NOTHING;
    END IF;
  ELSE
    UPDATE public.agenzia_attivita SET fatta_il = NULL, fatta_da = NULL WHERE id = p_id;
    DELETE FROM public.agenzia_attivita WHERE nata_da = p_id AND fatta_il IS NULL;
  END IF;
  RETURN v_prossima;
END;
$function$;

CREATE OR REPLACE FUNCTION public.agenzia_attivita_elimina(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.agenzia_attivita_mia(p_id);
  DELETE FROM public.agenzia_attivita WHERE id = p_id;
END;
$function$;

-- ─── Permessi: chiuse a tutti, aperte una per una a chi è entrato ──────────
DO $permessi$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS firma, n.nspname AS schema
             FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
            WHERE (n.nspname = 'private' AND p.proname IN ('agenzia_mia', 'agenzia_colleghi', 'agenzia_segue', 'agenzia_imbuto', 'agenzia_report_mio', 'agenzia_attivita_mia', 'agenzia_commerciale_dati', 'agenzia_commerciale_prima'))
               OR (n.nspname = 'public' AND p.proname IN ('agenzia_persone', 'agenzia_lead', 'agenzia_campagne_clienti', 'agenzia_schede', 'agenzia_scheda_salva',
                   'agenzia_report_dati', 'agenzia_report_salva', 'agenzia_report_elenco', 'agenzia_report_apri', 'agenzia_report_commenta', 'agenzia_report_elimina',
                   'agenzia_marchio', 'agenzia_marchio_salva', 'agenzia_attivita_elenco', 'agenzia_attivita_salva', 'agenzia_attivita_segna', 'agenzia_attivita_elimina', 'agenzia_commerciale', 'agenzia_collegamenti'))
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.firma);
    IF f.schema = 'public' THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.firma); END IF;
  END LOOP;
END;
$permessi$;
