-- Cinque viste rese `security_invoker` erano diventate illeggibili a chiunque.
--
-- Censimento del 02/12/2026: provando a leggere OGNI vista del progetto come un utente
-- vero (`select 1 from … limit 0`, transazione annullata) ne risultavano sette rifiutate
-- con 42501 — non «zero righe», proprio «permission denied».
--
-- La causa è sempre la stessa: `security_invoker=true` messo su una vista NATA per girare
-- coi permessi del proprietario. Quelle viste filtrano le righe da sé, nella loro WHERE, e
-- leggono tabelle su cui chi chiama non ha nessun GRANT. Con `security_invoker` il GRANT
-- torna a essere richiesto a chi chiama, e la vista smette di funzionare per tutti.
--
-- È lo specchio dell'incidente del 10/11/2026, quando `v_cg_costi_classificati` PERSE
-- `security_invoker` e mostrò i costi di dieci aziende: da lì è nata la guardia
-- `vistePermessiDiChiLegge`, che però controlla un verso solo. Il verso opposto —
-- `security_invoker` messo su una vista da proprietario — non fa trapelare niente, rompe
-- e basta, e nessun controllo lo vedeva.
--
-- Cosa era rotto in produzione:
--   · `campo_rapportini_visibili`: su `campo_rapportini` il ruolo `authenticated` ha il
--     GRANT per colonna (42 colonne su 46: fuori `costo_manodopera` e
--     `presenze_registrate`). La vista legge proprio quelle due per mascherarle secondo i
--     diritti, quindi da invoker fallisce SEMPRE — anche un `select id`. Dalle 12:31 del
--     02/12 i rapportini erano illeggibili dal browser per tutte le aziende: 160 rifiuti
--     in due ore, in crescita (9 → 32 → 119 all'ora).
--   · `public_appointment_slots`, `public_booking_calendars`, `public_calendar_busy_slots`,
--     `public_calendar_owner_prefs`: sono le quattro viste della pagina pubblica di
--     prenotazione, lette da `anon`, che non ha SELECT né su `marketing_calendars`, né su
--     `user_calendar_preferences`, né su `outlook_calendar_busy_slots`. Da invoker nessun
--     visitatore poteva vedere un orario libero.
--
-- Queste cinque tornano a girare da proprietario, che è come sono state scritte. Non si
-- allarga niente: la WHERE di ognuna resta quella, e le viste pubbliche proiettano già
-- solo i calendari con `booking_slug`, attivi e pubblicati, e il solo booleano delle
-- preferenze dei loro proprietari.
--
-- Resta fuori di proposito `v_cg_costi_classificati`: quella DEVE restare invoker (10/11).
-- Oggi è illeggibile perché legge una colonna di `bank_transactions` che `authenticated`
-- non ha (35 su 47); non la usa nessuna pagina, solo i test, quindi è un guasto latente e
-- va chiusa scegliendo da dove il Controllo di Gestione prende quel dato, non togliendole
-- l'invoker.
--
-- Provato in transazione annullata, prima e dopo, rifacendo il censimento: da sette viste
-- rifiutate a due (`v_cg_costi_classificati` e `impegni_interni_persona`, che è una vista
-- di appoggio senza GRANT di proposito).

SET LOCAL lock_timeout = '5s';

ALTER VIEW public.campo_rapportini_visibili   RESET (security_invoker);
ALTER VIEW public.public_appointment_slots    RESET (security_invoker);
ALTER VIEW public.public_booking_calendars    RESET (security_invoker);
ALTER VIEW public.public_calendar_busy_slots  RESET (security_invoker);
ALTER VIEW public.public_calendar_owner_prefs RESET (security_invoker);
