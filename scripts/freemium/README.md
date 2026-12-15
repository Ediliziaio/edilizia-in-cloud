# Freemium · rapporto di sviluppo del 15 dicembre 2026

**Stato del rilascio** — Ramo di sviluppo isolato. Le migrazioni sono state provate soltanto su PostgreSQL temporaneo con schema ridotto. Nessuna modifica applicata ai tenant reali. Il checkout Free accetta solo chiavi Stripe di test.

## 1. Architettura precedente

L’anagrafica companies collega il piano ai moduli. La matrice plan_feature_defaults e gli override aziendali regolano le singole funzioni. Esistono controlli distinti per metodo di pagamento, ruolo e abbonamento. Il portafoglio comune alimenta più servizi. Il credito AI incluso è gestito separatamente e ricalcolato ogni mese.

## 2. Problemi riscontrati

Il campione di produzione letto in aggregato comprende 62 aziende, 17 in prova e 5 con stato free. Lo stato da solo non identifica l’offerta commerciale. Esistono 180 override aziendali. Il bonus comune da 10 € rischiava di sommarsi a quello AI. Un rinnovo con quota mensile zero avrebbe cancellato il residuo Free. Il checkout ordinario consente all’amministratore di acquistare il piano assegnato. Il registro abbonamenti esaminato non ha un indice univoco su company_id, quindi l’upgrade dedicato evita un upsert su quella chiave.

## 3. Nuovo percorso

Registrazione dietro VITE_FREE_SIGNUP. Conferma tramite Supabase Auth, dati dell’azienda, funzione transazionale con email verificata, profilo, amministratore e titolare. Il percorso blocca gli account già associati e restituisce lo stesso tenant in caso di ripetizione. Gli imprenditori già attivi devono ancora usare il percorso multi-azienda esistente. Nessuna carta o sessione Stripe per la creazione.

## 4. Oggetti interessati

subscription_plans, plan_feature_defaults, companies, profiles, user_roles, ai_credits, ai_credit_transactions, company_subscriptions. Nuovo registro free_signup_audit protetto da RLS. Funzioni start_free_workspace, free_initial_grant, ensure_monthly_free_ai_credits, apply_free_upgrade e free_metrics. Il vecchio trigger omaggio resta sui contratti precedenti. Il rinnovo viene adattato solo se riconosce la guardia di accesso attesa. Prima dello staging confrontare la definizione completa e le autorizzazioni con quelle realmente installate.

## 5. Migrazioni

20291215090000_native_free.sql crea il piano inattivo e le regole del bonus. 20291215090100_free_upgrade.sql registra la prima conversione. Applicare in quest’ordine soltanto in ambiente isolato. Il test esegue entrambe due volte. Per prove attive servono il piano abilitato nel database di staging, il redirect Auth /registrati autorizzato e le due variabili VITE_FREE_SIGNUP e VITE_FREE_SANDBOX impostate a true. Mantenere disattivata la registrazione pubblica fino ai controlli antiabuso.

## 6. Correzioni

Esenzione dalla carta per il piano identificato da UUID e stato free. Messaggio contestuale nelle schede banca e SdI. Controlli server aggiuntivi su Salt Edge, Distyra, attivazione, invio, sincronizzazione e recupero OpenAPI. Gli import manuali mantengono i percorsi esistenti. Verificare a parte le sincronizzazioni indirette e i provider utilizzati anche per import storici.

## 7. Aggiunte

Selezione iniziale Free per il SuperAdmin quando il piano è attivo. Credito di benvenuto distinto nel portafoglio. Metriche di registrazioni, prime conversioni e valore assegnato. Il pagamento simulato verifica cliente, prezzo, importo positivo, stato e abbonamento, applicando la variazione su un’unica azienda. Il ritorno del browser non è prova di pagamento.

## 8. Matrice implementata, ancora da validare

| Funzione | Free nativo | Altri contratti |
|---|---|---|
| Accesso | Senza scadenza né carta | Regole esistenti |
| Moduli | Base Business per moduli e spazio iniziale, utenti e ordini senza tetto | Invariati |
| Import documenti e movimenti | Percorsi manuali disponibili secondo i permessi individuali | Invariati |
| Sincronizzazione PSD2 e canale live SdI | Blocco specifico nei percorsi coperti | Restano i controlli previsti dal contratto |
| Credito AI | 10 € all’ingresso, nessun rinnovo | Quote e portafogli esistenti |
| Servizi con costi extra | Nessuna esenzione generalizzata | Invariati |

La matrice usa i flag già presenti. I due blocchi live sono vincoli aggiuntivi del piano. Mancano ancora la gestione dinamica di tali blocchi e la verifica completa degli override. Il catalogo sandbox mostra solo le offerte globali ammesse con prezzo mensile Stripe configurato.

## 9. Crediti AI

