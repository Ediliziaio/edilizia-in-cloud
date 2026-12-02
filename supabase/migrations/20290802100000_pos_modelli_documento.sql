-- POS: riuso dei modelli PDF/DOCX già presenti nell'archivio documentale.
-- Solo schema: nessun modello o campo esistente viene aggiornato o riclassificato.
-- La fonte è una chiave del catalogo applicativo, non SQL, JSONPath o codice.
-- Il catalogo applicativo valida anche che la chiave sia conosciuta e pertinente;
-- questo vincolo difensivo controlla soltanto formato e lunghezza.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- Nome generato dal CHECK di colonna in 20260818000001_fea_documenti_sistema.sql.
-- Un nome/schema inatteso fa fallire la migrazione, senza rimuovere altri vincoli.
ALTER TABLE public.documento_templates
  DROP CONSTRAINT documento_templates_tipo_doc_check;
ALTER TABLE public.documento_templates
  ADD CONSTRAINT documento_templates_tipo_doc_check
  CHECK (tipo_doc IN (
    'generico', 'contratto', 'verbale', 'accettazione', 'modulo',
    'preventivo', 'sal', 'ddt', 'variante', 'pos'
  ));

-- NULL conserva il comportamento manuale/default dei campi già configurati.
-- Nessun default e nessun backfill: i dati originali restano identici.
ALTER TABLE public.documento_template_fields
  ADD COLUMN fonte_pos text NULL;
ALTER TABLE public.documento_template_fields
  ADD CONSTRAINT documento_template_fields_fonte_pos_check
  CHECK (fonte_pos IS NULL OR (
    char_length(fonte_pos) <= 100
    AND fonte_pos COLLATE "C" ~ '^[a-z]'
    AND fonte_pos COLLATE "C" !~ '[^a-z0-9_]'
  ));

COMMENT ON COLUMN public.documento_template_fields.fonte_pos IS
  'Chiave del catalogo POS deterministico da confermare in bozza; NULL mantiene il campo manuale. Non rappresenta una firma o approvazione.';

-- RLS, privilegi, policy storage e FK tenant (template_id, company_id) invariati.
COMMIT;

-- ROLLBACK NON DISTRUTTIVO
-- Prima disabilitare nell'app l'uso dei modelli POS e tornare al compilatore
-- precedente. Lasciare la colonna nullable e il tipo aggiuntivo: conservano
-- mappature e modelli eventualmente creati dopo il rilascio, senza modificarli.
-- NON eseguire DROP COLUMN, DELETE o riclassificazioni automatiche.
-- Ripristinare il solo CHECK tipo_doc precedente esclusivamente dopo aver
-- verificato che SELECT count(*) FROM public.documento_templates
-- WHERE tipo_doc = 'pos' restituisca zero. Se esistono modelli POS, mantenere
-- il vincolo esteso fino alla gestione esplicita e autorizzata dei documenti.
