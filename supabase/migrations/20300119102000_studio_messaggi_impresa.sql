-- Studio ↔ impresa: messaggi condivisi, separati dalle note interne dello studio, e chi dello studio opera sull'impresa.
-- Dopo 20300119090000 (area studio) e 20300119101000 (sostituzioni: studio_segue_cliente).
--
-- Regole
-- • Due cose diverse, in due posti diversi:
--   - le NOTE INTERNE dello studio restano dove sono (studio_clienti.nota, studio_attivita.nota, i motivi della revisione):
--     nessuna funzione dell'impresa le legge;
--   - i MESSAGGI stanno qui, in studio_messaggi: li leggono lo studio (deleghe attive) e gli amministratori dell'impresa.
-- • Lato studio: legge chi è attivo nello studio e ha la delega attiva; scrive chi non è lettore (studio_puo_scrivere).
-- • Lato impresa: legge e scrive solo l'amministratore dell'impresa (public.e_amministratore_di, che esclude chi è bloccato).
--   NON user_can_access_company: quella accetta anche il commercialista, che scriverebbe «come impresa».
--   Il super admin della piattaforma non scrive come impresa.
-- • Un messaggio non si modifica e non si cancella: è una conversazione fra due parti.
-- • «Letto» lo segna l'altra parte: i messaggi dello studio li segna letti l'impresa, e viceversa.
-- • Chi opera: per ogni studio con delega attiva, le persone attive con ruolo, chi segue l'impresa (responsabile o suo
--   sostituto di oggi) e se possono operare (delega «operativa» e ruolo diverso da lettore). Niente email né telefono.
--
-- Prova (in una transazione annullata, impersonando un utente vero):
--   begin;
--   set local request.jwt.claims = '{"sub":"<membro studio>","role":"authenticated"}'; set local role authenticated;
--   select public.studio_scrivi_messaggio('<studio>', '<azienda>', 'Ci mandate gli estratti di novembre?');
--   select * from public.studio_messaggi_cliente('<studio>', '<azienda>');
--   set local request.jwt.claims = '{"sub":"<amministratore azienda>","role":"authenticated"}';
--   select * from public.azienda_studi('<azienda>');
--   select * from public.azienda_messaggi_studio('<azienda>', '<studio>');      -- deve vedere il messaggio
--   select public.azienda_scrivi_allo_studio('<azienda>', '<studio>', 'Ve li mandiamo domani');
--   select * from public.studio_clienti;                                       -- deve fallire: permission denied
--   rollback;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE TABLE IF NOT EXISTS public.studio_messaggi (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id uuid NOT NULL REFERENCES public.accountant_firms(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  da_studio boolean NOT NULL,
  autore uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  testo text NOT NULL CHECK (length(btrim(testo)) BETWEEN 1 AND 2000),
  creato_il timestamptz NOT NULL DEFAULT now(),
  letto_il timestamptz
);
CREATE INDEX IF NOT EXISTS studio_messaggi_conversazione ON public.studio_messaggi(firm_id, company_id, creato_il DESC);
CREATE INDEX IF NOT EXISTS studio_messaggi_company ON public.studio_messaggi(company_id);
CREATE INDEX IF NOT EXISTS studio_messaggi_da_leggere ON public.studio_messaggi(firm_id) WHERE letto_il IS NULL AND NOT da_studio;
ALTER TABLE public.studio_messaggi ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.studio_messaggi FROM PUBLIC, anon, authenticated;

-- ─── Lato studio ───────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.studio_messaggi_cliente(p_studio uuid, p_azienda uuid)
RETURNS TABLE (id uuid, da_studio boolean, autore text, mio boolean, testo text, creato_il timestamptz, letto_il timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.studio_ruolo(p_studio);
  PERFORM private.studio_verifica_azienda(p_studio, p_azienda);
  RETURN QUERY
  SELECT m.id, m.da_studio, coalesce(private.studio_nome(m.autore), CASE WHEN m.da_studio THEN 'Ex collega' ELSE 'Impresa' END),
         m.autore = auth.uid(), m.testo, m.creato_il, m.letto_il
    FROM public.studio_messaggi m
   WHERE m.firm_id = p_studio AND m.company_id = p_azienda
   ORDER BY m.creato_il, m.id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.studio_scrivi_messaggio(p_studio uuid, p_azienda uuid, p_testo text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_id uuid;
BEGIN
  PERFORM private.studio_puo_scrivere(p_studio);
  PERFORM private.studio_verifica_azienda(p_studio, p_azienda);
  IF length(btrim(coalesce(p_testo, ''))) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'Il messaggio è vuoto o supera i 2000 caratteri.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.studio_messaggi(firm_id, company_id, da_studio, autore, testo)
  VALUES (p_studio, p_azienda, true, auth.uid(), btrim(p_testo)) RETURNING studio_messaggi.id INTO v_id;
  RETURN v_id;
END;
$function$;

-- Segna letti i messaggi dell'impresa. Anche il lettore: leggere non cambia niente per l'impresa se non la spunta.
CREATE OR REPLACE FUNCTION public.studio_messaggi_letti(p_studio uuid, p_azienda uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_n integer;
BEGIN
  PERFORM private.studio_ruolo(p_studio);
  PERFORM private.studio_verifica_azienda(p_studio, p_azienda);
  UPDATE public.studio_messaggi m SET letto_il = now()
   WHERE m.firm_id = p_studio AND m.company_id = p_azienda AND NOT m.da_studio AND m.letto_il IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$function$;

-- Per «Oggi» e per il portafoglio: quante imprese hanno scritto e lo studio non ha ancora letto.
CREATE OR REPLACE FUNCTION public.studio_messaggi_da_leggere(p_studio uuid)
RETURNS TABLE (company_id uuid, da_leggere integer, ultimo_il timestamptz, ultimo_testo text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_aziende uuid[];
BEGIN
  PERFORM private.studio_ruolo(p_studio);
  v_aziende := private.studio_aziende(p_studio);
  RETURN QUERY
  SELECT m.company_id, count(*)::integer, max(m.creato_il),
         (array_agg(left(m.testo, 140) ORDER BY m.creato_il DESC))[1]
    FROM public.studio_messaggi m
   WHERE m.firm_id = p_studio AND NOT m.da_studio AND m.letto_il IS NULL AND m.company_id = ANY (v_aziende)
   GROUP BY m.company_id
   ORDER BY max(m.creato_il) DESC;
END;
$function$;

-- ─── Lato impresa ──────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION private.azienda_solo_amministratore(p_azienda uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.e_amministratore_di(p_azienda) THEN
    RAISE EXCEPTION 'Lo vede e lo decide l''amministratore dell''azienda.' USING ERRCODE = '42501';
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION private.azienda_solo_amministratore(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.azienda_verifica_studio(p_azienda uuid, p_studio uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.accountant_company_access a JOIN public.accountant_firms f ON f.id = a.firm_id
                  WHERE a.company_id = p_azienda AND a.firm_id = p_studio AND a.status = 'active' AND f.status = 'active') THEN
    RAISE EXCEPTION 'Questo studio non ha una delega attiva sulla tua azienda.' USING ERRCODE = '42501';
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION private.azienda_verifica_studio(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Gli studi con delega attiva, chi ci lavora e chi segue l'impresa. Il nome dello studio è quello pubblico (marchio, se c'è).
CREATE OR REPLACE FUNCTION public.azienda_studi(p_azienda uuid)
RETURNS TABLE (firm_id uuid, studio text, livello text, persone jsonb, da_leggere integer, ultimo_il timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_oggi date := (now() AT TIME ZONE 'Europe/Rome')::date;
BEGIN
  PERFORM private.azienda_solo_amministratore(p_azienda);
  RETURN QUERY
  SELECT a.firm_id, coalesce(nullif(btrim(f.brand_name), ''), f.name), a.access_mode,
         coalesce((SELECT jsonb_agg(jsonb_build_object(
                    'nome', coalesce(private.studio_nome(m.user_id), 'Collega'),
                    'ruolo', m.role,
                    'segue', m.user_id = c.responsabile
                      OR EXISTS (SELECT 1 FROM public.studio_sostituzioni s
                                  WHERE s.firm_id = a.firm_id AND s.assente = c.responsabile AND s.sostituto = m.user_id
                                    AND s.annullata_il IS NULL AND v_oggi BETWEEN s.dal AND s.al),
                    'puo_operare', a.access_mode = 'operational' AND m.role <> 'viewer')
                    ORDER BY (m.user_id = c.responsabile) DESC, m.role = 'viewer', lower(coalesce(private.studio_nome(m.user_id), '')))
                     FROM public.accountant_firm_members m
                    WHERE m.firm_id = a.firm_id AND m.status = 'active'), '[]'::jsonb),
         (SELECT count(*)::integer FROM public.studio_messaggi x WHERE x.firm_id = a.firm_id AND x.company_id = p_azienda AND x.da_studio AND x.letto_il IS NULL),
         (SELECT max(x.creato_il) FROM public.studio_messaggi x WHERE x.firm_id = a.firm_id AND x.company_id = p_azienda)
    FROM public.accountant_company_access a
    JOIN public.accountant_firms f ON f.id = a.firm_id AND f.status = 'active'
    LEFT JOIN public.studio_clienti c ON c.firm_id = a.firm_id AND c.company_id = a.company_id
   WHERE a.company_id = p_azienda AND a.status = 'active'
   ORDER BY 2;
END;
$function$;

CREATE OR REPLACE FUNCTION public.azienda_messaggi_studio(p_azienda uuid, p_studio uuid)
RETURNS TABLE (id uuid, da_studio boolean, autore text, mio boolean, testo text, creato_il timestamptz, letto_il timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.azienda_solo_amministratore(p_azienda);
  PERFORM private.azienda_verifica_studio(p_azienda, p_studio);
  RETURN QUERY
  SELECT m.id, m.da_studio, coalesce(private.studio_nome(m.autore), CASE WHEN m.da_studio THEN 'Studio' ELSE 'Ex collega' END),
         m.autore = auth.uid(), m.testo, m.creato_il, m.letto_il
    FROM public.studio_messaggi m
   WHERE m.firm_id = p_studio AND m.company_id = p_azienda
   ORDER BY m.creato_il, m.id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.azienda_scrivi_allo_studio(p_azienda uuid, p_studio uuid, p_testo text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_id uuid;
BEGIN
  PERFORM private.azienda_solo_amministratore(p_azienda);
  PERFORM private.azienda_verifica_studio(p_azienda, p_studio);
  IF length(btrim(coalesce(p_testo, ''))) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'Il messaggio è vuoto o supera i 2000 caratteri.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.studio_messaggi(firm_id, company_id, da_studio, autore, testo)
  VALUES (p_studio, p_azienda, false, auth.uid(), btrim(p_testo)) RETURNING studio_messaggi.id INTO v_id;
  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.azienda_messaggi_letti(p_azienda uuid, p_studio uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_n integer;
BEGIN
  PERFORM private.azienda_solo_amministratore(p_azienda);
  PERFORM private.azienda_verifica_studio(p_azienda, p_studio);
  UPDATE public.studio_messaggi m SET letto_il = now()
   WHERE m.firm_id = p_studio AND m.company_id = p_azienda AND m.da_studio AND m.letto_il IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$function$;

DO $grant$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.studio_messaggi_cliente(uuid, uuid)', 'public.studio_scrivi_messaggio(uuid, uuid, text)',
    'public.studio_messaggi_letti(uuid, uuid)', 'public.studio_messaggi_da_leggere(uuid)',
    'public.azienda_studi(uuid)', 'public.azienda_messaggi_studio(uuid, uuid)',
    'public.azienda_scrivi_allo_studio(uuid, uuid, text)', 'public.azienda_messaggi_letti(uuid, uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
END;
$grant$;