L’accredito è transazionale e registrato una volta per azienda, senza doppio bonus sul portafoglio condiviso. Nessun nuovo motore di addebito. Silvio e dettatura possono passare il controllo carta con credito disponibile e mantengono le proprie verifiche di costo. Il test simula il saldo, non una chiamata AI fatturata. Restano da provare tutte le altre funzioni, gli addebiti concorrenti, gli storni, la ricarica e i costi reali.

## 10–11. Collaudi e risultati

Eseguire bash scripts/freemium/test.sh con PostgreSQL 17 nel PATH. Il test crea un cluster temporaneo senza TCP e lo arresta al termine. Non eseguire smoke.sql su database esistenti.

| Scenario | Evidenza locale | Da completare |
|---|---|---|
| A · Iscrizione | RPC, replay, email non confermata, profilo e ruolo | Link Auth, browser, sessione e SuperAdmin |
| B · Banca | Test esistenti sui movimenti e sulla deduplicazione, controllo piano simulato | Import dalla UI e provider in sandbox |
| C · Fatture | Test logica import e incassi, blocco simulato | ZIP, XML e PDF reali in staging, ricezione e webhook |
| D · Crediti | Bonus unico, saldo residuo al cambio mese, credito zero | Consumi e concorrenza reali |
| E · Upgrade | Prezzo errato, replay, stessa azienda e un solo abbonamento | Stripe test, eventi ritardati e concorrenti |
| F · Downgrade | Non collaudato | Cancellazione, insoluti, disattivazione servizi, accesso storico |
| G · Sicurezza | Verifiche di ruolo su fixture, mancato accesso anonimo, isolamento simulato | RLS effettive, CAPTCHA, rate limiting, inviti, API indirette |
| H · Clienti attuali | Contratti precedenti simulati e inventario aggregato | Regressione su copia anonimizzata e confronto permessi |

96 test superati in 9 suite Vitest, inclusi 4 test UI con servizi simulati. Verificato lo stop alle nuove iscrizioni nel cluster temporaneo. I test su schema ridotto e client simulati non sostituiscono le prove end-to-end con i servizi esterni.

## 12. Aziende esistenti

Nessuna conversione automatica. Prima della distribuzione confrontare piano, stato, moduli, override, saldi, abbonamenti e integrazioni per ogni azienda. Interrompere il rilascio se cambia un accesso non previsto.

## 13. Impatto economico

100 nuove aziende idonee ricevono complessivamente 1.000 € nominali. Il costo effettivo dipende da utilizzo, listino e margine. Il valore assegnato non è il costo dei provider. Prezzi attuali invariati.

## 14. Supabase

Una riga di audit per azienda, una transazione AI iniziale, letture aggiuntive per i controlli. Misurare latenza p95, numero di richieste per sincronizzazione, scansioni e costi storage prima della pubblicazione. Il ciclo OpenAPI richiede una verifica per azienda e va provato sotto carico.

## 15. Rischi e blocchi

Nessuna certificazione di compatibilità con tutti i provider. Riesaminare i permessi diretti su companies, tutti i percorsi API, caricamenti automatici, webhook, cron, revoche e sospensioni. Servono test antiabuso su registrazioni ripetute con identità diverse, permessi SuperAdmin delegati, riconciliazione post pagamento e recupero in caso di eventi Stripe fuori ordine. Il catalogo test non va collegato a chiavi reali.

## 16. Decisioni commerciali

Confermare spazio ereditato da Business, catalogo effettivamente acquistabile, configurazione dei prezzi Stripe Business, trattamento del residuo all’upgrade e del credito nei successivi downgrade, gestione multi-azienda e soglie di allerta costi.

## 17. Rollback

Spegnere le due variabili frontend e ridistribuire la versione precedente dell’interfaccia. In staging eseguire stop-signups.sql per revocare la creazione e disattivare il piano. Conservare backend, permessi e protezioni dei tenant già creati, riconciliare gli eventi in volo. Non cancellare fatture, anagrafiche, saldi o registro. Prima di ogni rilascio acquisire snapshot e definizioni di funzioni, trigger e grant. Ripristinare gli oggetti precedenti solo su ambiente isolato senza tenant Free, dopo controllo di integrità. Su ambienti con tenant Free applicare una correzione in avanti. Il rollback completo da snapshot resta da collaudare.

## Verifica finale locale

Build del bundle con entrambe le opzioni attive riuscita al secondo tentativo dopo un timeout di Tailwind. Lint mirato e controllo TypeScript dei file applicativi modificati, controllo Deno sui percorsi Edge. La build completa di pubblicazione con prerender e la suite globale non sono state eseguite. Playwright ha superato due prove Chromium sulla registrazione a 390 e 1440 pixel con email intercettata, senza contattare Auth. Per ripetere sul bundle di prova usare node_modules/.bin/playwright test --config=scripts/freemium/playwright.config.ts --workers=1. Nell’inventario Supabase accessibile compare un solo progetto Edilizia In Cloud. Non usare il database reale per le prove mancanti.
