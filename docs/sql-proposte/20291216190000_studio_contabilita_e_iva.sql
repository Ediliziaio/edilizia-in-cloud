-- PROPOSTA, NON APPLICATA. Contabilità generale e liquidazione IVA per lo studio delegato.
--
-- Chi può cosa, con una delega ATTIVA (invitata, sospesa o revocata = niente):
--   sola lettura / su approvazione → legge la contabilità, la liquidazione IVA, F24 e cespiti;
--   operativa                      → in più registra scritture, conferma e riapre le liquidazioni,
--                                    compila le impostazioni IVA e registra gli F24.
--
-- I numeri sono GLI STESSI dell'amministratore. Lo studio non è «membro commerciale»
-- dell'azienda: le regole restrittive su invoices, invoice_lines e prima_nota_entries gli
-- nascondono le fatture importate. Un calcolo fatto coi suoi permessi darebbe un'IVA più bassa
-- senza dirlo, quindi lo studio passa dalle funzioni di calcolo complete (quelle «raw» già in
-- uso), che controllano da sé la delega.
-- NON toccare le policy di invoices e scadenze per aprirle allo studio: il loro testo è
-- confrontato da private.scadenze_saldi_policy_contract, e una differenza ferma lo scadenzario
-- a tutte le aziende.
--
-- Da applicare fuori orario: CREATE POLICY blocca per un attimo le tabelle di auth.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- 1. Chi è lo studio ---------------------------------------------------------------------------

-- Una volta per query nelle policy: company_id = ANY((SELECT …)::uuid[]).
CREATE OR REPLACE FUNCTION private.studio_aziende_delegate(p_scrittura boolean)
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
  SELECT coalesce(array_agg(DISTINCT aca.company_id), '{}'::uuid[])
    FROM public.accountant_company_access aca
    JOIN public.accountant_firm_members fm ON fm.firm_id = aca.firm_id
   WHERE fm.user_id = auth.uid() AND fm.status = 'active' AND aca.status = 'active'
     AND (NOT coalesce(p_scrittura, true) OR aca.access_mode = 'operational')
     AND NOT public.utente_bloccato();
$f$;

