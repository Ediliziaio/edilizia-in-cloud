-- DA APPLICARE: non è in produzione. Sta fuori da `supabase/migrations/` apposta, perché lì
-- entrerebbe da sola al primo push. Quando si applica: `apply_migration`, riallineare la
-- versione, e spostare il file in `supabase/migrations/` con quel numero.
--
-- Le foto di copertina di repertorio (`cover-stock/…`, cartella `public/cover-stock` del sito)
-- sono di tutti, come `pdf-stock/…` e `module-art/…` (20290801150300). Mancavano dall'elenco:
-- la prima azienda che le citava se le prendeva, e alle altre ogni modifica al modello
-- Serramenti rispondeva 42501 «Storage reference company mismatch». Trovato il 22/12/2026:
-- due aziende bloccate, nessuno di quei percorsi è un file caricato su storage.
--
-- Resta identico il resto: un percorso sotto l'uuid di un'azienda non è mai condiviso.

SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION private.commercial_storage_grafica_condivisa(p_bucket text, p_path text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $fn$
  SELECT coalesce(p_path LIKE 'pdf-stock/%' OR p_path LIKE 'module-art/%' OR p_path LIKE 'cover-stock/%', false)
     AND private.commercial_storage_path_company(p_bucket, p_path) IS NULL
$fn$;

REVOKE ALL ON FUNCTION private.commercial_storage_grafica_condivisa(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.commercial_storage_grafica_condivisa(text,text) TO authenticated, service_role;
