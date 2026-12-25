-- Team dello studio: carico di lavoro, sostituzione temporanea, passaggio del lavoro, disattivazione.
-- Dopo 20300119090000, 20300119095000 (revisione) e 20300119100000.
--
-- Regole:
-- - Una sostituzione dice che dal giorno X al giorno Y il collega B segue i clienti del collega A: li vede
--   fra «i miei» e può verificarne i controlli. Non sposta niente: finita la sostituzione, tutto è di A.
-- - Passare il lavoro sposta davvero: clienti (responsabile), attività aperte, controlli della revisione
--   non conclusi. Le note interne restano dello studio, non di chi le ha scritte.
-- - Disattivare un collega passa prima il suo lavoro a qualcuno (o lo lascia senza responsabile), chiude
--   le sue sostituzioni e poi sospende l'iscrizione allo studio: da lì non legge più niente (studio_ruolo
--   e le regole delle aziende vogliono status = 'active').
-- - Lo fanno il titolare e gli amministratori. Un amministratore non disattiva il titolare né un altro
--   amministratore; nessuno disattiva sé stesso.
--
-- Prova (transazione annullata):
--   begin;
--   set local request.jwt.claims = '{"sub":"<amministratore>","role":"authenticated"}';
--   set local role authenticated;
--   select public.studio_crea_sostituzione('<studio>', '<assente>', '<sostituto>', current_date, current_date + 14, 'Ferie');
--   select sostituisce, sostituito_da, assente_al from public.studio_colleghi('<studio>');   -- la riga del sostituto ha l'assente
--   select * from public.studio_carico_colleghi('<studio>', date_trunc('month', current_date)::date - interval '1 month', date_trunc('month', current_date)::date - 1);
--   select public.studio_passa_lavoro('<studio>', '<assente>', '<sostituto>', true, true, true);  -- {"clienti":n,"attivita":n,"controlli":n}
--   rollback;
--   Con un collaboratore: studio_crea_sostituzione, studio_passa_lavoro, studio_disattiva_collega → 42501.
--   Poi, impersonando il sostituto, studio_salva_controllo(..., 'verificato', ...) su un cliente dell'assente
--   deve passare durante la sostituzione e dare 42501 il giorno dopo la fine.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE TABLE IF NOT EXISTS public.studio_sostituzioni (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id uuid NOT NULL REFERENCES public.accountant_firms(id) ON DELETE CASCADE,
  assente uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sostituto uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  dal date NOT NULL,
  al date NOT NULL,
  motivo text CHECK (motivo IS NULL OR length(motivo) <= 300),
  creata_da uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  creata_il timestamptz NOT NULL DEFAULT now(),
  annullata_il timestamptz,
  CHECK (assente <> sostituto),
  CHECK (al >= dal AND al - dal <= 366)
);
CREATE INDEX IF NOT EXISTS studio_sostituzioni_firm ON public.studio_sostituzioni(firm_id, al);
ALTER TABLE public.studio_sostituzioni ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.studio_sostituzioni FROM PUBLIC, anon, authenticated;

-- Chi segue il cliente: il responsabile, o chi lo sostituisce oggi.
CREATE OR REPLACE FUNCTION private.studio_segue_cliente(p_studio uuid, p_azienda uuid, p_utente uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT p_utente IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.studio_clienti c
     WHERE c.firm_id = p_studio AND c.company_id = p_azienda
       AND (c.responsabile = p_utente OR EXISTS (
            SELECT 1 FROM public.studio_sostituzioni s
             WHERE s.firm_id = p_studio AND s.assente = c.responsabile AND s.sostituto = p_utente AND s.annullata_il IS NULL
               AND (now() AT TIME ZONE 'Europe/Rome')::date BETWEEN s.dal AND s.al)));
