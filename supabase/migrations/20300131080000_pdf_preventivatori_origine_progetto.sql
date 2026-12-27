-- Il PDF dei preventivatori (computo, bagni, tetti, …) si carica in quote-pdfs/<azienda>/moduli/<modulo>-<progetto>[-<versione>].pdf
-- PRIMA che il preventivo lo citi. commercial_storage_path_sources non conosceva quella cartella: senza una riga di
-- origine, nelle aziende con i permessi commerciali avanzati il caricamento era sempre rifiutato («new row violates
-- row-level security policy») e il preventivo non diventava né vinto né commessa.
-- L'origine c'è già: è il progetto scritto nel nome del file. Ora viene riconosciuta, e il permesso lo decide lei
-- (stessa azienda del percorso, stesso accesso al progetto). Un progetto che non esiste o è nel cestino non dà
-- origine: vale la regola di prima, che resta anche nelle aziende senza i permessi avanzati. Nessuna policy, nessun GRANT e nessun dato cambiano.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DO $moduli$
DECLARE
  prima record;
  nuovo text;
  ancora constant text := $a$  ELSIF p[2]='richieste' THEN id:=$a$;
  ramo constant text := $r$  ELSIF p[2]='moduli' AND cardinality(p)=3 THEN
   base:=lower(p[3]);
   IF base~'^(fv|sr|rst|bagni|tetti|clm|ele|idr|pav|pis|computo)-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})?[.]pdf$' THEN
    kind:=CASE split_part(base,'-',1) WHEN 'bagni' THEN 'bgn_progetti' WHEN 'tetti' THEN 'tet_progetti' WHEN 'computo' THEN 'computo_preventivo_drafts' ELSE split_part(base,'-',1)||'_progetti' END;
    id:=substring(base from length(split_part(base,'-',1))+2 for 36)::uuid;
    -- Solo dove i permessi commerciali avanzati sono accesi: nelle altre aziende il file resta di chi ci lavora, come oggi.
    IF to_regclass('public.'||kind) IS NOT NULL AND company IS NOT NULL AND private.commercial_storage_advanced(company) THEN
     EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I x WHERE x.id=$1 AND to_jsonb(x)->>''deleted_at'' IS NULL)',kind) INTO progetto_vivo USING id;
    END IF;
    IF progetto_vivo IS NOT TRUE THEN id:=NULL;kind:=NULL;END IF;
   END IF;
$r$;
BEGIN
  SELECT p.*, pg_get_functiondef(p.oid) definizione INTO prima FROM pg_proc p
   WHERE p.oid = 'private.commercial_storage_path_sources(text,text)'::regprocedure;
  IF strpos(prima.prosrc, $c$p[2]='moduli'$c$) > 0 THEN RETURN; END IF;
  IF cardinality(string_to_array(prima.prosrc, ancora)) <> 2 OR cardinality(string_to_array(prima.prosrc, 'base text;')) <> 2 THEN
    RAISE EXCEPTION 'commercial_storage_path_sources è cambiata: rivedere la migrazione.';
  END IF;
  nuovo := replace(replace(prima.prosrc, 'base text;', 'base text;progetto_vivo boolean;'), ancora, ramo || ancora);
  EXECUTE replace(prima.definizione, prima.prosrc, nuovo);
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = prima.oid AND p.prosrc = nuovo
      AND (to_jsonb(p) - 'prosrc') = (to_jsonb(prima) - ARRAY['prosrc', 'definizione'])) THEN
    RAISE EXCEPTION 'commercial_storage_path_sources: è cambiato altro oltre al corpo.';
  END IF;
END $moduli$;
