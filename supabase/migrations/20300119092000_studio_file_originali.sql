-- Lo studio con delega attiva apre gli originali: XML delle fatture (ricevute ed emesse importate) e allegati della
-- prima nota. Le righe le leggeva già (20300115091000), i file no: «Scarica XML» rispondeva che il file non c'è.
-- L'azienda è la prima cartella del percorso. Solo lettura, solo questi due archivi. Le regole restrittive già
-- presenti (uffici, completezza dell'originale) restano e valgono anche per lo studio.
--
-- Fuori orario: CREATE POLICY su storage.objects tiene per un attimo anche gli accessi (supautils).

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DROP POLICY IF EXISTS studio_file_originali ON storage.objects;
CREATE POLICY studio_file_originali ON storage.objects FOR SELECT TO authenticated
  USING (CASE WHEN bucket_id IN ('fatture-xml', 'prima-nota-attachments')
              THEN public.azienda_del_percorso(name) = ANY ((SELECT private.studio_aziende_delegate(false))::uuid[])
              ELSE false END);
