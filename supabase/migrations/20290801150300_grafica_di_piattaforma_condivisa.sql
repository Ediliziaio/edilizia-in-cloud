-- «Preventivo non creato» anche dopo 20290801150000: la grafica del modello.
--
-- Il 02/12/2026 alle 15:24, mezz'ora dopo la prima correzione, Gaia Perri (renova
-- solution srl) riceveva ancora «Creazione progetto serramenti fallita». Nei log del
-- gateway: POST /rest/v1/sr_progetti?select=* → 403, error=42501, corpo da 34 KB.
--
-- Il corpo grosso è la chiave: quando il preventivo nasce da un MODELLO, il wizard manda
-- anche `modello_snapshot`, che contiene i percorsi delle immagini del modello. L'errore
-- vero non è una regola di riga ma il registro dei file:
--
--   42501: Storage reference company mismatch
--     private.commercial_storage_register → trigger commercial_storage_metadata
--
-- `commercial_storage_register` rifiuta ogni riferimento a un file che risulti già
-- rivendicato da un'altra azienda O messo «in quarantena». Le immagini del modello di
-- renova cadevano in tutt'e due le trappole:
--   · module-art/renova/{chi-siamo,consulenza,controlli,finale,posa,protezione}.jpg
--     in quarantena, intestati a renova stessa;
--   · module-art/serramenti.jpg, module-art/serramenti-finestre-dettaglio-v1.jpg,
--     pdf-stock/comune/consegna-documenti.jpg in quarantena, intestati a Demo Azienda 2.
--
-- Nel registro c'erano 146 oggetti in quarantena, su 10 aziende e 4 bucket, messi lì da
-- `commercial_storage_backfill`. Contando quante aziende li usano davvero:
--   · 83 li usa UNA SOLA azienda. Falsi positivi: il backfill mette in quarantena quando
--     lo stesso file è citato da un'ALTRA RIGA, non da un'altra azienda — e la grafica di
--     un modello compare, giustamente, in tutti i preventivi di quell'azienda.
--   · 63 li usano da 2 a 9 aziende: è la grafica di repertorio della piattaforma
--     (`pdf-stock/…`, `module-art/<materia>.jpg`). `pdf-stock/comune/consegna-documenti.jpg`
--     è citato da nove aziende: nessuna azienda carica un file che usano nove inquilini.
--
-- Nessuno dei 146 era un file privato finito in mano a un'altra azienda: i file privati
-- stanno sotto un prefisso con l'uuid dell'azienda, e quel controllo
-- (`Storage path company mismatch`) è un altro e resta identico. Mancava, in tutto
-- l'impianto, l'idea di FILE DI PIATTAFORMA CONDIVISO.
--
-- Due cambiamenti soli, dentro `commercial_storage_register`:
--  1. i percorsi `pdf-stock/…` e `module-art/…` senza prefisso azienda sono grafica di
--     piattaforma: non vengono rivendicati da nessuna azienda e non bloccano le altre;
--  2. si rifiuta solo il riferimento che appartiene A UN'ALTRA azienda. «Citato da più
--     righe» non è «conteso fra aziende», e la quarantena non deve vietare a un'azienda la
--     propria grafica. Un file davvero conteso fra due aziende resta rifiutato a entrambe,
--     perché ognuna vede il riferimento dell'altra.
--
-- Provato in transazione annullata con l'utente Gaia e lo snapshot vero da 31 KB:
-- preventivo creato. Con un percorso sotto il prefisso di un'altra azienda: ancora 42501.

SET LOCAL lock_timeout = '5s';

