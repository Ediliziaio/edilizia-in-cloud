-- Tolta la funzione aggiunta poche ore fa (20290830140000): era un doppione.
--
-- `src/lib/distinta/consumiMateriali.ts` somma già quanto si è posato di ogni articolo dai
-- rapportini approvati, e lo fa meglio di quanto facesse questa: riconosce le unità al plurale
-- («sacchi» è «sacco»), sa che «a corpo» non si misura, separa i prodotti di magazzino diversi
-- raccolti sotto un articolo composito, e divide il posato per fase — da lì passa anche il costo
-- per fase. L'ufficio lo mostra già come «Posati 120 di 300 · Da 4 rapportini approvati».
--
-- Due definizioni dello stesso numero sono la malattia che stiamo curando, non la cura: il conto
-- resta uno solo, e adesso lo usa anche il cantiere.
set local lock_timeout = '3s';
drop function if exists public.materiali_usato_in_cantiere(uuid);
