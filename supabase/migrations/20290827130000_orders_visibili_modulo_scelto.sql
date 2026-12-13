-- Il modulo scelto sulla commessa: il GRANT non bastava, la colonna manca alla vista.
--
-- Il 08/12/2026 ho corretto con `20290827110000` il GRANT su `orders(modulo_rapportino_id,
-- modulo_verbale_id)`, che il lotto 1 non aveva dato. Era necessario e non sufficiente: il
-- browser **non legge mai `orders`**. `protectedOrderRequests.protectedOrderUrl` riscrive OGNI
-- GET su `orders` verso `orders_visibili`, e quella vista elenca le colonne una per una — 96, e
-- queste due non ci sono. Quindi
--   GET /rest/v1/orders_visibili?select=modulo_rapportino_id&id=eq.<ordine>
-- risponde 400 (42703) a ogni apertura della scheda Rapportini, e `useModuloScelto` intercetta
-- proprio il `42703` e degrada in silenzio a «Quello che decide l'azienda». Risultato visto dal
-- vivo su localhost: il titolare sceglie il modulo sulla commessa, salva (la UPDATE resta sulla
-- tabella e funziona), ricarica, e la tendina è tornata indietro. Nessun errore a schermo.
--
-- È lo stesso difetto della sigla del protocollo (`20290615100000`), e la regola di CLAUDE.md lo
-- dice già per le fasi e le voci: **una colonna nuova che il browser deve leggere va aggiunta
-- alla vista, non basta metterla sulla tabella.**
--
-- DUE DIFFERENZE DALLA MIGRAZIONE DELLA SIGLA, che vanno sapute prima di copiarla:
--
-- 1. L'ALIAS. Allora la definizione viva era `FROM orders`, e quella migrazione scrive
--    `orders.protocollo_sigla`. Oggi è `FROM (orders o LEFT JOIN LATERAL (…) p ON (true))`:
--    con l'alias in mezzo, `orders.<colonna>` NON compila. Qui si usa `o.`, e si pretende di
--    riconoscere l'alias prima di toccare niente.
-- 2. I PERMESSI. Su `orders_visibili` i GRANT sono PER COLONNA (96 colonne a testa per
--    `authenticated` e `service_role`; `postgres` è il proprietario). Una colonna aggiunta a una
--    vista nasce **senza** SELECT: senza il GRANT esplicito qui sotto il 42703 diventerebbe un
--    42501, e la tendina resterebbe muta uguale.
--
-- Si aggiunge in coda alla select list della definizione viva, senza riscrivere la vista a mano:
-- le colonne protette (importi, pagamenti, che passano dal LATERAL su
-- `private.ordine_valori_protetti`) restano esattamente come sono. Il modulo scelto non è un
-- importo: lo vede chi vede la commessa.

DO $vista$
DECLARE d text; cambiata text; quanti int;
BEGIN
  d := pg_get_viewdef('public.orders_visibili'::regclass, true);
  IF position('modulo_rapportino_id' IN d) > 0 THEN RETURN; END IF;

  -- L'alias deve esserci e chiamarsi `o`: se un domani la vista venisse riscritta senza alias,
  -- o con un altro, meglio fermarsi che produrre una vista che non compila o che legge altro.
  IF d !~* '\mFROM\M\s*\(?\s*(public\.)?orders\s+o\M' THEN
    RAISE EXCEPTION 'Vista delle commesse non riconosciuta: non trovo «FROM orders o». Non la tocco.';
  END IF;

  -- Il punto dove finisce la select list: il FROM di primo livello, rientrato di tre spazi.
  -- I FROM dentro il LATERAL sono rientrati molto di più. Se un giorno non fosse più uno solo,
  -- questa migrazione taglierebbe nel posto sbagliato: meglio fallire.
  SELECT count(*) INTO quanti FROM regexp_matches(d, E'\n   FROM\\M', 'g');
  IF quanti <> 1 THEN
    RAISE EXCEPTION 'Nella vista delle commesse trovo % punti dove finirebbe l''elenco delle colonne, non uno: non la tocco.', quanti;
  END IF;

  cambiata := regexp_replace(d, E'\n   FROM\\M',
                             E',\n    o.modulo_rapportino_id,\n    o.modulo_verbale_id\n   FROM');
  EXECUTE 'CREATE OR REPLACE VIEW public.orders_visibili WITH(security_barrier=true) AS ' || cambiata;
END $vista$;

-- I GRANT per colonna: `postgres` è il proprietario e non ne ha bisogno.
GRANT SELECT (modulo_rapportino_id, modulo_verbale_id) ON public.orders_visibili TO authenticated, service_role;

-- Meglio fallire qui che lasciare la tendina muta un'altra volta.
DO $controllo$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'orders_visibili'
       AND column_name IN ('modulo_rapportino_id', 'modulo_verbale_id')
     HAVING count(*) = 2
  ) THEN
    RAISE EXCEPTION 'orders_visibili non espone le due colonne del modulo scelto: la scelta sulla commessa resterebbe non rileggibile.';
  END IF;
  IF NOT has_column_privilege('authenticated', 'public.orders_visibili', 'modulo_rapportino_id', 'SELECT')
     OR NOT has_column_privilege('authenticated', 'public.orders_visibili', 'modulo_verbale_id', 'SELECT') THEN
    RAISE EXCEPTION 'Le due colonne ci sono ma «authenticated» non le può leggere: il 42703 diventerebbe un 42501.';
  END IF;
END $controllo$;
