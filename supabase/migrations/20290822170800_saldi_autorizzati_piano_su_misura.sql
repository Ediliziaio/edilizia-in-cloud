-- Saldi delle scadenze: niente piano generico dalla sesta chiamata (08/12/2026).
--
-- La vista `scadenze_saldi_operativi` chiama `private.scadenze_saldi_autorizzati` una volta ogni
-- 200 scadenze. È plpgsql: dopo cinque esecuzioni nella stessa connessione Postgres può passare al
-- piano generico, e qui il piano generico è dieci volte più lento. Misurato su un blocco da 200:
-- 172 ms per le prime cinque chiamate, 1.718 ms dalla sesta. Un'azienda con 2.300 scadenze
-- (12 blocchi) ne pagava sette così. Con il piano su misura: 174 ms a ogni chiamata.
--
-- Cambia solo l'impostazione del piano: corpo, proprietario, permessi, SECURITY DEFINER e
-- search_path restano quelli di prima.
SET LOCAL lock_timeout = '3s';

ALTER FUNCTION private.scadenze_saldi_autorizzati(uuid, uuid[]) SET plan_cache_mode = force_custom_plan;