$function$;
REVOKE ALL ON FUNCTION private.studio_segue_cliente(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- I colleghi, ora con le sostituzioni di oggi. Cambia il tipo restituito: va ricreata.
DROP FUNCTION IF EXISTS public.studio_colleghi(uuid);
CREATE FUNCTION public.studio_colleghi(p_studio uuid)
RETURNS TABLE (user_id uuid, nome text, ruolo text, sono_io boolean, sostituisce uuid[], sostituito_da uuid, assente_al date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_oggi date := (now() AT TIME ZONE 'Europe/Rome')::date;
BEGIN
  PERFORM private.studio_ruolo(p_studio);
  RETURN QUERY
  SELECT m.user_id, coalesce(private.studio_nome(m.user_id), 'Collega'), m.role, m.user_id = auth.uid(),
         coalesce((SELECT array_agg(s.assente ORDER BY s.assente) FROM public.studio_sostituzioni s
                    WHERE s.firm_id = p_studio AND s.sostituto = m.user_id AND s.annullata_il IS NULL AND v_oggi BETWEEN s.dal AND s.al), '{}'),
         a.sostituto, a.al
    FROM public.accountant_firm_members m
    LEFT JOIN LATERAL (SELECT s.sostituto, s.al FROM public.studio_sostituzioni s
                        WHERE s.firm_id = p_studio AND s.assente = m.user_id AND s.annullata_il IS NULL AND v_oggi BETWEEN s.dal AND s.al
                        ORDER BY s.al DESC LIMIT 1) a ON true
   WHERE m.firm_id = p_studio AND m.status = 'active'
   ORDER BY lower(coalesce(private.studio_nome(m.user_id), 'Collega')), m.user_id;
END;
$function$;

-- Le sostituzioni in corso, future e finite da meno di 90 giorni.
CREATE OR REPLACE FUNCTION public.studio_sostituzioni(p_studio uuid)
RETURNS TABLE (id uuid, assente uuid, sostituto uuid, dal date, al date, motivo text, creata_da text, creata_il timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.studio_ruolo(p_studio);
  RETURN QUERY
  SELECT s.id, s.assente, s.sostituto, s.dal, s.al, s.motivo, private.studio_nome(s.creata_da), s.creata_il
    FROM public.studio_sostituzioni s
   WHERE s.firm_id = p_studio AND s.annullata_il IS NULL AND s.al >= (now() AT TIME ZONE 'Europe/Rome')::date - 90
   ORDER BY s.dal DESC, s.id;
END;
$function$;

CREATE OR REPLACE FUNCTION private.studio_solo_responsabili(p_studio uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_ruolo text := private.studio_ruolo(p_studio);
BEGIN
  IF v_ruolo NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'Lo decidono il titolare e gli amministratori dello studio.' USING ERRCODE = '42501';
  END IF;
  RETURN v_ruolo;
END;
$function$;

CREATE OR REPLACE FUNCTION public.studio_crea_sostituzione(p_studio uuid, p_assente uuid, p_sostituto uuid, p_dal date, p_al date, p_motivo text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_id uuid; v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
BEGIN
  PERFORM private.studio_solo_responsabili(p_studio);
  IF p_assente IS NULL OR p_sostituto IS NULL OR p_assente = p_sostituto THEN
    RAISE EXCEPTION 'Scegli chi è assente e chi lo sostituisce: due persone diverse.' USING ERRCODE = '22023';
  END IF;
  PERFORM private.studio_verifica_collega(p_studio, p_assente);
  PERFORM private.studio_verifica_collega(p_studio, p_sostituto);
  IF p_dal IS NULL OR p_al IS NULL OR p_al < p_dal OR p_al - p_dal > 366
     OR p_al < (now() AT TIME ZONE 'Europe/Rome')::date OR length(coalesce(v_motivo, '')) > 300 THEN
    RAISE EXCEPTION 'Date non valide: la fine non può essere passata né oltre un anno dall''inizio.' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('studio-sostituzione:' || p_studio || p_assente, 0));
  IF EXISTS (SELECT 1 FROM public.studio_sostituzioni s
              WHERE s.firm_id = p_studio AND s.assente = p_assente AND s.annullata_il IS NULL AND daterange(s.dal, s.al, '[]') && daterange(p_dal, p_al, '[]')) THEN
    RAISE EXCEPTION 'Questa persona ha già un sostituto in quei giorni: annulla quella sostituzione prima.' USING ERRCODE = '22023';
  END IF;
  -- Niente catene: chi è assente non sostituisce nessuno negli stessi giorni.
  IF EXISTS (SELECT 1 FROM public.studio_sostituzioni s
              WHERE s.firm_id = p_studio AND s.annullata_il IS NULL AND daterange(s.dal, s.al, '[]') && daterange(p_dal, p_al, '[]')
                AND (s.sostituto = p_assente OR s.assente = p_sostituto)) THEN
    RAISE EXCEPTION 'In quei giorni il sostituto è assente, o chi è assente sostituisce qualcuno.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.studio_sostituzioni (firm_id, assente, sostituto, dal, al, motivo, creata_da)
  VALUES (p_studio, p_assente, p_sostituto, p_dal, p_al, v_motivo, auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.studio_annulla_sostituzione(p_studio uuid, p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.studio_solo_responsabili(p_studio);
  UPDATE public.studio_sostituzioni s SET annullata_il = now()
   WHERE s.id = p_id AND s.firm_id = p_studio AND s.annullata_il IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sostituzione non trovata' USING ERRCODE = '22023'; END IF;
END;
$function$;

-- Quanto lavoro ha ognuno: clienti seguiti, attività aperte (e in ritardo), controlli non conclusi del periodo.
CREATE OR REPLACE FUNCTION public.studio_carico_colleghi(p_studio uuid, p_dal date, p_al date)
RETURNS TABLE (user_id uuid, clienti bigint, attivita_aperte bigint, attivita_in_ritardo bigint, controlli_aperti bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_oggi date := (now() AT TIME ZONE 'Europe/Rome')::date; v_aziende uuid[];
BEGIN
  PERFORM private.studio_ruolo(p_studio);
  PERFORM private.studio_verifica_periodo(p_dal, p_al);
  v_aziende := private.studio_aziende(p_studio);
  RETURN QUERY
  SELECT m.user_id,
         (SELECT count(*) FROM public.studio_clienti c WHERE c.firm_id = p_studio AND c.responsabile = m.user_id AND c.company_id = ANY (v_aziende)),
         (SELECT count(*) FROM public.studio_attivita t WHERE t.firm_id = p_studio AND t.assegnata_a = m.user_id AND t.stato IN ('da_fare', 'in_corso') AND t.company_id = ANY (v_aziende)),
         (SELECT count(*) FROM public.studio_attivita t WHERE t.firm_id = p_studio AND t.assegnata_a = m.user_id AND t.stato IN ('da_fare', 'in_corso') AND t.scadenza < v_oggi AND t.company_id = ANY (v_aziende)),
         (SELECT count(*) FROM public.studio_revisione_controlli r WHERE r.firm_id = p_studio AND r.assegnato_a = m.user_id AND r.dal = p_dal AND r.al = p_al
             AND r.stato NOT IN ('verificato', 'non_applicabile') AND r.company_id = ANY (v_aziende))
    FROM public.accountant_firm_members m
   WHERE m.firm_id = p_studio AND m.status = 'active';
END;
$function$;

-- Sposta il lavoro di p_da a p_a (NULL = nessuno). Restituisce quante righe ha spostato per tipo.
CREATE OR REPLACE FUNCTION private.studio_sposta_lavoro(p_studio uuid, p_da uuid, p_a uuid, p_clienti boolean, p_attivita boolean, p_controlli boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_c integer := 0; v_t integer := 0; v_r integer := 0;
BEGIN
  IF p_clienti THEN
    UPDATE public.studio_clienti c SET responsabile = p_a, aggiornato_da = auth.uid(), aggiornato_il = now()
     WHERE c.firm_id = p_studio AND c.responsabile = p_da;
    GET DIAGNOSTICS v_c = ROW_COUNT;
  END IF;
  IF p_attivita THEN
    UPDATE public.studio_attivita t SET assegnata_a = p_a, aggiornata_il = now()
     WHERE t.firm_id = p_studio AND t.assegnata_a = p_da AND t.stato IN ('da_fare', 'in_corso');
    GET DIAGNOSTICS v_t = ROW_COUNT;
  END IF;
  IF p_controlli THEN
    -- La revisione sale: chi aveva la pagina aperta riceve PT409 invece di riscrivere il vecchio incaricato.
    UPDATE public.studio_revisione_controlli r SET assegnato_a = p_a, revisione = r.revisione + 1, aggiornato_da = auth.uid(), aggiornato_il = now()
     WHERE r.firm_id = p_studio AND r.assegnato_a = p_da AND r.stato NOT IN ('verificato', 'non_applicabile');
    GET DIAGNOSTICS v_r = ROW_COUNT;
  END IF;
  RETURN jsonb_build_object('clienti', v_c, 'attivita', v_t, 'controlli', v_r);
END;
$function$;

CREATE OR REPLACE FUNCTION public.studio_passa_lavoro(p_studio uuid, p_da uuid, p_a uuid, p_clienti boolean, p_attivita boolean, p_controlli boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.studio_solo_responsabili(p_studio);
  IF p_da IS NULL OR p_da = p_a OR NOT (coalesce(p_clienti, false) OR coalesce(p_attivita, false) OR coalesce(p_controlli, false)) THEN
    RAISE EXCEPTION 'Scegli da chi a chi e cosa passare.' USING ERRCODE = '22023';
  END IF;
  -- Chi riceve deve lavorare nello studio; chi cede può anche non esserci più (lavoro rimasto a nome suo).
  PERFORM private.studio_verifica_collega(p_studio, p_a);
  PERFORM pg_advisory_xact_lock(hashtextextended('studio-lavoro:' || p_studio, 0));
  RETURN private.studio_sposta_lavoro(p_studio, p_da, p_a, coalesce(p_clienti, false), coalesce(p_attivita, false), coalesce(p_controlli, false));
END;
$function$;

CREATE OR REPLACE FUNCTION public.studio_disattiva_collega(p_studio uuid, p_utente uuid, p_a uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_io text := private.studio_solo_responsabili(p_studio); v_ruolo text; v_esito jsonb;
BEGIN
  IF p_utente IS NULL OR p_utente = auth.uid() THEN
    RAISE EXCEPTION 'Non puoi disattivare te stesso.' USING ERRCODE = '22023';
  END IF;
  SELECT m.role INTO v_ruolo FROM public.accountant_firm_members m WHERE m.firm_id = p_studio AND m.user_id = p_utente AND m.status = 'active';
  IF v_ruolo IS NULL THEN RAISE EXCEPTION 'Questa persona non è attiva nello studio.' USING ERRCODE = '22023'; END IF;
  IF v_ruolo = 'owner' OR (v_ruolo = 'admin' AND v_io <> 'owner') THEN
    RAISE EXCEPTION 'Un titolare non si disattiva da qui; un amministratore lo disattiva solo il titolare.' USING ERRCODE = '42501';
  END IF;
  IF p_a = p_utente THEN RAISE EXCEPTION 'Il lavoro va passato a un''altra persona.' USING ERRCODE = '22023'; END IF;
  PERFORM private.studio_verifica_collega(p_studio, p_a);
  PERFORM pg_advisory_xact_lock(hashtextextended('studio-lavoro:' || p_studio, 0));
  v_esito := private.studio_sposta_lavoro(p_studio, p_utente, p_a, true, true, true);
  UPDATE public.studio_sostituzioni s SET annullata_il = now()
   WHERE s.firm_id = p_studio AND s.annullata_il IS NULL AND (s.assente = p_utente OR s.sostituto = p_utente)
     AND s.al >= (now() AT TIME ZONE 'Europe/Rome')::date;
  UPDATE public.accountant_firm_members m SET status = 'suspended'
   WHERE m.firm_id = p_studio AND m.user_id = p_utente;
  RETURN v_esito;
END;
$function$;

REVOKE ALL ON FUNCTION private.studio_solo_responsabili(uuid), private.studio_sposta_lavoro(uuid, uuid, uuid, boolean, boolean, boolean)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION
  public.studio_colleghi(uuid), public.studio_sostituzioni(uuid),
  public.studio_crea_sostituzione(uuid, uuid, uuid, date, date, text), public.studio_annulla_sostituzione(uuid, uuid),
  public.studio_carico_colleghi(uuid, date, date),
  public.studio_passa_lavoro(uuid, uuid, uuid, boolean, boolean, boolean), public.studio_disattiva_collega(uuid, uuid, uuid)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.studio_colleghi(uuid), public.studio_sostituzioni(uuid),
  public.studio_crea_sostituzione(uuid, uuid, uuid, date, date, text), public.studio_annulla_sostituzione(uuid, uuid),
  public.studio_carico_colleghi(uuid, date, date),
  public.studio_passa_lavoro(uuid, uuid, uuid, boolean, boolean, boolean), public.studio_disattiva_collega(uuid, uuid, uuid)
TO authenticated;