CREATE OR REPLACE FUNCTION private.studio_delega_attiva(p_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
  SELECT coalesce(p_company = ANY (private.studio_aziende_delegate(false)), false);
$f$;

CREATE OR REPLACE FUNCTION private.studio_delega_operativa(p_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
  SELECT coalesce(p_company = ANY (private.studio_aziende_delegate(true)), false);
$f$;

REVOKE ALL ON FUNCTION private.studio_aziende_delegate(boolean), private.studio_delega_attiva(uuid),
  private.studio_delega_operativa(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.studio_aziende_delegate(boolean), private.studio_delega_attiva(uuid),
  private.studio_delega_operativa(uuid) TO authenticated, service_role;

-- 2. Contabilità generale: la delega in lettura legge ------------------------------------------

-- contabilita_puo_scrivere NON cambia: scrivono amministratori e delega operativa.
CREATE OR REPLACE FUNCTION public.contabilita_puo_leggere(p_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  SELECT auth.uid() IS NOT NULL AND public.user_can_access_company(p_company) IS TRUE
     AND (public.e_amministratore_di(p_company) OR public.has_role(auth.uid(), 'super_admin')
          OR private.studio_delega_attiva(p_company)
          OR p_company = ANY (public.aziende_con_permesso('can_view_prima_nota')));
$f$;

-- 3. Lettura di impostazioni IVA, liquidazioni, F24 e cespiti ----------------------------------

DROP POLICY IF EXISTS studio_lettura ON public.fiscalita_impostazioni_iva;
CREATE POLICY studio_lettura ON public.fiscalita_impostazioni_iva FOR SELECT TO authenticated
  USING (company_id = ANY ((SELECT private.studio_aziende_delegate(false))::uuid[]));
DROP POLICY IF EXISTS studio_inserisce ON public.fiscalita_impostazioni_iva;
CREATE POLICY studio_inserisce ON public.fiscalita_impostazioni_iva FOR INSERT TO authenticated
  WITH CHECK (company_id = ANY ((SELECT private.studio_aziende_delegate(true))::uuid[]));
DROP POLICY IF EXISTS studio_modifica ON public.fiscalita_impostazioni_iva;
CREATE POLICY studio_modifica ON public.fiscalita_impostazioni_iva FOR UPDATE TO authenticated
  USING (company_id = ANY ((SELECT private.studio_aziende_delegate(true))::uuid[]))
  WITH CHECK (company_id = ANY ((SELECT private.studio_aziende_delegate(true))::uuid[]));

DROP POLICY IF EXISTS studio_lettura ON public.f24_entries;
CREATE POLICY studio_lettura ON public.f24_entries FOR SELECT TO authenticated
  USING (company_id = ANY ((SELECT private.studio_aziende_delegate(false))::uuid[]));
DROP POLICY IF EXISTS studio_inserisce ON public.f24_entries;
CREATE POLICY studio_inserisce ON public.f24_entries FOR INSERT TO authenticated
  WITH CHECK (company_id = ANY ((SELECT private.studio_aziende_delegate(true))::uuid[]));
DROP POLICY IF EXISTS studio_modifica ON public.f24_entries;
CREATE POLICY studio_modifica ON public.f24_entries FOR UPDATE TO authenticated
  USING (company_id = ANY ((SELECT private.studio_aziende_delegate(true))::uuid[]))
  WITH CHECK (company_id = ANY ((SELECT private.studio_aziende_delegate(true))::uuid[]));

-- Le liquidazioni si scrivono solo con le funzioni: qui basta leggerle.
DROP POLICY IF EXISTS studio_lettura ON public.fiscal_reports;
CREATE POLICY studio_lettura ON public.fiscal_reports FOR SELECT TO authenticated
  USING (company_id = ANY ((SELECT private.studio_aziende_delegate(false))::uuid[]));
DROP POLICY IF EXISTS studio_lettura ON public.cespiti;
CREATE POLICY studio_lettura ON public.cespiti FOR SELECT TO authenticated
  USING (company_id = ANY ((SELECT private.studio_aziende_delegate(false))::uuid[]));

-- 4. Chi non è operativo non cambia una liquidazione, da qualunque funzione passi --------------

CREATE OR REPLACE FUNCTION private.studio_liquidazioni_guardia()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE c uuid := CASE WHEN tg_op = 'DELETE' THEN old.company_id ELSE new.company_id END;
BEGIN
  IF auth.uid() IS NOT NULL AND private.studio_delega_attiva(c) AND NOT private.studio_delega_operativa(c)
     AND c IS DISTINCT FROM public.get_my_company_id()
     AND NOT coalesce(public.e_amministratore_di(c), false)
     AND NOT coalesce(public.has_role(auth.uid(), 'super_admin'::public.app_role), false) THEN
    RAISE EXCEPTION 'La delega dello studio è in sola lettura.' USING ERRCODE = '42501';
  END IF;
  IF tg_op = 'DELETE' THEN RETURN old; END IF;
  RETURN new;
END $f$;
REVOKE ALL ON FUNCTION private.studio_liquidazioni_guardia() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS studio_liquidazioni_guardia ON public.fiscal_reports;
CREATE TRIGGER studio_liquidazioni_guardia BEFORE INSERT OR UPDATE OR DELETE ON public.fiscal_reports
  FOR EACH ROW EXECUTE FUNCTION private.studio_liquidazioni_guardia();

-- 5. Scrittura fiscale: F24, ricezione e detraibilità ------------------------------------------

-- fiscalita_verifica_scrittura resta com'è: la usano anche svincolo delle garanzie, chiusura dei
-- periodi e bonifici parlanti, che non si aprono allo studio.
CREATE OR REPLACE FUNCTION private.fiscalita_verifica_scrittura_iva(p_company uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
BEGIN
  IF private.studio_delega_operativa(p_company) THEN RETURN; END IF;
  PERFORM public.fiscalita_verifica_scrittura(p_company);
END $f$;
REVOKE ALL ON FUNCTION private.fiscalita_verifica_scrittura_iva(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.fiscalita_verifica_scrittura_iva(uuid) TO authenticated, service_role;

-- 6. Calcoli completi per lo studio ------------------------------------------------------------

-- Porte strette verso le tre funzioni «raw» che authenticated non può chiamare.
CREATE OR REPLACE FUNCTION private.studio_liquidazione_iva_righi(p_company uuid, p_anno integer, p_periodo integer, p_manuali jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
BEGIN
  IF NOT private.studio_delega_attiva(p_company) THEN RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501'; END IF;
  RETURN private.commercial_raw_rpc_1153376(p_company, p_anno, p_periodo, p_manuali);
END $f$;
CREATE OR REPLACE FUNCTION private.studio_liquidazione_iva_conferma(p_company uuid, p_anno integer, p_periodo integer, p_manuali jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
BEGIN
  IF NOT private.studio_delega_operativa(p_company) THEN
    RAISE EXCEPTION 'La delega dello studio è in sola lettura.' USING ERRCODE = '42501';
  END IF;
  RETURN private.commercial_raw_rpc_1153381(p_company, p_anno, p_periodo, p_manuali);
END $f$;
CREATE OR REPLACE FUNCTION private.studio_contabilita_genera(p_company uuid, p_anno integer, p_documento uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
BEGIN
  IF NOT private.studio_delega_operativa(p_company) THEN
    RAISE EXCEPTION 'La delega dello studio è in sola lettura.' USING ERRCODE = '42501';
  END IF;
  RETURN private.commercial_raw_rpc_1159044(p_company, p_anno, p_documento);
END $f$;
-- Elenco dei documenti di vendita per registri IVA ed esportazioni. La funzione resta invoker per
-- tutti gli altri e rifà i suoi controlli di completezza anche qui.
CREATE OR REPLACE FUNCTION private.studio_iva_documenti(p_company uuid, p_dal date, p_al date, p_solo_senza_importi boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
BEGIN
  IF NOT private.studio_delega_attiva(p_company) THEN RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501'; END IF;
  RETURN public.fattura_iva_documenti_protetti(p_company, p_dal, p_al, p_solo_senza_importi);
END $f$;
REVOKE ALL ON FUNCTION private.studio_iva_documenti(uuid,date,date,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.studio_iva_documenti(uuid,date,date,boolean) TO authenticated;

REVOKE ALL ON FUNCTION private.studio_liquidazione_iva_righi(uuid,integer,integer,jsonb),
  private.studio_liquidazione_iva_conferma(uuid,integer,integer,jsonb),
  private.studio_contabilita_genera(uuid,integer,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.studio_liquidazione_iva_righi(uuid,integer,integer,jsonb),
  private.studio_liquidazione_iva_conferma(uuid,integer,integer,jsonb),
  private.studio_contabilita_genera(uuid,integer,uuid) TO authenticated;

-- Le funzioni esistenti cambiano in un punto solo. Invece di ricopiare corpi da 15-25 kB (e
-- rimettere una versione vecchia), si modifica la definizione in uso: se il punto atteso non
-- c'è una volta sola, la migrazione si ferma senza cambiare niente.
DO $do$
DECLARE r record; v_def text; v_volte int;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    -- Lettura: la delega attiva, non solo quella operativa.
    ('public.liquidazioni_iva_anno(uuid,integer)', 'public.user_can_write_accountant_company(p_company)', 'private.studio_delega_attiva(p_company)', 'private.studio_delega_attiva(p_company)'),
    ('private.commercial_raw_rpc_1153376(uuid,integer,integer,jsonb)', 'public.user_can_write_accountant_company(p_company)', 'private.studio_delega_attiva(p_company)', 'private.studio_delega_attiva(p_company)'),
    ('private.commercial_raw_rpc_1460519(uuid,integer)', 'public.user_can_write_accountant_company(p_company)', 'private.studio_delega_attiva(p_company)', 'private.studio_delega_attiva(p_company)'),
    -- Scelta del calcolo: lo studio delegato usa quello completo.
    ('public.liquidazione_iva_periodo(uuid,text,integer,integer,integer)', 'IF private.commercial_rpc_restricted(', 'IF private.studio_delega_attiva($1) THEN RETURN private.commercial_raw_rpc_600548($1,$2,$3,$4,$5); END IF;IF private.commercial_rpc_restricted(', 'private.studio_delega_attiva('),
    ('public.iva_riepilogo_registri(uuid,integer,integer)', 'IF private.commercial_rpc_restricted(', 'IF private.studio_delega_attiva($1) THEN RETURN private.commercial_raw_rpc_1458820($1,$2,$3); END IF;IF private.commercial_rpc_restricted(', 'private.studio_delega_attiva('),
    ('public.iva_pro_rata_conguaglio(uuid,integer)', 'IF private.commercial_rpc_restricted(', 'IF private.studio_delega_attiva($1) THEN RETURN private.commercial_raw_rpc_1460519($1,$2); END IF;IF private.commercial_rpc_restricted(', 'private.studio_delega_attiva('),
    ('public.liquidazione_iva_righi(uuid,integer,integer,jsonb)', 'IF private.commercial_rpc_restricted(', 'IF private.studio_delega_attiva($1) THEN RETURN private.studio_liquidazione_iva_righi($1,$2,$3,$4); END IF;IF private.commercial_rpc_restricted(', 'private.studio_delega_attiva('),
    ('public.liquidazione_iva_conferma(uuid,integer,integer,jsonb)', 'IF private.commercial_rpc_restricted(', 'IF private.studio_delega_attiva($1) THEN RETURN private.studio_liquidazione_iva_conferma($1,$2,$3,$4); END IF;IF private.commercial_rpc_restricted(', 'private.studio_delega_attiva('),
    ('public.contabilita_genera_da_documenti(uuid,integer,uuid)', 'IF private.commercial_rpc_restricted(', 'IF private.studio_delega_attiva($1) THEN RETURN private.studio_contabilita_genera($1,$2,$3); END IF;IF private.commercial_rpc_restricted(', 'private.studio_delega_attiva('),
    ('public.contabilita_fine_anno(uuid,integer,boolean)', 'IF private.commercial_rpc_restricted(', 'IF private.studio_delega_attiva($1) THEN RETURN private.commercial_raw_rpc_1159841($1,$2,$3); END IF;IF private.commercial_rpc_restricted(', 'private.studio_delega_attiva('),
    ('public.contabilita_chiudi_esercizio(uuid,integer,boolean)', 'IF private.commercial_rpc_restricted(', 'IF private.studio_delega_attiva($1) THEN RETURN private.commercial_raw_rpc_1159845($1,$2,$3); END IF;IF private.commercial_rpc_restricted(', 'private.studio_delega_attiva('),
    ('public.contabilita_rimanenze(uuid,integer,boolean,numeric,numeric)', 'IF private.commercial_rpc_restricted(', 'IF private.studio_delega_attiva($1) THEN RETURN private.commercial_raw_rpc_1168143($1,$2,$3,$4,$5); END IF;IF private.commercial_rpc_restricted(', 'private.studio_delega_attiva('),
    -- Le righe nascoste dalle regole commerciali non sono «mancanti» per lo studio: chi chiama
    -- questa verifica calcola da definer, e l'elenco dei documenti ricontrolla la completezza.
    ('public.fattura_iva_verifica_azienda(uuid,date,date)', ' if exists(select 1 from public.invoices i where i.company_id=p_company', ' if private.studio_delega_attiva(p_company) is not true and exists(select 1 from public.invoices i where i.company_id=p_company', ' if private.studio_delega_attiva(p_company) is not true and exists(select 1 from public.invoices i where i.company_id=p_company'),
    ('public.fattura_iva_verifica_azienda(uuid,date,date)', '    or exists(select 1 from public.invoice_lines l join public.invoices i', '    or private.studio_delega_attiva(p_company) is not true and exists(select 1 from public.invoice_lines l join public.invoices i', '    or private.studio_delega_attiva(p_company) is not true and exists(select 1 from public.invoice_lines l join public.invoices i'),
    ('public.fattura_iva_documenti_protetti(uuid,date,date,boolean)', ' perform public.fattura_iva_verifica_azienda(p_company,p_dal,p_al);', ' if current_user=''authenticated'' and private.studio_delega_attiva(p_company) then return private.studio_iva_documenti(p_company,p_dal,p_al,p_solo_senza_importi); end if;
 perform public.fattura_iva_verifica_azienda(p_company,p_dal,p_al);', ' if current_user=''authenticated'' and private.studio_delega_attiva(p_company) then return private.studio_iva_documenti(p_company,p_dal,p_al,p_solo_senza_importi); end if;'),
    -- Scrittura fiscale dello studio operativo. Le ritenute di garanzia restano escluse.
    ('public.fiscalita_f24_anteprima(uuid,integer,integer)', 'public.fiscalita_verifica_scrittura(p_company)', 'private.fiscalita_verifica_scrittura_iva(p_company)', 'private.fiscalita_verifica_scrittura_iva('),
    ('public.fiscalita_f24_conferma(uuid,integer,integer,text,jsonb,text)', 'public.fiscalita_verifica_scrittura(p_company)', 'private.fiscalita_verifica_scrittura_iva(p_company)', 'private.fiscalita_verifica_scrittura_iva('),
    ('public.fiscalita_dichiara_ricezione(uuid,uuid[],date)', 'public.fiscalita_verifica_scrittura(p_company)', 'private.fiscalita_verifica_scrittura_iva(p_company)', 'private.fiscalita_verifica_scrittura_iva('),
    ('public.fiscalita_imposta_detraibilita(uuid,uuid[],numeric)', 'public.fiscalita_verifica_scrittura(p_company)', 'private.fiscalita_verifica_scrittura_iva(p_company)', 'private.fiscalita_verifica_scrittura_iva('),
    ('private.fiscalita_guard()', 'perform public.fiscalita_verifica_scrittura(c);', 'if tg_table_name=''f24_entries'' then perform private.fiscalita_verifica_scrittura_iva(c); else perform public.fiscalita_verifica_scrittura(c); end if;', 'private.fiscalita_verifica_scrittura_iva('),
    -- Rettifica: l'azienda della scrittura può essere quella di cui si ha la delega.
    ('public.contabilita_rettifica_scrittura(uuid,date,text,text,text,date,jsonb)', 's.company_id is distinct from public.get_effective_company_id()', '(s.company_id is distinct from public.get_effective_company_id() and not private.studio_delega_operativa(s.company_id))', 'private.studio_delega_operativa(')
  ) AS x(funzione, prima, dopo, segno) LOOP
    v_def := pg_catalog.pg_get_functiondef(r.funzione::regprocedure);
    CONTINUE WHEN strpos(v_def, r.segno) > 0;
    v_volte := (length(v_def) - length(replace(v_def, r.prima, ''))) / length(r.prima);
    IF v_volte <> 1 THEN
      RAISE EXCEPTION 'Punto da modificare trovato % volte in %', v_volte, r.funzione;
    END IF;
    EXECUTE replace(v_def, r.prima, r.dopo);
  END LOOP;
END $do$;
