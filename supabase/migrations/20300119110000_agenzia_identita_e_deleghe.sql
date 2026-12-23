-- Va dopo 20291217190000_agenzia_lavoro_quotidiano (già in
-- produzione), di cui cambia alcune funzioni.
--
-- Chi è «l'agenzia» (revisione del 18/12, punti A1-A4, B12, C13, C14).
--
-- A1. Fino a qui l'agenzia era l'azienda di casa di chi entrava (profiles.company_id). Ma un
--     consulente invitato dal cliente X prende proprio X come azienda di casa
--     (company-access-manage, invito di un utente nuovo): la sua «agenzia» diventava X, e
--     appunti interni, attività, obiettivi, report e marchio finivano leggibili allo staff
--     di X, che figurava anche fra i suoi colleghi. Ora l'agenzia è un'identità esplicita
--     (agenzie + agenzia_membri) e non si deduce mai da profiles.company_id. Chi non è in
--     un'agenzia legge i numeri dei clienti a cui ha accesso, ma non ha appunti né attività
--     finché non crea la sua agenzia o non lo aggiungono.
--
-- A3. L'accesso ai dati del cliente resta della persona (multi_company_access e permessi
--     marketing, decisi dal cliente): è il cliente che apre i suoi numeri, e nessuna funzione
--     qui lo scavalca. In più:
--       - il cliente delega l'agenzia (agenzia_deleghe): per chi è in un'agenzia, l'area
--         agenzia mostra solo i clienti che hanno delegato quella agenzia;
--       - chi esce dall'agenzia, o la delega revocata, sospende (status 'suspended', non
--         cancella: il cliente la vede e la può riattivare) gli accessi di quella persona ai
--         clienti dell'agenzia. L'ultimo amministratore attivo di un'azienda non si sospende.
--
-- A4. Le tabelle dell'agenzia hanno company_id con ON DELETE CASCADE: entravano nel backup
--     settimanale del CLIENTE (admin_catalogo_backup prende ogni tabella con company_id),
--     cioè gli appunti interni dell'agenzia finivano in un file del cliente. Si escludono
--     dal backup col motivo scritto; la purga del cliente le cancella ancora, ed è giusto:
--     senza il cliente il lavoro su quel cliente non serve. agenzia_id ora ha la sua chiave
--     esterna su agenzie.
--
-- B12. Un'attività nata da una segnalazione porta la segnalazione (tipo di problema), con un
--     indice unico sulle aperte: un titolo ritoccato o due clic insieme non fanno doppioni.
-- C13. Gli elenchi lunghi dicono quante righe ci sono in tutto e i totali vengono dal server.
-- C14. Un report si salva per periodo (settimana, mese…): risalvare il mese in corso aggiorna
--     lo stesso report invece di crearne uno al giorno.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- ─── Identità ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.agenzie (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL CHECK (length(btrim(nome)) BETWEEN 1 AND 120),
  creata_da uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  creata_il timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.agenzia_membri (
  agenzia_id uuid NOT NULL REFERENCES public.agenzie(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  ruolo text NOT NULL DEFAULT 'membro' CHECK (ruolo IN ('titolare', 'membro')),
  aggiunto_da uuid,
  aggiunto_il timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (agenzia_id, user_id)
);
-- Una persona, un'agenzia: «la mia agenzia» non può essere ambigua.
CREATE UNIQUE INDEX IF NOT EXISTS agenzia_membri_una_per_persona ON public.agenzia_membri (user_id);

CREATE TABLE IF NOT EXISTS public.agenzia_inviti (
  agenzia_id uuid NOT NULL REFERENCES public.agenzie(id) ON DELETE CASCADE,
  email text NOT NULL CHECK (email = lower(email) AND length(email) <= 254),
  ruolo text NOT NULL DEFAULT 'membro' CHECK (ruolo IN ('titolare', 'membro')),
  invitato_da uuid,
  invitato_il timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (agenzia_id, email)
);
CREATE INDEX IF NOT EXISTS agenzia_inviti_email_idx ON public.agenzia_inviti (email);

-- La delega è del cliente: la concede chi ne è amministratore.
CREATE TABLE IF NOT EXISTS public.agenzia_deleghe (
  agenzia_id uuid NOT NULL REFERENCES public.agenzie(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  concessa_da uuid,
  concessa_il timestamptz NOT NULL DEFAULT now(),
  revocata_da uuid,
  revocata_il timestamptz,
  PRIMARY KEY (agenzia_id, company_id)
);
CREATE INDEX IF NOT EXISTS agenzia_deleghe_cliente_idx ON public.agenzia_deleghe (company_id) WHERE revocata_il IS NULL;

ALTER TABLE public.agenzie ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agenzia_membri ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agenzia_deleghe ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agenzia_inviti ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agenzie, public.agenzia_membri, public.agenzia_inviti, public.agenzia_deleghe FROM PUBLIC, anon, authenticated;

-- agenzia_id punta a un'agenzia vera. Il 18/12 le cinque tabelle erano vuote; se nel
-- frattempo qualcuno ha scritto righe col vecchio agenzia_id (un'azienda di casa), quelle
-- restano invisibili (nessuno ha più quell'agenzia) e la chiave resta NOT VALID: lo si dice.
DO $chiavi$
DECLARE t text; orfane bigint;
BEGIN
  FOREACH t IN ARRAY ARRAY['agenzia_clienti', 'agenzia_obiettivi', 'agenzia_report', 'agenzia_marchi', 'agenzia_attivita'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = t || '_agenzia_fk' AND conrelid = format('public.%I', t)::regclass) THEN
      EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (agenzia_id) REFERENCES public.agenzie(id) ON DELETE CASCADE NOT VALID', t, t || '_agenzia_fk');
    END IF;
    EXECUTE format('SELECT count(*) FROM public.%I x WHERE NOT EXISTS (SELECT 1 FROM public.agenzie a WHERE a.id = x.agenzia_id)', t) INTO orfane;
    IF orfane = 0 THEN
      EXECUTE format('ALTER TABLE public.%I VALIDATE CONSTRAINT %I', t, t || '_agenzia_fk');
    ELSE
      RAISE NOTICE '%: % righe col vecchio agenzia_id restano invisibili', t, orfane;
    END IF;
  END LOOP;
END;
$chiavi$;

-- ─── B12, C14: segnalazione sulle attività, periodo sui report ─────────────
ALTER TABLE public.agenzia_attivita ADD COLUMN IF NOT EXISTS segnalazione text CHECK (segnalazione ~ '^[a-z][a-z-]{1,40}$');
CREATE UNIQUE INDEX IF NOT EXISTS agenzia_attivita_segnalazione_aperta
  ON public.agenzia_attivita (agenzia_id, company_id, segnalazione) WHERE fatta_il IS NULL AND segnalazione IS NOT NULL;

ALTER TABLE public.agenzia_report ADD COLUMN IF NOT EXISTS periodo text NOT NULL DEFAULT 'altro'
  CHECK (periodo IN ('settimana', 'mese', 'trimestre', 'anno', 'altro'));
ALTER TABLE public.agenzia_report DROP CONSTRAINT IF EXISTS agenzia_report_agenzia_id_company_id_dal_al_key;
CREATE UNIQUE INDEX IF NOT EXISTS agenzia_report_per_periodo ON public.agenzia_report (agenzia_id, company_id, dal, periodo) WHERE periodo <> 'altro';
CREATE UNIQUE INDEX IF NOT EXISTS agenzia_report_intervallo ON public.agenzia_report (agenzia_id, company_id, dal, al) WHERE periodo = 'altro';

-- ─── Chi sono e con chi lavoro ─────────────────────────────────────────────
-- L'agenzia di chi chiama, o NULL. Per leggere: con NULL non si trova niente.
CREATE OR REPLACE FUNCTION private.agenzia_mia()
RETURNS uuid
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM private.agenzia_aziende() a WHERE a.livello = 'completo') THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT m.agenzia_id FROM public.agenzia_membri m WHERE m.user_id = auth.uid());
END;
$function$;

-- Per scrivere serve un'agenzia: lo si dice con un messaggio che la pagina riconosce.
CREATE OR REPLACE FUNCTION private.agenzia_mia_per_scrivere()
RETURNS uuid
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v uuid := private.agenzia_mia();
BEGIN
  IF v IS NULL THEN
    RAISE EXCEPTION 'Nessuna agenzia: creala o fatti aggiungere dalla pagina Team' USING ERRCODE = '42501';
  END IF;
  RETURN v;
END;
$function$;

CREATE OR REPLACE FUNCTION private.agenzia_titolare()
RETURNS uuid
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v uuid;
BEGIN
  IF auth.uid() IS NULL OR public.utente_bloccato() THEN RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501'; END IF;
  SELECT m.agenzia_id INTO v FROM public.agenzia_membri m WHERE m.user_id = auth.uid() AND m.ruolo = 'titolare';
  IF v IS NULL THEN RAISE EXCEPTION 'Solo il titolare dell''agenzia' USING ERRCODE = '42501'; END IF;
  RETURN v;
END;
$function$;

-- I colleghi: i membri della stessa agenzia, non bloccati. Fuori da un'agenzia, solo io.
CREATE OR REPLACE FUNCTION private.agenzia_colleghi()
RETURNS TABLE (uid uuid, nome text)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT p.id, coalesce(nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), p.email)
    FROM public.profiles p
   WHERE p.id = auth.uid()
      OR (p.id IN (SELECT m.user_id FROM public.agenzia_membri m WHERE m.agenzia_id = (SELECT private.agenzia_mia()))
          AND NOT coalesce(p.is_blocked, false) AND p.deleted_at IS NULL);
$function$;

-- Le aziende di chi chiama (una sola porta, come prima). L'accesso resta quello della
-- persona; chi è in un'agenzia vede qui solo i clienti che hanno delegato quella agenzia.
CREATE OR REPLACE FUNCTION private.agenzia_aziende()
RETURNS TABLE (cid uuid, livello text)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v_uid uuid := auth.uid(); v_agenzia uuid;
BEGIN
  IF v_uid IS NULL OR public.utente_bloccato() THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  SELECT m.agenzia_id INTO v_agenzia FROM public.agenzia_membri m WHERE m.user_id = v_uid;
  RETURN QUERY
  SELECT x.cid, private.agenzia_livello(x.cid)
    FROM (SELECT p.company_id AS cid FROM public.profiles p WHERE p.id = v_uid AND p.company_id IS NOT NULL
          UNION
          SELECT a.company_id FROM public.multi_company_access a
           WHERE a.user_id = v_uid AND a.status = 'active' AND (a.expires_at IS NULL OR a.expires_at > now())) x
    JOIN public.companies c ON c.id = x.cid AND NOT coalesce(c.is_platform_admin_company, false)
   WHERE v_agenzia IS NULL
      OR EXISTS (SELECT 1 FROM public.agenzia_deleghe d WHERE d.agenzia_id = v_agenzia AND d.company_id = x.cid AND d.revocata_il IS NULL);
END;
$function$;

-- Senza un marchio salvato si parte dal nome dell'agenzia, mai dall'azienda di casa.
CREATE OR REPLACE FUNCTION public.agenzia_marchio()
RETURNS TABLE (nome text, contatti text, logo text, salvato boolean)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT coalesce(m.nome, a.nome, ''), m.contatti, m.logo, m.agenzia_id IS NOT NULL
    FROM (SELECT private.agenzia_mia() AS mia) x
    LEFT JOIN public.agenzie a ON a.id = x.mia LEFT JOIN public.agenzia_marchi m ON m.agenzia_id = x.mia;
$function$;

CREATE OR REPLACE FUNCTION public.agenzia_marchio_salva(p_nome text, p_contatti text, p_logo text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  INSERT INTO public.agenzia_marchi AS m (agenzia_id, nome, contatti, logo)
  VALUES (private.agenzia_mia_per_scrivere(), btrim(p_nome), nullif(btrim(p_contatti), ''), nullif(p_logo, ''))
  ON CONFLICT (agenzia_id) DO UPDATE SET nome = EXCLUDED.nome, contatti = EXCLUDED.contatti, logo = EXCLUDED.logo, aggiornato_il = now();
END;
$function$;

-- ─── La mia agenzia: crearla, i membri, le deleghe ─────────────────────────
CREATE OR REPLACE FUNCTION public.agenzia_io()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v_ag uuid; v_ruolo text;
BEGIN
  IF auth.uid() IS NULL OR public.utente_bloccato() THEN RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501'; END IF;
  SELECT m.agenzia_id, m.ruolo INTO v_ag, v_ruolo FROM public.agenzia_membri m WHERE m.user_id = auth.uid();
  IF v_ag IS NULL THEN
    RETURN jsonb_build_object('agenzia', null, 'inviti', coalesce((SELECT jsonb_agg(jsonb_build_object('id', a.id, 'nome', a.nome, 'ruolo', x.ruolo) ORDER BY a.nome)
      FROM private.agenzia_inviti_miei() x JOIN public.agenzie a ON a.id = x.agenzia_id), '[]'));
  END IF;
  RETURN jsonb_build_object(
    'agenzia', (SELECT jsonb_build_object('id', a.id, 'nome', a.nome) FROM public.agenzie a WHERE a.id = v_ag),
    'ruolo', v_ruolo,
    'membri', coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'nome', coalesce(nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), p.email),
        'email', CASE WHEN v_ruolo = 'titolare' THEN p.email END, 'ruolo', m.ruolo, 'io', p.id = auth.uid()) ORDER BY m.ruolo DESC, p.first_name, p.last_name)
      FROM public.agenzia_membri m JOIN public.profiles p ON p.id = m.user_id WHERE m.agenzia_id = v_ag), '[]'),
    'in_attesa', CASE WHEN v_ruolo = 'titolare' THEN coalesce((SELECT jsonb_agg(jsonb_build_object('email', i.email, 'scaduto', i.invitato_il <= now() - interval '30 days') ORDER BY i.email)
      FROM public.agenzia_inviti i WHERE i.agenzia_id = v_ag), '[]') END,
    -- I clienti a cui arrivo io: delegati o no, e se posso concedere la delega (ne sono amministratore).
    'clienti', coalesce((SELECT jsonb_agg(jsonb_build_object('company_id', c.id, 'nome', c.name,
        'delegato', EXISTS (SELECT 1 FROM public.agenzia_deleghe d WHERE d.agenzia_id = v_ag AND d.company_id = c.id AND d.revocata_il IS NULL),
        'posso_delegare', public.e_amministratore_di(c.id)) ORDER BY c.name)
      FROM public.companies c
     WHERE NOT coalesce(c.is_platform_admin_company, false)
       AND (c.id = (SELECT p.company_id FROM public.profiles p WHERE p.id = auth.uid())
         OR c.id IN (SELECT a.company_id FROM public.multi_company_access a WHERE a.user_id = auth.uid() AND a.status = 'active'
                       AND (a.expires_at IS NULL OR a.expires_at > now())))), '[]'));
