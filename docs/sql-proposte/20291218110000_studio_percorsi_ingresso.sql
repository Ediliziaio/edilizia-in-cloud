-- PROPOSTA, NON APPLICATA. Sta qui e non in supabase/migrations perché un file
-- in quella cartella va in produzione al primo push (vedi CLAUDE.md).
-- Si applica DOPO 20291216180000_area_studio_commercialista.sql e 20291218100000_studio_messaggi_impresa.sql
-- (usa private.studio_ruolo, private.studio_nome, private.azienda_solo_amministratore).
--
-- I percorsi con cui uno studio e un'impresa si trovano (master prompt §9), più il cambio di studio.
--
-- 1. L'impresa invita lo studio: c'è già (invite-accountant-to-company, accettazione dalla posta dello studio).
--    Qui non cambia niente; il referente lo sceglie lo studio quando accetta (lato interfaccia,
--    con studio_assegna_clienti).
--
-- 2. Lo studio chiede di collegare un'impresa già cliente, per partita IVA.
--    - La risposta allo studio è SEMPRE la stessa, che l'impresa esista o no: nessuno scopre da qui chi usa il
--      gestionale. Lo studio vede «in attesa» finché l'impresa non accetta; un rifiuto resta «in attesa» fino alla
--      scadenza (30 giorni) e poi diventa «scaduta», come una richiesta che nessuno ha mai visto.
--    - L'azienda non si sceglie quando si chiede: la richiesta la vede ogni azienda con quella partita IVA
--      (in produzione, il 18/12/2026, una partita IVA è già usata da due aziende), e il collegamento si fissa su
--      quella il cui amministratore accetta, scegliendo il livello.
--    - Niente doppioni: una sola richiesta aperta per studio e partita IVA; venti richieste al giorno per studio.
--
-- 3. Lo studio crea un'impresa nuova (create-accountant-company, servizio). La funzione registra la presa in
--    carico qui, con la sua chiave: un nuovo tentativo con la stessa chiave ritrova l'azienda e rifà solo l'invito.
--    Le quattro fasi si leggono separate: azienda creata, invito consegnato, titolare attivato, delega confermata.
--    La delega nasce attiva (lo studio deve poter configurare l'azienda) ma il titolare, al primo accesso, la vede
--    da confermare e sceglie il livello, oppure la revoca.
--
-- Cambio di studio. I dati dello studio (studio_clienti, studio_attivita, studio_chiusure, revisione, note,
-- messaggi) sono legati allo STUDIO: lo studio entrante non li vede, e le note non passano da uno studio all'altro.
-- Con la delega revocata o sospesa, le attività del vecchio studio restano ferme e invisibili a tutti (le funzioni
-- vogliono una delega attiva): se la delega torna, ritornano. I dati dell'azienda non si toccano.
-- Una cosa invece andava chiusa: le proposte di modifica ancora in attesa. `studio_decidi_richiesta` non guarda
-- lo stato della delega, quindi l'impresa poteva approvare la proposta di uno studio già revocato. Il trigger qui
-- sotto le fa scadere quando la delega smette di essere attiva (al 18/12/2026 i casi aperti erano zero).

-- ─── 2. Richieste di collegamento ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.studio_richieste_collegamento (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id uuid NOT NULL REFERENCES public.accountant_firms(id) ON DELETE CASCADE,
  partita_iva text NOT NULL CHECK (partita_iva ~ '^[0-9]{11}$'),
  messaggio text CHECK (length(messaggio) <= 1000),
  chiesta_da uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  creata_il timestamptz NOT NULL DEFAULT now(),
  scade_il timestamptz NOT NULL DEFAULT now() + interval '30 days',
  stato text NOT NULL DEFAULT 'in_attesa' CHECK (stato IN ('in_attesa', 'accettata', 'rifiutata', 'annullata')),
  company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  livello text CHECK (livello IN ('read_only', 'operational', 'approval_required')),
  decisa_da uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  decisa_il timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS studio_richieste_collegamento_una_aperta
  ON public.studio_richieste_collegamento(firm_id, partita_iva) WHERE stato = 'in_attesa';
CREATE INDEX IF NOT EXISTS studio_richieste_collegamento_piva ON public.studio_richieste_collegamento(partita_iva) WHERE stato = 'in_attesa';
ALTER TABLE public.studio_richieste_collegamento ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.studio_richieste_collegamento FROM PUBLIC, anon, authenticated;

-- ─── 3. Prese in carico (aziende create dallo studio) ─────────────────────
-- La scrive create-accountant-company col service role; nessun altro ci arriva se non dalle funzioni qui sotto.
CREATE TABLE IF NOT EXISTS public.studio_prese_in_carico (
  firm_id uuid NOT NULL REFERENCES public.accountant_firms(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  chiave text NOT NULL CHECK (length(chiave) BETWEEN 8 AND 80),
  creata_da uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  creata_il timestamptz NOT NULL DEFAULT now(),
  email_titolare text,
  invito_esito text NOT NULL DEFAULT 'senza_email'
    CHECK (invito_esito IN ('senza_email', 'inviato', 'utente_esistente', 'errore', 'utente_altra_azienda')),
  invito_il timestamptz,
  invito_errore text CHECK (length(invito_errore) <= 500),
  tentativi integer NOT NULL DEFAULT 1,
  delega_confermata_il timestamptz,
  confermata_da uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  PRIMARY KEY (firm_id, company_id),
  UNIQUE (firm_id, chiave)
);
ALTER TABLE public.studio_prese_in_carico ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.studio_prese_in_carico FROM PUBLIC, anon, authenticated;

-- ─── Appoggio ──────────────────────────────────────────────────────────────
-- «IT 01234567890», «01234 567 890» → «01234567890». Il resto lo decide il CHECK.
CREATE OR REPLACE FUNCTION private.partita_iva_pulita(p text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $function$
  SELECT regexp_replace(regexp_replace(upper(coalesce(p, '')), '[^0-9A-Z]', '', 'g'), '^IT', '');
$function$;
REVOKE ALL ON FUNCTION private.partita_iva_pulita(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.studio_solo_titolari(p_studio uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF private.studio_ruolo(p_studio) NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'Lo decidono il titolare e gli amministratori dello studio.' USING ERRCODE = '42501';
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION private.studio_solo_titolari(uuid) FROM PUBLIC, anon, authenticated;

-- ─── Lato studio ───────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.studio_chiedi_collegamento(p_studio uuid, p_partita_iva text, p_messaggio text)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_piva text := private.partita_iva_pulita(p_partita_iva);
  v_msg text := nullif(btrim(coalesce(p_messaggio, '')), '');
  v_risposta constant text := 'Richiesta registrata. Se l’impresa usa Edilizia in Cloud, il suo amministratore la trova nelle impostazioni e decide il livello; qui la vedi «in attesa» finché non risponde.';
BEGIN
  PERFORM private.studio_solo_titolari(p_studio);
  IF v_piva !~ '^[0-9]{11}$' THEN
    RAISE EXCEPTION 'Scrivi una partita IVA italiana di 11 cifre.' USING ERRCODE = '22023';
  END IF;
  IF length(v_msg) > 1000 THEN RAISE EXCEPTION 'Il messaggio è troppo lungo (al massimo 1000 caratteri).' USING ERRCODE = '22023'; END IF;
  -- I propri clienti lo studio li conosce già: qui dirlo non rivela niente a nessuno.
  IF EXISTS (SELECT 1 FROM public.accountant_company_access a JOIN public.companies c ON c.id = a.company_id
              WHERE a.firm_id = p_studio AND a.status = 'active' AND private.partita_iva_pulita(c.vat_number) = v_piva) THEN
    RETURN 'Questa impresa è già tra i tuoi clienti.';
  END IF;
  IF (SELECT count(*) FROM public.studio_richieste_collegamento r
       WHERE r.firm_id = p_studio AND r.creata_il > now() - interval '1 day') >= 20 THEN
    RAISE EXCEPTION 'Oggi lo studio ha già mandato 20 richieste: riprova domani.' USING ERRCODE = '54000';
  END IF;
  -- Dopo un rifiuto, niente richiesta nuova dello stesso studio per la stessa partita IVA fino alla scadenza della
  -- rifiutata: la risposta resta la stessa (lo studio non deve capire che è stata rifiutata).
  IF EXISTS (SELECT 1 FROM public.studio_richieste_collegamento r
              WHERE r.firm_id = p_studio AND r.partita_iva = v_piva AND r.stato = 'rifiutata' AND r.scade_il > now()) THEN
    RETURN v_risposta;
  END IF;
  -- Una sola aperta per partita IVA: ripeterla aggiorna il messaggio e la scadenza, non ne crea un'altra.
  UPDATE public.studio_richieste_collegamento r
     SET messaggio = coalesce(v_msg, r.messaggio), scade_il = greatest(r.scade_il, now() + interval '30 days')
   WHERE r.firm_id = p_studio AND r.partita_iva = v_piva AND r.stato = 'in_attesa';
  IF NOT FOUND THEN
    INSERT INTO public.studio_richieste_collegamento(firm_id, partita_iva, messaggio, chiesta_da)
    VALUES (p_studio, v_piva, v_msg, auth.uid());
  END IF;
  RETURN v_risposta;
END;
$function$;

-- Un rifiuto si mostra come «in attesa» fino alla scadenza: la risposta è la stessa di chi non l'ha mai vista.
CREATE OR REPLACE FUNCTION public.studio_richieste_collegamento(p_studio uuid)
RETURNS TABLE (id uuid, partita_iva text, messaggio text, chiesta_da text, creata_il timestamptz, scade_il timestamptz,
               stato text, company_id uuid, azienda text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.studio_ruolo(p_studio);
  RETURN QUERY
  SELECT r.id, r.partita_iva, r.messaggio, coalesce(private.studio_nome(r.chiesta_da), 'Ex collega'), r.creata_il, r.scade_il,
         CASE WHEN r.stato = 'accettata' THEN 'collegata'
              WHEN r.stato = 'annullata' THEN 'annullata'
              WHEN r.scade_il < now() THEN 'scaduta'
              ELSE 'in_attesa' END,
         CASE WHEN r.stato = 'accettata' THEN r.company_id END,
         CASE WHEN r.stato = 'accettata' THEN (SELECT c.name FROM public.companies c WHERE c.id = r.company_id) END
    FROM public.studio_richieste_collegamento r
   WHERE r.firm_id = p_studio AND r.creata_il > now() - interval '180 days'
   ORDER BY r.creata_il DESC
   LIMIT 200;
END;
$function$;

CREATE OR REPLACE FUNCTION public.studio_annulla_collegamento(p_studio uuid, p_richiesta uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.studio_solo_titolari(p_studio);
  UPDATE public.studio_richieste_collegamento r SET stato = 'annullata', decisa_da = auth.uid(), decisa_il = now()
   WHERE r.id = p_richiesta AND r.firm_id = p_studio AND r.stato = 'in_attesa';
  IF NOT FOUND THEN RAISE EXCEPTION 'Questa richiesta non è più in attesa.' USING ERRCODE = '22023'; END IF;
END;
$function$;

-- Le aziende create dallo studio con le quattro fasi. Solo quelle con delega ancora attiva.
CREATE OR REPLACE FUNCTION public.studio_prese_in_carico(p_studio uuid)
RETURNS TABLE (company_id uuid, azienda text, email_titolare text, creata_il timestamptz, invito_esito text, invito_il timestamptz,
               invito_errore text, tentativi integer, titolare_attivo boolean, delega_confermata_il timestamptz, livello text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.studio_ruolo(p_studio);
  RETURN QUERY
  SELECT p.company_id, c.name, p.email_titolare, p.creata_il, p.invito_esito, p.invito_il, p.invito_errore, p.tentativi,
         EXISTS (SELECT 1 FROM public.profiles pr JOIN public.user_roles ur ON ur.user_id = pr.id AND ur.role = 'company_admin'
                   JOIN auth.users u ON u.id = pr.id
                  WHERE pr.company_id = p.company_id AND u.last_sign_in_at IS NOT NULL),
         p.delega_confermata_il, a.access_mode
    FROM public.studio_prese_in_carico p
    JOIN public.accountant_company_access a ON a.firm_id = p.firm_id AND a.company_id = p.company_id AND a.status = 'active'
    JOIN public.companies c ON c.id = p.company_id
   WHERE p.firm_id = p_studio
   ORDER BY p.creata_il DESC;
END;
$function$;

-- ─── Lato impresa ──────────────────────────────────────────────────────────
-- Le richieste che riguardano questa azienda: la partita IVA è la sua, lo studio è attivo e non è già collegato.
CREATE OR REPLACE FUNCTION public.azienda_richieste_studio(p_azienda uuid)
-- Oltre al nome (che lo studio sceglie da sé) l'impresa vede la ragione sociale, la partita IVA e l'email dello studio:
-- deve poter riconoscere chi le chiede i dati prima di aprirglieli.
RETURNS TABLE (id uuid, firm_id uuid, studio text, ragione_sociale text, partita_iva text, email text, chiesta_da text,
               messaggio text, creata_il timestamptz, scade_il timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.azienda_solo_amministratore(p_azienda);
  RETURN QUERY
  SELECT r.id, r.firm_id, coalesce(nullif(btrim(f.brand_name), ''), f.name), f.name, f.vat_number, f.email,
         coalesce(private.studio_nome(r.chiesta_da), 'Lo studio'), r.messaggio, r.creata_il, r.scade_il
    FROM public.studio_richieste_collegamento r
    JOIN public.accountant_firms f ON f.id = r.firm_id AND f.status = 'active'
    JOIN public.companies c ON c.id = p_azienda
   WHERE r.stato = 'in_attesa' AND r.scade_il >= now()
     AND r.partita_iva = private.partita_iva_pulita(c.vat_number)
     AND NOT EXISTS (SELECT 1 FROM public.accountant_company_access a
                      WHERE a.firm_id = r.firm_id AND a.company_id = p_azienda AND a.status = 'active')
   ORDER BY r.creata_il;
END;
$function$;

CREATE OR REPLACE FUNCTION public.azienda_rispondi_studio(p_azienda uuid, p_richiesta uuid, p_accetta boolean, p_livello text)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_r public.studio_richieste_collegamento;
BEGIN
  PERFORM private.azienda_solo_amministratore(p_azienda);
  SELECT r.* INTO v_r FROM public.studio_richieste_collegamento r
    JOIN public.accountant_firms f ON f.id = r.firm_id AND f.status = 'active'
    JOIN public.companies c ON c.id = p_azienda
   WHERE r.id = p_richiesta AND r.stato = 'in_attesa' AND r.scade_il >= now()
     AND r.partita_iva = private.partita_iva_pulita(c.vat_number)
   FOR UPDATE OF r;
  IF v_r.id IS NULL THEN RAISE EXCEPTION 'Questa richiesta non è più in attesa.' USING ERRCODE = '22023'; END IF;

  IF NOT coalesce(p_accetta, false) THEN
    UPDATE public.studio_richieste_collegamento SET stato = 'rifiutata', company_id = p_azienda, decisa_da = auth.uid(), decisa_il = now()
     WHERE id = v_r.id;
    INSERT INTO public.accountant_audit_log(firm_id, company_id, user_id, action, resource_type, resource_id, metadata)
    VALUES (v_r.firm_id, p_azienda, auth.uid(), 'company.rifiuta_collegamento_studio', 'studio_richieste_collegamento', v_r.id, '{}'::jsonb);
    RETURN 'rifiutata';
  END IF;
  IF p_livello IS NULL OR p_livello NOT IN ('read_only', 'operational', 'approval_required') THEN
    RAISE EXCEPTION 'Scegli il livello: solo lettura, con approvazione oppure operativo.' USING ERRCODE = '22023';
  END IF;

  -- Una sola delega per studio e azienda (vincolo UNIQUE): se c'era, revocata o sospesa, torna attiva col livello scelto.
  INSERT INTO public.accountant_company_access(firm_id, company_id, status, access_mode, permissions, granted_by, accepted_by, accepted_at)
  VALUES (v_r.firm_id, p_azienda, 'active', p_livello,
          jsonb_build_object('finance', true, 'documents', true, 'management_control', true, 'jobs', true,
                             'requests', true, 'exports', true, 'write_actions', p_livello = 'operational'),
          auth.uid(), auth.uid(), now())
  ON CONFLICT (firm_id, company_id) DO UPDATE
     SET status = 'active', access_mode = excluded.access_mode, permissions = excluded.permissions,
         accepted_by = excluded.accepted_by, accepted_at = excluded.accepted_at, revoked_at = NULL, revoked_by = NULL;

  UPDATE public.studio_richieste_collegamento
     SET stato = 'accettata', company_id = p_azienda, livello = p_livello, decisa_da = auth.uid(), decisa_il = now()
   WHERE id = v_r.id;
  INSERT INTO public.accountant_audit_log(firm_id, company_id, user_id, action, resource_type, resource_id, metadata)
  VALUES (v_r.firm_id, p_azienda, auth.uid(), 'company.accetta_collegamento_studio', 'studio_richieste_collegamento', v_r.id,
          jsonb_build_object('livello', p_livello));
  RETURN 'accettata';
END;
$function$;

-- Le deleghe nate con un'azienda creata dallo studio, che il titolare non ha ancora confermato.
CREATE OR REPLACE FUNCTION public.azienda_deleghe_da_confermare(p_azienda uuid)
RETURNS TABLE (firm_id uuid, studio text, livello text, creata_il timestamptz, creata_da text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.azienda_solo_amministratore(p_azienda);
  RETURN QUERY
  SELECT p.firm_id, coalesce(nullif(btrim(f.brand_name), ''), f.name), a.access_mode, p.creata_il,
         coalesce(private.studio_nome(p.creata_da), 'Lo studio')
    FROM public.studio_prese_in_carico p
    JOIN public.accountant_company_access a ON a.firm_id = p.firm_id AND a.company_id = p.company_id AND a.status = 'active'
    JOIN public.accountant_firms f ON f.id = p.firm_id
   WHERE p.company_id = p_azienda AND p.delega_confermata_il IS NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.azienda_conferma_delega(p_azienda uuid, p_studio uuid, p_livello text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_prima text;
BEGIN
  PERFORM private.azienda_solo_amministratore(p_azienda);
  IF p_livello IS NULL OR p_livello NOT IN ('read_only', 'operational', 'approval_required') THEN
    RAISE EXCEPTION 'Scegli il livello: solo lettura, con approvazione oppure operativo.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.studio_prese_in_carico p SET delega_confermata_il = now(), confermata_da = auth.uid()
   WHERE p.company_id = p_azienda AND p.firm_id = p_studio AND p.delega_confermata_il IS NULL
     AND EXISTS (SELECT 1 FROM public.accountant_company_access a
                  WHERE a.firm_id = p_studio AND a.company_id = p_azienda AND a.status = 'active');
  IF NOT FOUND THEN RAISE EXCEPTION 'Non c’è una delega da confermare per questo studio.' USING ERRCODE = '22023'; END IF;
  SELECT a.access_mode INTO v_prima FROM public.accountant_company_access a WHERE a.firm_id = p_studio AND a.company_id = p_azienda;
  UPDATE public.accountant_company_access a
     SET access_mode = p_livello, permissions = a.permissions || jsonb_build_object('write_actions', p_livello = 'operational')
   WHERE a.firm_id = p_studio AND a.company_id = p_azienda;
  INSERT INTO public.accountant_audit_log(firm_id, company_id, user_id, action, resource_type, metadata)
  VALUES (p_studio, p_azienda, auth.uid(), 'company.conferma_delega_studio', 'accountant_company_access',
          jsonb_build_object('livello_prima', v_prima, 'livello_dopo', p_livello));
END;
$function$;

-- ─── Cambio di studio: le proposte in attesa non sopravvivono alla delega ─
CREATE OR REPLACE FUNCTION private.delega_non_attiva_chiude_proposte()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  UPDATE public.accountant_change_requests r
     SET status = 'expired', decided_at = now(), decision_note = 'Delega dello studio non più attiva'
   WHERE r.firm_id = NEW.firm_id AND r.company_id = NEW.company_id AND r.status = 'pending';
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.delega_non_attiva_chiude_proposte() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS delega_non_attiva_chiude_proposte ON public.accountant_company_access;
CREATE TRIGGER delega_non_attiva_chiude_proposte
  AFTER UPDATE OF status ON public.accountant_company_access
  FOR EACH ROW WHEN (OLD.status = 'active' AND NEW.status IN ('suspended', 'revoked'))
  EXECUTE FUNCTION private.delega_non_attiva_chiude_proposte();

-- Le eventuali rimaste da prima (zero il 18/12/2026): poche righe, una sola volta, ma con le protezioni.
DO $$
BEGIN
  SET LOCAL lock_timeout = '3s';
  SET LOCAL statement_timeout = '60s';
  UPDATE public.accountant_change_requests r
     SET status = 'expired', decided_at = now(), decision_note = 'Delega dello studio non più attiva'
   WHERE r.status = 'pending'
     AND NOT EXISTS (SELECT 1 FROM public.accountant_company_access a
                      WHERE a.firm_id = r.firm_id AND a.company_id = r.company_id AND a.status = 'active');
END $$;

-- ─── Permessi ──────────────────────────────────────────────────────────────
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.studio_chiedi_collegamento(uuid, text, text)', 'public.studio_richieste_collegamento(uuid)',
    'public.studio_annulla_collegamento(uuid, uuid)', 'public.studio_prese_in_carico(uuid)',
    'public.azienda_richieste_studio(uuid)', 'public.azienda_rispondi_studio(uuid, uuid, boolean, text)',
    'public.azienda_deleghe_da_confermare(uuid)', 'public.azienda_conferma_delega(uuid, uuid, text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
END $$;

-- Prova dopo l'applicazione (in transazione annullata, come un utente vero):
--   begin;
--   set local request.jwt.claims = '{"sub":"<titolare dello studio>","role":"authenticated"}';
--   set local role authenticated;
--   select public.studio_chiedi_collegamento('<studio>', '<partita IVA di un''azienda>', null);   -- stessa frase
--   select public.studio_chiedi_collegamento('<studio>', '99999999999', null);                    -- stessa frase
--   select stato from public.studio_richieste_collegamento('<studio>');                           -- in_attesa, in_attesa
--   rollback;
