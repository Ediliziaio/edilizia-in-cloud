-- Creare un preventivo dai preventivatori falliva per TUTTI (renova solution srl,
-- 02/12/2026: «Preventivo non creato — Creazione progetto serramenti fallita»).
--
-- Stessa causa già corretta per le opportunità in 20290801124000: il client scrive
-- con `insert(...).select("*")`, cioè INSERT ... RETURNING, e la RETURNING passa
-- dalle regole di SELECT. La restrittiva `commercial_document_source_select` chiama
-- `commercial_document_access(company_id, '<tabella>', id)` → `private.commercial_storage_source`,
-- che è STABLE SECURITY DEFINER e comincia leggendo la riga per id:
--
--   EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE id=$1', tab) INTO r ...
--   IF r IS NULL ... RETURN jsonb_build_object('allowed',false)
--
-- La riga appena inserita dallo stesso comando non è nello snapshot della funzione:
-- la lettura torna NULL, `allowed` è false e la RETURNING viene rifiutata con 42501.
-- Lo stesso INSERT senza RETURNING passava. Riguardava tutti gli undici moduli
-- (fv, sr, rst, bagni, tetti, clm, ele, idr, pav, pis, bozze di computo) e tutti i
-- ruoli, titolari e super admin compresi.
--
-- Correzione: la restrittiva di SELECT accetta anche la riga che non esiste affatto
-- nello snapshot del comando. In una SELECT normale ogni riga restituita è nello
-- snapshot, quindi la condizione è sempre falsa e nulla cambia; l'unico caso in cui
-- è vera è la RETURNING del proprio INSERT, già vagliato dalla restrittiva di INSERT
-- (`commercial_document_proposed_access`), che resta invariata. Le righe cancellate
-- logicamente (`deleted_at`) sono nello snapshot e restano negate.
--
-- Provato in transazioni annullate su renova solution srl: creazione riuscita per
-- Roberto Da Ros (solo assegnati attivo) e per Andrea Urban, inserimento in
-- un'altra azienda ancora rifiutato, righe visibili invariate (7 prima e dopo,
-- zero di altre aziende).

-- Le migrazioni con CREATE POLICY prendono un lock esclusivo sulle tabelle di
-- supautils.policy_grants (auth.users, storage.objects...) fino al COMMIT: meglio fallire
-- che tenere ferma l'autenticazione.
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION private.commercial_source_riga_non_nello_snapshot(p_type text, p_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $fn$
DECLARE tab text; esiste boolean;
BEGIN
  IF p_id IS NULL THEN RETURN false; END IF;
  tab := private.commercial_storage_source_table(p_type);
  IF tab IS NULL OR to_regclass('public.'||tab) IS NULL THEN RETURN false; END IF;
  EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I x WHERE x.id=$1)', tab) INTO esiste USING p_id;
  RETURN NOT esiste;
END $fn$;

REVOKE ALL ON FUNCTION private.commercial_source_riga_non_nello_snapshot(text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.commercial_source_riga_non_nello_snapshot(text,uuid) TO authenticated, service_role;

DO $do$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['fv_progetti','sr_progetti','rst_progetti','bgn_progetti','tet_progetti','clm_progetti','ele_progetti','idr_progetti','pav_progetti','pis_progetti','computo_preventivo_drafts'] LOOP
    IF to_regclass('public.'||t) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('DROP POLICY IF EXISTS commercial_document_source_select ON public.%I', t);
    EXECUTE format($p$CREATE POLICY commercial_document_source_select ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated USING (public.commercial_document_access(company_id, %L, id) OR private.commercial_source_riga_non_nello_snapshot(%L, id))$p$, t, t, t);
  END LOOP;
END $do$;
