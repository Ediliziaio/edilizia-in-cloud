-- Difetto 82 — «Laura Conti» non trovava nessuno: la ricerca guardava nome e cognome uno per volta. Ora trova anche
-- «Nome Cognome» e «Cognome Nome», con spazi doppi o in più. Aggiunge solo due condizioni alla ricerca: azienda,
-- permesso e «solo gli assegnati» restano quelli di prima. Parte dalla definizione viva; rilanciata non fa niente.
SET LOCAL lock_timeout = '3s';
DO $do$
DECLARE
  -- Il nome finisce col numero interno della funzione pubblica, diverso in ogni database: si cerca per firma e contenuto.
  def text;
  n integer := 0;
  f oid;
  prima constant text := $t$p.first_name ILIKE '%' || p_search || '%' OR$t$;
  dopo constant text := $t$p.first_name ILIKE '%' || p_search || '%' OR
        regexp_replace(btrim(concat_ws(' ', p.first_name, p.last_name)), '\s+', ' ', 'g')
          ILIKE '%' || regexp_replace(btrim(p_search), '\s+', ' ', 'g') || '%' OR
        regexp_replace(btrim(concat_ws(' ', p.last_name, p.first_name)), '\s+', ' ', 'g')
          ILIKE '%' || regexp_replace(btrim(p_search), '\s+', ' ', 'g') || '%' OR$t$;
BEGIN
  FOR f IN
    SELECT raw.oid FROM pg_proc raw
      JOIN pg_proc pubblica ON pubblica.proname = 'get_customers_paginated'
       AND pubblica.pronamespace = 'public'::regnamespace AND pubblica.proargtypes = raw.proargtypes
     WHERE raw.pronamespace = 'private'::regnamespace AND raw.proname ~ '^commercial_raw_rpc_[0-9]+$'
       AND strpos(raw.prosrc, prima) > 0
  LOOP
    n := n + 1;
    def := pg_get_functiondef(f);
    CONTINUE WHEN strpos(def, 'concat_ws('' '', p.last_name, p.first_name)') > 0;
    IF (length(def) - length(replace(def, prima, ''))) <> length(prima) THEN
      RAISE EXCEPTION 'La ricerca dei clienti è cambiata: la condizione va riscritta a mano';
    END IF;
    EXECUTE replace(def, prima, dopo);
  END LOOP;
  IF n <> 1 THEN
    RAISE EXCEPTION 'Ricerca dei clienti: attesa una funzione, trovate %', n;
  END IF;
END $do$;