-- Grafica di repertorio della piattaforma: cartelle senza uuid di azienda nel percorso,
-- che più aziende usano di proposito. `commercial_storage_path_company` torna NULL proprio
-- quando il primo segmento non è l'uuid di un'azienda: è la differenza fra «file di
-- un'azienda» e «grafica di tutti».
CREATE OR REPLACE FUNCTION private.commercial_storage_grafica_condivisa(p_bucket text, p_path text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $fn$
  SELECT coalesce(p_path LIKE 'pdf-stock/%' OR p_path LIKE 'module-art/%', false)
     AND private.commercial_storage_path_company(p_bucket, p_path) IS NULL
$fn$;

REVOKE ALL ON FUNCTION private.commercial_storage_grafica_condivisa(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.commercial_storage_grafica_condivisa(text,text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.commercial_storage_register(p_table text, p_row jsonb, p_validate_actor boolean DEFAULT true, p_parent_action text DEFAULT 'edit'::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE refs jsonb;ref jsonb;company uuid;id uuid;bucket text;path text;count_refs int:=0;input jsonb;tab text;field text;decision jsonb;actor uuid:=auth.uid();integrity_error text;prefix uuid;
BEGIN
 IF private.commercial_storage_source_table(p_table) IS NULL THEN RETURN 0;END IF;
 company:=private.commercial_storage_company(p_table,p_row);id:=coalesce(private.commercial_storage_uuid(p_row->>'id'),CASE WHEN p_table IN('fv_template_pdf','sr_template_pdf') THEN company END);
 IF company IS NULL OR id IS NULL THEN RETURN 0;END IF;
 -- A classifier's free JSON is not a relationship grant. Such new uploads need
 -- staging; only a later real quote/order/survey reference can finalize them.
 IF p_table='document_analysis_results' THEN RETURN 0;END IF;
 IF p_table='preventivo_da_foto_runs' AND NOT EXISTS(SELECT 1 FROM public.quotes q WHERE q.ai_pdf_run_id=private.commercial_storage_uuid(p_row->>'id') AND q.company_id=company) THEN RETURN 0;END IF;
 IF p_table='computo_uploads' AND coalesce(p_row->>'quote_id',p_row->>'order_id',p_row->>'variante_di',p_row->>'ripartizione_origine_id') IS NULL THEN RETURN 0;END IF;
 refs:=private.commercial_storage_row_references(p_table,p_row);
 -- Collect every understood reference before validation/insertion. A bad first
 -- parent must not hide a second input/module path from quarantine review.
 IF p_table='quotes' THEN
  FOREACH field IN ARRAY ARRAY['computo_upload_id','ai_pdf_run_id'] LOOP
   IF p_row->>field IS NULL THEN CONTINUE;END IF;tab:=CASE field WHEN 'computo_upload_id' THEN 'computo_uploads' ELSE 'preventivo_da_foto_runs' END;
   IF to_regclass('public.'||tab) IS NULL THEN CONTINUE;END IF;
   EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE id=$1',tab) INTO input USING private.commercial_storage_uuid(p_row->>field);
   IF input IS NULL OR private.commercial_storage_company(tab,input) IS DISTINCT FROM company THEN integrity_error:=coalesce(integrity_error,'Storage input parent mismatch');END IF;
   IF input IS NOT NULL THEN refs:=refs||private.commercial_storage_references(input,private.commercial_storage_default_bucket(tab));END IF;
  END LOOP;
 END IF;
 IF p_table='quotes' AND p_row->>'source'~'^modulo:(fv|sr|rst|bagni|tetti|clm|ele|idr|pav|pis|computo):[0-9a-f-]{36}$' THEN
  field:=split_part(p_row->>'source',':',2);tab:=CASE field WHEN 'fv' THEN 'fv_progetti' WHEN 'sr' THEN 'sr_progetti' WHEN 'rst' THEN 'rst_progetti' WHEN 'bagni' THEN 'bgn_progetti' WHEN 'tetti' THEN 'tet_progetti' WHEN 'computo' THEN 'computo_preventivo_drafts' ELSE field||'_progetti' END;
  IF to_regclass('public.'||tab) IS NULL THEN integrity_error:=coalesce(integrity_error,'Storage module parent unavailable');
  ELSE
   EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE id=$1',tab) INTO input USING private.commercial_storage_uuid(split_part(p_row->>'source',':',3));
   IF input IS NULL OR private.commercial_storage_company(tab,input) IS DISTINCT FROM company THEN integrity_error:=coalesce(integrity_error,'Storage module parent mismatch');END IF;
   IF input IS NOT NULL THEN refs:=refs||private.commercial_storage_row_references(tab,input);END IF;
  END IF;
 END IF;
 IF integrity_error IS NOT NULL THEN
  IF NOT p_validate_actor THEN RAISE EXCEPTION USING MESSAGE=integrity_error,ERRCODE='42501',DETAIL=jsonb_build_object('references',refs)::text;END IF;
  RAISE EXCEPTION USING MESSAGE=integrity_error,ERRCODE='42501';
 END IF;
 -- A recognized company prefix is a deny-only identity check, never a grant.
 -- Some UUID-leading formats contain an order/item/user ID instead: only an
 -- actual companies row establishes this particular mismatch condition.
 FOR ref IN SELECT value FROM(SELECT DISTINCT value FROM jsonb_array_elements(refs)) entries ORDER BY value->>'bucket',value->>'path' LOOP
  bucket:=ref->>'bucket';path:=ref->>'path';
  -- (1) Grafica di piattaforma: non è di nessuna azienda, non si rivendica e non si
  -- contende. Senza questo, la prima azienda che usa un'immagine di repertorio la
  -- intesta a sé e la toglie a tutte le altre.
  IF private.commercial_storage_grafica_condivisa(bucket,path) THEN CONTINUE;END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('commercial-storage:'||bucket||':'||path,0));
  IF p_validate_actor AND NOT private.commercial_system_writer() THEN
   IF NOT private.commercial_storage_decision(actor,bucket,path,'view') AND EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id=bucket AND name=path) THEN RAISE EXCEPTION 'Existing storage object is not accessible' USING ERRCODE='42501';END IF;
   decision:=private.commercial_storage_source(actor,p_table,id,p_parent_action,company);IF decision->>'allowed'<>'true' THEN RAISE EXCEPTION 'Storage reference parent denied' USING ERRCODE='42501';END IF;
  END IF;
  prefix:=private.commercial_storage_path_company(bucket,path);
  IF prefix IS DISTINCT FROM company AND EXISTS(SELECT 1 FROM public.companies c WHERE c.id=prefix) THEN
   IF NOT p_validate_actor THEN RAISE EXCEPTION 'Storage path company mismatch' USING ERRCODE='42501',DETAIL=jsonb_build_object('references',refs)::text;END IF;
   RAISE EXCEPTION 'Storage path company mismatch' USING ERRCODE='42501';
  END IF;
  -- (2) Si vieta solo il riferimento di un'ALTRA azienda. «Citato da più righe» non è
  -- «conteso fra aziende»: la sentinella di quarantena dell'azienda stessa non le deve
  -- vietare la propria grafica. Un file davvero conteso resta vietato a entrambe, perché
  -- ognuna vede il riferimento dell'altra.
  IF EXISTS(SELECT 1 FROM private.commercial_storage_links WHERE bucket_id=bucket AND object_path=path AND company_id<>company) OR EXISTS(SELECT 1 FROM private.commercial_storage_claims WHERE bucket_id=bucket AND object_path=path AND company_id<>company) THEN
   IF NOT p_validate_actor THEN RAISE EXCEPTION 'Storage reference company mismatch' USING ERRCODE='42501',DETAIL=jsonb_build_object('references',refs)::text;END IF;
   RAISE EXCEPTION 'Storage reference company mismatch' USING ERRCODE='42501';
  END IF;
 END LOOP;
 -- The complete preflight succeeded; only now may any reference become a link.
 FOR ref IN SELECT value FROM(SELECT DISTINCT value FROM jsonb_array_elements(refs)) entries ORDER BY value->>'bucket',value->>'path' LOOP
  bucket:=ref->>'bucket';path:=ref->>'path';
  IF private.commercial_storage_grafica_condivisa(bucket,path) THEN CONTINUE;END IF;
  INSERT INTO private.commercial_storage_links(bucket_id,object_path,company_id,source_type,source_id,origin_table,origin_id,created_by,finalized_at) VALUES(bucket,path,company,p_table,id,p_table,id,actor,now()) ON CONFLICT DO NOTHING;
  -- Staging provenance remains sticky. Finalization removes only temporary access
  -- rules; every source (including an earlier private source) still participates.
  UPDATE private.commercial_storage_links SET finalized_at=coalesce(finalized_at,now()) WHERE bucket_id=bucket AND object_path=path AND(source_type<>'personal_upload' OR created_by=actor);
  count_refs:=count_refs+1;
 END LOOP;RETURN count_refs;
END $function$;
