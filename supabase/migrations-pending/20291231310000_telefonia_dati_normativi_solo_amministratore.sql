-- DA APPLICARE SOLO CON L'OK DI FLORIN. Sta in migrations-pending: nessun push la porta in produzione.
--
-- I dati per comprare un numero (`company_telephony_compliance`) si potevano scrivere da QUALUNQUE utente dell'azienda,
-- compresa la colonna `stato`: bastava scriversi «approvato» da soli per superare il controllo che `telnyx-proxy` fa
-- prima di aprire un canone vero. E la carta d'identità del titolare la poteva aprire ogni dipendente.
--
-- Da qui: legge e scrive solo chi amministra l'azienda (o il super admin); lo stato e la nota della revisione li
-- decidono solo il super admin e il server (service role). Niente dati toccati.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DROP POLICY IF EXISTS company_compliance_select ON public.company_telephony_compliance;
CREATE POLICY company_compliance_select ON public.company_telephony_compliance FOR SELECT TO authenticated
  USING ((company_id = public.get_my_company_id() AND (SELECT public.e_amministratore_di(public.get_my_company_id()))) OR public.is_super_admin());

DROP POLICY IF EXISTS company_compliance_insert ON public.company_telephony_compliance;
CREATE POLICY company_compliance_insert ON public.company_telephony_compliance FOR INSERT TO authenticated
  WITH CHECK ((company_id = public.get_my_company_id() AND (SELECT public.e_amministratore_di(public.get_my_company_id()))) OR public.is_super_admin());

DROP POLICY IF EXISTS company_compliance_update ON public.company_telephony_compliance;
CREATE POLICY company_compliance_update ON public.company_telephony_compliance FOR UPDATE TO authenticated
  USING ((company_id = public.get_my_company_id() AND (SELECT public.e_amministratore_di(public.get_my_company_id()))) OR public.is_super_admin())
  WITH CHECK ((company_id = public.get_my_company_id() AND (SELECT public.e_amministratore_di(public.get_my_company_id()))) OR public.is_super_admin());

-- Chi scrive dal browser non sceglie lo stato: una riga nuova nasce «da compilare», su una esistente resta quello che c'è.
-- SECURITY INVOKER di proposito: `current_user` deve essere il ruolo di chi scrive (authenticated, service_role…).
CREATE OR REPLACE FUNCTION public.telefonia_stato_solo_revisione()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF current_user <> 'authenticated' OR public.is_super_admin() THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.stato := 'da_compilare';
    NEW.note_revisione := NULL;
    NEW.telnyx_requirement_group_id := NULL;
  ELSE
    -- Già inviati o approvati: cambiarli lascerebbe un'approvazione data ad altri dati.
    IF OLD.stato IN ('in_revisione', 'approvato') THEN
      RAISE EXCEPTION 'I dati sono in revisione o già approvati: per cambiarli scrivi all''assistenza.' USING ERRCODE = '42501';
    END IF;
    NEW.stato := OLD.stato;
    NEW.note_revisione := OLD.note_revisione;
    NEW.telnyx_requirement_group_id := OLD.telnyx_requirement_group_id;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.telefonia_stato_solo_revisione() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS telefonia_stato_solo_revisione ON public.company_telephony_compliance;
CREATE TRIGGER telefonia_stato_solo_revisione BEFORE INSERT OR UPDATE ON public.company_telephony_compliance
  FOR EACH ROW EXECUTE FUNCTION public.telefonia_stato_solo_revisione();

-- I documenti (carta d'identità, visura): solo chi amministra.
DROP POLICY IF EXISTS tc_docs_select ON storage.objects;
CREATE POLICY tc_docs_select ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'telephony-compliance' AND (((storage.foldername(name))[1] = public.get_my_company_id()::text AND (SELECT public.e_amministratore_di(public.get_my_company_id()))) OR public.is_super_admin()));
DROP POLICY IF EXISTS tc_docs_insert ON storage.objects;
CREATE POLICY tc_docs_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'telephony-compliance' AND (((storage.foldername(name))[1] = public.get_my_company_id()::text AND (SELECT public.e_amministratore_di(public.get_my_company_id()))) OR public.is_super_admin()));
DROP POLICY IF EXISTS tc_docs_update ON storage.objects;
CREATE POLICY tc_docs_update ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'telephony-compliance' AND (((storage.foldername(name))[1] = public.get_my_company_id()::text AND (SELECT public.e_amministratore_di(public.get_my_company_id()))) OR public.is_super_admin()));
DROP POLICY IF EXISTS tc_docs_delete ON storage.objects;
CREATE POLICY tc_docs_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'telephony-compliance' AND (((storage.foldername(name))[1] = public.get_my_company_id()::text AND (SELECT public.e_amministratore_di(public.get_my_company_id()))) OR public.is_super_admin()));
