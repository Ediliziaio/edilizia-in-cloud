# Preventivi da WhatsApp: computo metrico o modulo attivo, con il PDF dell'azienda

07/12/2026 — richiesta di Florin: «i modelli veri sono o il computo oppure i vari modelli attivi.
Un'azienda magari ha tutto disattivato soltanto il computo e quindi usa soltanto quello. Se uno dice
"mi fai il computo di questo lavoro" fa il computo».

## Situazione di partenza

- Il bot crea preventivi **classici** (`quotes`, modello `quote_templates` «Offerta completa»): non è
  né il computo né un modulo. PDF con `generate-quote-pdf`, copertina generica.
- Il **computo** non ha interruttore (ce l'hanno tutte le aziende). Vive in
  `computo_preventivo_drafts` (payload `BozzaComputo`, `src/lib/computo/editorNativo.ts`), compare in
  Preventivi come tipo «Computo» da `elencaComputiCloud` (nessuna riga `quotes` finché non va in firma).
  Il PDF si fa solo nel browser (`esportaComputo.ts`, jsPDF) col modello `computo_modelli`.
- I **moduli** (`MODEL_ARCHIVES`, `_shared/whatsappQuoteModels.ts`) si accendono per azienda
  (`moduloAttivo`). Bagni ha il percorso automatico fino al PDF (`bgn-genera-pdf`); gli altri solo bozza.
- Il salvataggio del computo (`computo_preventivo_salva_progressivo`) pretende `auth.uid()`: dal bot
  (service role) non si può chiamare.

## Regola di scelta

1. «computo» detto dall'utente → computo.
2. Modello o modulo nominato («col modello Bagni rinnovo») → percorso dedicato esistente.
3. Altrimenti → computo (fase 3: modulo attivo che corrisponde al lavoro).
4. Il preventivo classico da WhatsApp non si crea più.

## Fase 1 — computo salvato in Preventivi, passaggio unico

1. Migrazione `whatsapp_salva_computo(p_utente, p_azienda, p_id, p_payload, p_totale)`: SECURITY
   DEFINER, solo service role, agisce a nome dell'utente (jwt claims), controlla accesso, permesso
   `can_edit_preventivi`, sola lettura; idempotente sull'id (il messaggio WhatsApp); inserisce la bozza.
2. `_shared/computoDaVoci.ts`: voci dell'anteprima → payload `BozzaComputo` minimo, col modello
   dell'azienda applicato (condizioni, formato, sezioni) e IVA confermata. Test: il payload passa
   `bozzaComputoSchema` dell'app e il controllo del database.
3. `salva_preventivo_bozza`: senza modulo richiesto salva il computo; risposta con titolo, voci, totale
   e link al computo nell'app.

## Fase 2 — PDF del computo in chat

Edge `computo-genera-pdf` col bundle del codice di stampa dell'app (come `scripts/bgn-render`):
estrarre da `ComputoNativoEditor` la costruzione dell'intestazione in una funzione pura condivisa;
shim per logo/copertina/font (storage da service role, niente canvas). Il bot manda il PDF dopo il
salvataggio.

## Fase 3 — moduli attivi scelti in automatico

Corrispondenza lavoro → modulo attivo con modello pubblicato; Bagni col percorso automatico, gli altri
con bozza del modulo + link.

## Verifica

Test locali (schema, vincoli, scelta del modello), prova in transazione annullata della funzione SQL,
poi prove da WhatsApp: «fammi il computo…», «preventivo bagno…», PDF in chat, comparsa in Preventivi.