END;
$function$;

CREATE OR REPLACE FUNCTION public.agenzia_crea(p_nome text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v uuid;
BEGIN
  IF auth.uid() IS NULL OR public.utente_bloccato() THEN RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501'; END IF;
  IF EXISTS (SELECT 1 FROM public.agenzia_membri m WHERE m.user_id = auth.uid()) THEN
    RAISE EXCEPTION 'Fai già parte di un''agenzia' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.agenzie (nome, creata_da) VALUES (btrim(p_nome), auth.uid()) RETURNING id INTO v;
  INSERT INTO public.agenzia_membri (agenzia_id, user_id, ruolo, aggiunto_da) VALUES (v, auth.uid(), 'titolare', auth.uid());
  RETURN v;
END;
$function$;

CREATE OR REPLACE FUNCTION public.agenzia_rinomina(p_nome text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  UPDATE public.agenzie SET nome = btrim(p_nome) WHERE id = private.agenzia_titolare();
END;
$function$;

-- Nell'agenzia si entra solo accettando. Senza consenso il titolare avrebbe potuto aggiungere un dipendente di un
-- cliente e poi toglierlo: agenzia_sospendi_accessi gli avrebbe chiuso l'accesso alla sua stessa azienda.
-- L'invito è per email e risponde sempre allo stesso modo: non dice se quell'email ha un account.
CREATE OR REPLACE FUNCTION public.agenzia_membro_invita(p_email text, p_ruolo text DEFAULT 'membro')
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v_ag uuid := private.agenzia_titolare(); v_email text := lower(btrim(coalesce(p_email, '')));
BEGIN
  IF p_ruolo IS NULL OR p_ruolo NOT IN ('titolare', 'membro') THEN RAISE EXCEPTION 'Ruolo non valido' USING ERRCODE = '22023'; END IF;
  IF v_email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' OR length(v_email) > 254 THEN RAISE EXCEPTION 'Email non valida' USING ERRCODE = '22023'; END IF;
  PERFORM 1 FROM public.agenzie a WHERE a.id = v_ag FOR UPDATE;
  IF (SELECT count(*) FROM public.agenzia_inviti i WHERE i.agenzia_id = v_ag AND i.email <> v_email) >= 30 THEN
    RAISE EXCEPTION 'Troppi inviti in attesa: annullane qualcuno' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.agenzia_inviti (agenzia_id, email, ruolo, invitato_da) VALUES (v_ag, v_email, p_ruolo, auth.uid())
  ON CONFLICT (agenzia_id, email) DO UPDATE SET ruolo = EXCLUDED.ruolo, invitato_da = EXCLUDED.invitato_da, invitato_il = now();
END;
$function$;

CREATE OR REPLACE FUNCTION public.agenzia_invito_annulla(p_email text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  DELETE FROM public.agenzia_inviti WHERE agenzia_id = private.agenzia_titolare() AND email = lower(btrim(p_email));
END;
$function$;

-- Gli inviti di chi chiama: valgono per l'email confermata dell'account, non per quella scritta nel profilo.
CREATE OR REPLACE FUNCTION private.agenzia_inviti_miei()
RETURNS TABLE (agenzia_id uuid, ruolo text)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT i.agenzia_id, i.ruolo FROM auth.users u JOIN public.agenzia_inviti i ON i.email = lower(u.email)
   WHERE u.id = auth.uid() AND u.email_confirmed_at IS NOT NULL AND i.invitato_il > now() - interval '30 days';
$function$;

-- Accettare non dà nessun cliente: l'accesso lo concede il cliente.
CREATE OR REPLACE FUNCTION public.agenzia_invito_rispondi(p_agenzia uuid, p_accetto boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v_ruolo text;
BEGIN
  IF auth.uid() IS NULL OR public.utente_bloccato() THEN RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501'; END IF;
  SELECT x.ruolo INTO v_ruolo FROM private.agenzia_inviti_miei() x WHERE x.agenzia_id = p_agenzia;
  IF v_ruolo IS NULL THEN RAISE EXCEPTION 'Invito non trovato o scaduto' USING ERRCODE = '22023'; END IF;
  IF p_accetto IS TRUE THEN
    IF EXISTS (SELECT 1 FROM public.agenzia_membri m WHERE m.user_id = auth.uid()) THEN
      RAISE EXCEPTION 'Fai già parte di un''agenzia' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.agenzia_membri (agenzia_id, user_id, ruolo, aggiunto_da)
    SELECT p_agenzia, auth.uid(), v_ruolo, i.invitato_da FROM public.agenzia_inviti i JOIN auth.users u ON lower(u.email) = i.email
     WHERE i.agenzia_id = p_agenzia AND u.id = auth.uid();
  END IF;
  DELETE FROM public.agenzia_inviti i USING auth.users u WHERE i.agenzia_id = p_agenzia AND u.id = auth.uid() AND i.email = lower(u.email);
END;
$function$;

-- Sospende gli accessi di una persona ai clienti delegati a un'agenzia. Non tocca l'ultimo
-- amministratore attivo di un'azienda (resterebbe senza nessuno) né l'azienda di casa.
CREATE OR REPLACE FUNCTION private.agenzia_sospendi_accessi(p_agenzia uuid, p_utente uuid, p_azienda uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE n integer;
BEGIN
  UPDATE public.multi_company_access a SET status = 'suspended', updated_at = now()
   WHERE a.user_id = p_utente AND a.status = 'active'
     AND a.company_id IS DISTINCT FROM (SELECT p.company_id FROM public.profiles p WHERE p.id = p_utente)
     AND (p_azienda IS NULL OR a.company_id = p_azienda)
     AND a.company_id IN (SELECT d.company_id FROM public.agenzia_deleghe d WHERE d.agenzia_id = p_agenzia)
     AND NOT (a.access_role = 'company_admin' AND NOT EXISTS (
           SELECT 1 FROM public.multi_company_access b WHERE b.company_id = a.company_id AND b.user_id <> a.user_id
              AND b.access_role = 'company_admin' AND b.status = 'active'));
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$function$;

CREATE OR REPLACE FUNCTION public.agenzia_membro_togli(p_utente uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v_ag uuid := private.agenzia_titolare(); n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.agenzia_membri m WHERE m.agenzia_id = v_ag AND m.user_id = p_utente) THEN
    RAISE EXCEPTION 'Non fa parte della tua agenzia' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.agenzia_membri m WHERE m.agenzia_id = v_ag AND m.ruolo = 'titolare' AND m.user_id <> p_utente) THEN
    RAISE EXCEPTION 'L''agenzia resterebbe senza titolare' USING ERRCODE = '22023';
  END IF;
  n := private.agenzia_sospendi_accessi(v_ag, p_utente);
  DELETE FROM public.agenzia_membri WHERE agenzia_id = v_ag AND user_id = p_utente;
  -- Le sue attività aperte tornano «di nessuno»: si vedono e si riassegnano.
  UPDATE public.agenzia_attivita SET assegnata_a = NULL WHERE agenzia_id = v_ag AND assegnata_a = p_utente AND fatta_il IS NULL;
  UPDATE public.agenzia_clienti SET referente_id = NULL WHERE agenzia_id = v_ag AND referente_id = p_utente;
  RETURN n;
END;
$function$;

-- La delega la concede un amministratore del cliente: dal gestionale del cliente indicando
-- l'agenzia, o il titolare dell'agenzia stesso se è anche amministratore del cliente.
CREATE OR REPLACE FUNCTION public.agenzia_delega_concedi(p_azienda uuid, p_agenzia uuid DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v_ag uuid := coalesce(p_agenzia, (SELECT m.agenzia_id FROM public.agenzia_membri m WHERE m.user_id = auth.uid()));
BEGIN
  IF auth.uid() IS NULL OR public.utente_bloccato() OR NOT public.e_amministratore_di(p_azienda) THEN
    RAISE EXCEPTION 'Solo un amministratore del cliente concede la delega' USING ERRCODE = '42501';
  END IF;
  IF v_ag IS NULL OR NOT EXISTS (SELECT 1 FROM public.agenzie a WHERE a.id = v_ag) THEN
    RAISE EXCEPTION 'Agenzia non trovata' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.agenzia_deleghe (agenzia_id, company_id, concessa_da) VALUES (v_ag, p_azienda, auth.uid())
  ON CONFLICT (agenzia_id, company_id) DO UPDATE SET concessa_da = EXCLUDED.concessa_da, concessa_il = now(), revocata_da = NULL, revocata_il = NULL;
END;
$function$;

-- Revoca: l'amministratore del cliente, o il titolare dell'agenzia. Sospende gli accessi dei
-- membri dell'agenzia a quel cliente.
CREATE OR REPLACE FUNCTION public.agenzia_delega_revoca(p_azienda uuid, p_agenzia uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v_mia uuid := (SELECT m.agenzia_id FROM public.agenzia_membri m WHERE m.user_id = auth.uid() AND m.ruolo = 'titolare');
  v_ag uuid := coalesce(p_agenzia, v_mia); n integer := 0; m record;
BEGIN
  IF auth.uid() IS NULL OR public.utente_bloccato() OR v_ag IS NULL
     OR NOT (public.e_amministratore_di(p_azienda) OR coalesce(v_ag = v_mia, false)) THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  FOR m IN SELECT x.user_id FROM public.agenzia_membri x WHERE x.agenzia_id = v_ag AND x.user_id <> auth.uid() LOOP
    n := n + private.agenzia_sospendi_accessi(v_ag, m.user_id, p_azienda);
  END LOOP;
  UPDATE public.agenzia_deleghe SET revocata_il = now(), revocata_da = auth.uid() WHERE agenzia_id = v_ag AND company_id = p_azienda AND revocata_il IS NULL;
  RETURN n;
END;
$function$;

-- Lato cliente: quali agenzie hanno la delega (per l'amministratore che la gestisce).
CREATE OR REPLACE FUNCTION public.agenzia_deleghe_cliente(p_azienda uuid)
RETURNS TABLE (agenzia_id uuid, agenzia text, concessa_il timestamptz, revocata_il timestamptz, membri integer)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR public.utente_bloccato() OR NOT public.e_amministratore_di(p_azienda) THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT d.agenzia_id, a.nome, d.concessa_il, d.revocata_il, (SELECT count(*)::integer FROM public.agenzia_membri m WHERE m.agenzia_id = d.agenzia_id)
    FROM public.agenzia_deleghe d JOIN public.agenzie a ON a.id = d.agenzia_id WHERE d.company_id = p_azienda ORDER BY d.revocata_il NULLS FIRST, a.nome;
END;
$function$;

-- ─── Scritture che ora pretendono un'agenzia ───────────────────────────────
CREATE OR REPLACE FUNCTION public.agenzia_scheda_salva(
  p_azienda uuid, p_mese date, p_lead integer, p_costo_lead numeric, p_budget numeric, p_vendite integer, p_referente uuid, p_note text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v_mia uuid := private.agenzia_mia_per_scrivere();
BEGIN
  PERFORM private.agenzia_pretendi(p_azienda);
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

-- C14: un periodo con nome (mese, settimana…) ha un report solo, che si aggiorna.
DROP FUNCTION IF EXISTS public.agenzia_report_salva(uuid, date, date, text);
CREATE OR REPLACE FUNCTION public.agenzia_report_salva(p_azienda uuid, p_dal date, p_al date, p_commento text, p_periodo text DEFAULT 'altro')
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v_id uuid; v_mia uuid := private.agenzia_mia_per_scrivere(); v_periodo text := coalesce(nullif(p_periodo, ''), 'altro');
  v_dati jsonb := public.agenzia_report_dati(p_azienda, p_dal, p_al);
BEGIN
  IF v_periodo NOT IN ('settimana', 'mese', 'trimestre', 'anno', 'altro') THEN RAISE EXCEPTION 'Periodo non valido' USING ERRCODE = '22023'; END IF;
  IF v_periodo = 'altro' THEN
    INSERT INTO public.agenzia_report AS r (agenzia_id, company_id, dal, al, periodo, commento, dati, salvato_da)
    VALUES (v_mia, p_azienda, p_dal, p_al, 'altro', coalesce(btrim(p_commento), ''), v_dati, auth.uid())
    ON CONFLICT (agenzia_id, company_id, dal, al) WHERE periodo = 'altro'
    DO UPDATE SET commento = EXCLUDED.commento, dati = EXCLUDED.dati, salvato_da = EXCLUDED.salvato_da, salvato_il = now()
    RETURNING r.id INTO v_id;
  ELSE
    INSERT INTO public.agenzia_report AS r (agenzia_id, company_id, dal, al, periodo, commento, dati, salvato_da)
    VALUES (v_mia, p_azienda, p_dal, p_al, v_periodo, coalesce(btrim(p_commento), ''), v_dati, auth.uid())
    ON CONFLICT (agenzia_id, company_id, dal, periodo) WHERE periodo <> 'altro'
    DO UPDATE SET al = EXCLUDED.al, commento = EXCLUDED.commento, dati = EXCLUDED.dati, salvato_da = EXCLUDED.salvato_da, salvato_il = now()
    RETURNING r.id INTO v_id;
  END IF;
  RETURN v_id;
END;
$function$;

-- C13: «totale» dice quante righe ci sono anche oltre le 500 mostrate.
DROP FUNCTION IF EXISTS public.agenzia_report_elenco(uuid);
CREATE OR REPLACE FUNCTION public.agenzia_report_elenco(p_azienda uuid DEFAULT NULL)
RETURNS TABLE (id uuid, company_id uuid, azienda text, dal date, al date, periodo text, commento text, salvato_il timestamptz, salvato_da text,
               lead bigint, vendite bigint, valore numeric, totale bigint)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT r.id, r.company_id, c.name, r.dal, r.al, r.periodo, r.commento, r.salvato_il, nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''),
         (r.dati #>> '{cliente,lead}')::bigint, (r.dati #>> '{cliente,vendite}')::bigint, (r.dati #>> '{cliente,valore_vendite}')::numeric, count(*) OVER ()
    FROM private.agenzia_aziende() a JOIN public.agenzia_report r ON r.company_id = a.cid JOIN public.companies c ON c.id = a.cid
    LEFT JOIN public.profiles p ON p.id = r.salvato_da
   WHERE a.livello = 'completo' AND r.agenzia_id = (SELECT private.agenzia_mia()) AND (p_azienda IS NULL OR a.cid = p_azienda)
   ORDER BY r.al DESC, r.salvato_il DESC LIMIT 500;
$function$;

-- B12, C13: la segnalazione da cui è nata, chi l'ha chiusa davvero, e il totale.
DROP FUNCTION IF EXISTS public.agenzia_attivita_elenco(boolean);
CREATE OR REPLACE FUNCTION public.agenzia_attivita_elenco(p_fatte boolean DEFAULT false)
RETURNS TABLE (id uuid, company_id uuid, azienda text, titolo text, note text, scadenza date, ripete text, assegnata_a uuid, persona text,
               creata_il timestamptz, fatta_il timestamptz, fatta_da uuid, chi_ha_fatto text, segnalazione text, totale bigint)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT t.id, t.company_id, c.name, t.titolo, t.note, t.scadenza, t.ripete, t.assegnata_a, nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''),
         t.creata_il, t.fatta_il, t.fatta_da, nullif(btrim(concat_ws(' ', f.first_name, f.last_name)), ''), t.segnalazione, count(*) OVER ()
    FROM private.agenzia_aziende() a JOIN public.agenzia_attivita t ON t.company_id = a.cid JOIN public.companies c ON c.id = a.cid
    LEFT JOIN public.profiles p ON p.id = t.assegnata_a LEFT JOIN public.profiles f ON f.id = t.fatta_da
   WHERE a.livello = 'completo' AND t.agenzia_id = (SELECT private.agenzia_mia()) AND (t.fatta_il IS NOT NULL) = coalesce(p_fatte, false)
   ORDER BY t.fatta_il DESC NULLS LAST, t.scadenza NULLS LAST, t.creata_il LIMIT 500;
$function$;

-- B12: con p_segnalazione la stessa segnalazione aperta non nasce due volte: torna quella che c'è.
DROP FUNCTION IF EXISTS public.agenzia_attivita_salva(uuid, uuid, text, text, date, text, uuid);
CREATE OR REPLACE FUNCTION public.agenzia_attivita_salva(
  p_id uuid, p_azienda uuid, p_titolo text, p_note text, p_scadenza date, p_ripete text, p_assegnata uuid, p_segnalazione text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v_mia uuid := private.agenzia_mia_per_scrivere(); v_id uuid := p_id; v_prima uuid; v_seg text := nullif(btrim(p_segnalazione), '');
BEGIN
  PERFORM private.agenzia_pretendi(p_azienda);
  IF p_id IS NOT NULL THEN v_prima := (private.agenzia_attivita_mia(p_id)).assegnata_a; END IF;
  IF p_assegnata IS NOT NULL AND p_assegnata IS DISTINCT FROM v_prima AND NOT private.agenzia_segue(p_assegnata, p_azienda) THEN
    RAISE EXCEPTION 'Questa persona non ha accesso al cliente' USING ERRCODE = '22023';
  END IF;
  IF p_id IS NULL THEN
    IF v_seg IS NOT NULL THEN
      SELECT t.id INTO v_id FROM public.agenzia_attivita t
       WHERE t.agenzia_id = v_mia AND t.company_id = p_azienda AND t.segnalazione = v_seg AND t.fatta_il IS NULL;
      IF v_id IS NOT NULL THEN RETURN v_id; END IF;
    END IF;
    BEGIN
      INSERT INTO public.agenzia_attivita (agenzia_id, company_id, titolo, note, scadenza, partenza, ripete, assegnata_a, creata_da, segnalazione)
      VALUES (v_mia, p_azienda, btrim(p_titolo), nullif(btrim(p_note), ''), p_scadenza, p_scadenza, coalesce(p_ripete, 'mai'), p_assegnata, auth.uid(), v_seg)
      RETURNING id INTO v_id;
    EXCEPTION WHEN unique_violation THEN
      -- Due clic insieme: vince il primo, il secondo riceve la stessa attività.
      SELECT t.id INTO v_id FROM public.agenzia_attivita t
       WHERE t.agenzia_id = v_mia AND t.company_id = p_azienda AND t.segnalazione = v_seg AND t.fatta_il IS NULL;
    END;
  ELSE
    UPDATE public.agenzia_attivita SET company_id = p_azienda, titolo = btrim(p_titolo), note = nullif(btrim(p_note), ''),
           partenza = CASE WHEN scadenza IS DISTINCT FROM p_scadenza THEN p_scadenza ELSE partenza END, scadenza = p_scadenza,
           ripete = coalesce(p_ripete, 'mai'), assegnata_a = p_assegnata WHERE id = p_id;
  END IF;
  RETURN v_id;
END;
$function$;

-- C13: le campagne di tutti i clienti con i totali calcolati sul tutto, prima del taglio.
DROP FUNCTION IF EXISTS public.agenzia_campagne_clienti(date, date);
CREATE OR REPLACE FUNCTION public.agenzia_campagne_clienti(p_dal date, p_al date)
RETURNS TABLE (company_id uuid, azienda text, chiave text, campagna text, canale text, notorieta boolean,
               lead bigint, lead_prec bigint, vendite bigint, valore numeric, spesa numeric, spesa_prec numeric, ultima_spesa date,
               righe_totali bigint, lead_totali numeric, vendite_totali numeric, valore_totale numeric, spesa_totale numeric)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE v_aziende uuid[]; v_prec date := p_dal - (p_al - p_dal + 1);
BEGIN
  PERFORM private.agenzia_periodo_valido(p_dal, p_al);
  SELECT coalesce(array_agg(a.cid) FILTER (WHERE a.livello = 'completo'), '{}') INTO v_aziende FROM private.agenzia_aziende() a;
  RETURN QUERY
  SELECT c.company_id, z.name, c.chiave, c.campagna, c.canale, c.notorieta, c.lead, coalesce(p.lead, 0), c.vendite, c.valore, c.spesa, p.spesa, c.ultima_spesa,
         count(*) OVER (), sum(c.lead) OVER (), sum(c.vendite) OVER (), sum(c.valore) OVER (), sum(c.spesa) OVER ()
    FROM private.agenzia_campagne(v_aziende, p_dal, p_al) c
    JOIN public.companies z ON z.id = c.company_id
    LEFT JOIN private.agenzia_campagne(v_aziende, v_prec, p_dal - 1) p ON p.company_id = c.company_id AND p.chiave = c.chiave
   ORDER BY coalesce(c.spesa, 0) DESC, c.lead DESC, c.campagna
   LIMIT 1000;
END;
$function$;

-- ─── A4: il lavoro dell'agenzia non va nel backup del cliente ──────────────
-- Si aggiungono righe all'elenco esistente, senza ricopiarlo: chi lo cambia nel frattempo
-- non perde le sue.
DO $backup$
DECLARE corpo text := pg_get_functiondef('public.admin_backup_esclusioni()'::regprocedure); segno text := '  ) AS v(tabella, motivo)';
BEGIN
  IF position('agenzia_attivita' IN corpo) > 0 THEN RETURN; END IF;
  IF position(segno IN corpo) = 0 THEN RAISE EXCEPTION 'admin_backup_esclusioni: forma inattesa, da aggiornare a mano'; END IF;
  corpo := replace(corpo, segno, '  ,
    -- Lavoro dell''agenzia di marketing SUL cliente, non del cliente: appunti interni,
    -- obiettivi, report e attività appartengono all''agenzia (revisione del 18/12/2026).
    (''agenzia_clienti'',                   ''dell''''agenzia, non del cliente''),
    (''agenzia_obiettivi'',                 ''dell''''agenzia, non del cliente''),
    (''agenzia_report'',                    ''dell''''agenzia, non del cliente''),
    (''agenzia_attivita'',                  ''dell''''agenzia, non del cliente''),
    (''agenzia_marchi'',                    ''dell''''agenzia, non del cliente''),
    (''agenzia_membri'',                    ''dell''''agenzia, non del cliente''),
    (''agenzia_inviti'',                    ''dell''''agenzia, non del cliente''),
    (''agenzia_deleghe'',                   ''rapporto con l''''agenzia: si concede di nuovo'')
' || segno);
  EXECUTE corpo;
END;
$backup$;

-- ─── Permessi ──────────────────────────────────────────────────────────────
DO $permessi$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS firma, n.nspname AS schema
             FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
            WHERE (n.nspname = 'private' AND p.proname IN ('agenzia_mia', 'agenzia_mia_per_scrivere', 'agenzia_titolare', 'agenzia_colleghi', 'agenzia_aziende', 'agenzia_sospendi_accessi', 'agenzia_inviti_miei'))
               OR (n.nspname = 'public' AND p.proname IN ('agenzia_marchio', 'agenzia_marchio_salva', 'agenzia_io', 'agenzia_crea', 'agenzia_rinomina',
                   'agenzia_membro_invita', 'agenzia_invito_annulla', 'agenzia_invito_rispondi', 'agenzia_membro_togli', 'agenzia_delega_concedi', 'agenzia_delega_revoca', 'agenzia_deleghe_cliente',
                   'agenzia_scheda_salva', 'agenzia_report_salva', 'agenzia_report_elenco', 'agenzia_attivita_elenco', 'agenzia_attivita_salva', 'agenzia_campagne_clienti'))
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.firma);
    IF f.schema = 'public' THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.firma); END IF;
  END LOOP;
END;
$permessi$;

-- Dopo l'applicazione, da controllare (vedi CLAUDE.md):
--   select * from public.admin_backup_tabelle_scoperte();                        -- vuota
--   select * from public.v_funzioni_aperte_ad_anon where motivo = 'NON CLASSIFICATA'; -- vuota
--   select * from public.v_regole_che_pretendono_la_riga;                         -- nessuna riga nuova
-- e un insert vero, in transazione annullata, come utente di un'agenzia (agenzia_crea,
-- agenzia_delega_concedi, agenzia_attivita_salva) e come consulente con casa = cliente.
