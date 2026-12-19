-- I PDF di variante usano azienda/commessa/variante/documento/file.
-- Conserva i controlli del resolver e il formato storico degli allegati articolo.
DO $migration$
DECLARE
  definizione text := pg_get_functiondef('private.commercial_storage_path_sources(text,text)'::regprocedure);
  ramo text := $old$ELSIF p_bucket IN('order-attachments','order-variation-documents') THEN$old$;
BEGIN
  IF strpos(definizione,ramo)=0 THEN
    RAISE EXCEPTION 'Verificare il formato dei percorsi dei documenti di variante prima della migrazione';
  END IF;
  EXECUTE replace(definizione,ramo,$new$ELSIF p_bucket='order-variation-documents' AND array_length(p,1)>=5
    AND private.commercial_storage_uuid(p[1]) IS NOT NULL
    AND private.commercial_storage_uuid(p[2]) IS NOT NULL
    AND private.commercial_storage_uuid(p[3]) IS NOT NULL THEN
    company:=private.commercial_storage_uuid(p[1]);
    id:=private.commercial_storage_uuid(p[2]);
    kind:='orders';
  ELSIF p_bucket IN('order-attachments','order-variation-documents') THEN$new$);
END
$migration$;
