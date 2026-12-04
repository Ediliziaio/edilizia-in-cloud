-- I commenti degli oggetti rimandano alla migrazione giusta anche ricostruendo
-- il database dai soli file.
--
-- `20290801170000` è stata applicata quando il file si chiamava ancora
-- 20290801150000: quella versione era già presa nel registro da un'altra
-- sessione (`commercial_source_riga_appena_creata`), quindi ho rinumerato il
-- file a 170000. I `comment on` dentro la migrazione, però, citavano 150000, e
-- il numero finisce nel commento dell'oggetto: chi domani cerca da dove viene
-- `private.ordine_riga_reale` arriverebbe alla migrazione di un'altra sessione.
--
-- Nel database vivo li ho già corretti a mano il 02/12/2026, ma a mano non è
-- una correzione: un database ricostruito dai file tornerebbe a dire 150000.
-- Qui la correzione diventa parte delle migrazioni, così file e database
-- dicono la stessa cosa per costruzione. È idempotente e non cambia nulla di
-- funzionale: solo testo di `comment on`.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

comment on view private.ordine_valori_protetti is
  'Valori delle colonne protette di orders, già mascherati dai diritti di chi legge. Vista NON security_invoker di proposito: deve leggere le colonne revocate. Non decide le righe (non ha RLS): le righe le decide orders_visibili leggendo public.orders da chi chiama. Non esposta da PostgREST (schema private). Generata da private.office_projection_fields: migrazione 20290801170100.';

comment on function private.ordine_riga_reale(uuid) is
  'La riga di orders coi valori VERI, per il codice server che ne ha bisogno dopo la revoca per colonna. A un utente collegato (authenticated) la da'' solo se la riga gli e'' visibile; agli altri ruoli (service_role, proprietario, pg_cron) sempre, come quando il codice leggeva la tabella. Non esposta da PostgREST (schema private): non va mai restituita a chi non ha «Venduto e importi». Migrazioni 20290801170000 e 20290801170300.';

comment on view public.orders_visibili is
  'Lettura del browser: stesse righe della tabella, importi e stato dei pagamenti solo a chi ha il permesso (private.ordine_valori_protetti). Le colonne aggiunte dopo stanno in coda, non nell''ordine della tabella. Migrazioni 20290801170000 e 20290801170100.';

comment on view private.commessa_importi_lettori_scoperti is
  'Funzioni non definer, eseguibili da authenticated, che leggono ancora le colonne protette di orders dalla tabella grezza. Restano i 35 cloni private.commercial_rls_rpc_* di 20290801124900, che girano col ruolo di chi chiama: il ramo e'' irraggiungibile finche'' nessuna azienda configura l''accesso commerciale, e un trigger su commercial_resource_policies e marketing_calendars rifiuta di configurarlo. Le esclusioni controllate stanno in private.commessa_importi_lettori_verificati. Migrazione 20290801170200.';

comment on function private.commessa_importi_guardia() is
  'Rifiuta di configurare l''accesso commerciale (commercial_resource_policies, marketing_calendars.booking_settings) finche'' private.commessa_importi_lettori_scoperti non e'' vuota: quei cloni leggono gli importi di orders dalla tabella grezza e dopo la revoca per colonna non funzionano. Migrazione 20290801170000.';
