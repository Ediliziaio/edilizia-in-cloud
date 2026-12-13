SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

-- Anche i lettori operativi storici (promemoria, digest e previsioni) leggono
-- la data concordata. Fatture e XML mantengono le date fiscali originali.
CREATE OR REPLACE FUNCTION private.scadenza_concordata_aggiorna_operativa()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 UPDATE public.scadenze s SET due_date=NEW.data_concordata,alert_sent_at=NULL
 WHERE s.id=NEW.scadenza_id AND s.company_id=NEW.company_id
  AND s.status IN('da_pagare','parziale')
  AND (s.invoice_id IS NOT NULL OR s.notes ~ '\[DOC:[0-9a-f-]{36}\]')
  AND s.due_date IS DISTINCT FROM NEW.data_concordata;
 IF NOT FOUND AND NOT EXISTS(SELECT 1 FROM public.scadenze s
  WHERE s.id=NEW.scadenza_id AND s.company_id=NEW.company_id
   AND s.status IN('da_pagare','parziale') AND s.due_date=NEW.data_concordata
   AND (s.invoice_id IS NOT NULL OR s.notes ~ '\[DOC:[0-9a-f-]{36}\]')) THEN
  RAISE EXCEPTION 'Scadenza cambiata. Riapri la fattura prima di salvare.' USING ERRCODE='PT409';
 END IF;
 RETURN NEW;
END$$;
REVOKE ALL ON FUNCTION private.scadenza_concordata_aggiorna_operativa() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS scadenza_concordata_operativa ON public.scadenze_date_concordate;
CREATE TRIGGER scadenza_concordata_operativa AFTER INSERT OR UPDATE ON public.scadenze_date_concordate
 FOR EACH ROW EXECUTE FUNCTION private.scadenza_concordata_aggiorna_operativa();

-- Una rilettura/sincronizzazione del documento non annulla un accordo salvato.
CREATE OR REPLACE FUNCTION private.scadenza_preserva_data_concordata()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE concordata date;
BEGIN
 SELECT d.data_concordata INTO concordata FROM public.scadenze_date_concordate d
 WHERE d.scadenza_id=NEW.id AND d.company_id=NEW.company_id;
 IF concordata IS NOT NULL THEN NEW.due_date:=concordata; END IF;
 IF NEW.due_date IS DISTINCT FROM OLD.due_date THEN NEW.alert_sent_at:=NULL; END IF;
 RETURN NEW;
END$$;
REVOKE ALL ON FUNCTION private.scadenza_preserva_data_concordata() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS scadenze_preserva_data_concordata ON public.scadenze;
CREATE TRIGGER scadenze_preserva_data_concordata BEFORE UPDATE OF due_date ON public.scadenze
 FOR EACH ROW EXECUTE FUNCTION private.scadenza_preserva_data_concordata();

UPDATE public.scadenze s SET due_date=d.data_concordata,alert_sent_at=NULL
 FROM public.scadenze_date_concordate d
 WHERE s.id=d.scadenza_id AND s.company_id=d.company_id
  AND s.status IN('da_pagare','parziale') AND s.due_date IS DISTINCT FROM d.data_concordata;
