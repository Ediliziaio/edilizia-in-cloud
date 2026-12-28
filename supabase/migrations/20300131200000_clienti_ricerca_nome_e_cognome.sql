-- Difetto 82 — «Laura Conti» non trovava nessuno: la ricerca guardava nome e cognome uno per volta. Ora trova anche
-- «Nome Cognome» e «Cognome Nome», con spazi doppi o in più. Aggiunge solo due condizioni alla ricerca: azienda,
-- permesso e «solo gli assegnati» restano quelli di prima. Parte dalla definizione viva; rilanciata non fa niente.
-- Applicata il 28/12/2026.
SET LOCAL lock_timeout = '3s';
DO $do$
DECLARE
  def text := pg_get_functiondef('private.commercial_raw_rpc_1027222(uuid,text,uuid,boolean,text,text,text,integer,integer,timestamptz,timestamptz,text,text,text,text,text)'::regprocedure);
  prima constant text := $t$p.first_name ILIKE '%' || p_search || '%' OR$t$;
  dopo constant text := $t$p.first_name ILIKE '%' || p_search || '%' OR
        regexp_replace(btrim(concat_ws(' ', p.first_name, p.last_name)), '\s+', ' ', 'g')
          ILIKE '%' || regexp_replace(btrim(p_search), '\s+', ' ', 'g') || '%' OR
        regexp_replace(btrim(concat_ws(' ', p.last_name, p.first_name)), '\s+', ' ', 'g')
          ILIKE '%' || regexp_replace(btrim(p_search), '\s+', ' ', 'g') || '%' OR$t$;
BEGIN
  IF position('concat_ws('' '', p.last_name, p.first_name)' IN def) > 0 THEN RETURN; END IF;
  IF (length(def) - length(replace(def, prima, ''))) <> length(prima) THEN
    RAISE EXCEPTION 'La ricerca dei clienti è cambiata: la condizione va riscritta a mano';
  END IF;
  EXECUTE replace(def, prima, dopo);
END $do$;
