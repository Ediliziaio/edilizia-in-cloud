-- L'ordine del menu scelto da ogni persona (29/12/2026), accanto ai suoi preferiti: stesse regole di accesso, stessa riga.
--
-- Un elenco solo di chiavi interne: indirizzo di una voce («/azienda/costi»), id di una sezione («area_finanza»),
-- «sezione|gruppo». Vuoto = ordine di partenza. L'app già aperta, che manda solo `voci`, non lo tocca.
SET LOCAL lock_timeout = '3s';

ALTER TABLE public.menu_preferiti ADD COLUMN IF NOT EXISTS ordine text[] NOT NULL DEFAULT '{}';

ALTER TABLE public.menu_preferiti DROP CONSTRAINT IF EXISTS menu_preferiti_ordine_misura;
ALTER TABLE public.menu_preferiti ADD CONSTRAINT menu_preferiti_ordine_misura
  CHECK (cardinality(ordine) <= 200 AND length(array_to_string(ordine, '')) <= 20000);
