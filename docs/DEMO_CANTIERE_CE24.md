# Vista commessa ufficiale in locale

La vista di Economia mantiene controllo, indicatori, cassa e anello originali. Due sezioni richiudibili contengono il confronto dei contratti e la simulazione. La tabella viene caricata soltanto alla richiesta.

Laboratorio CE22, rete Docker disabilitata. La build locale deve usare VITE_SUPABASE_URL=http://127.0.0.1:49198 e VITE_SUPABASE_PUBLISHABLE_KEY=test. Il servizio espone solo il loopback, con accesso automatico di un amministratore sintetico. Chi ha accesso al computer può interagire con questo laboratorio. Non utilizzare dati o credenziali reali. Con il contenitore di replay già pronto e le porte interne disponibili, per una nuova esecuzione usare

```sh
NODE_ENV=production EIC_BUILD_GC=0 VITE_SUPABASE_URL=http://127.0.0.1:49198 VITE_SUPABASE_PUBLISHABLE_KEY=test node --max-old-space-size=5000 tools/local-build/build.mjs --outDir work/ce23-build
node scripts/ce-subappalti/api.mjs eic-history-d6080f21c5 --demo-locale
```

Aprire http://127.0.0.1:49198/ per la nuova commessa, il cui identificativo cambia a ogni avvio. In un secondo terminale eseguire node scripts/ce-subappalti/verifica-locale.mjs. Arrestare con SIGINT o SIGTERM per chiudere GoTrue e PostgREST e rimuovere il clone casuale. Storage, servizi esterni e funzioni Edge non sono collegati. Le chiamate di tracciamento sessione e gestione TOTP restituiscono 404.

La variante CE24 aggiunge a CE22 un budget per le sei squadre pari a 47.800 €, la rata finale e il SAL attivo simulato di 85.000 €. Incassi nulli. Il consuntivo di 50.000 € deriva interamente dalle fatture. Le assegnazioni di squadra hanno il solo budget e il gestionale segnala sei costi mancanti. La prova transazionale di imputazione anche alle squadre ha portato il consuntivo a 100.000 € nel clone. Il controllo ha annullato la prova e la rilettura ha confermato 50.000 € e margine 35.000 €. Non ricopiare i costi finché non è stata riconciliata l'origine fra squadre e fatture. Restano da approfondire la deduplicazione e il calcolo della struttura senza storico.

Build locale, lint, TypeScript mirato su tre componenti e 42 test in cinque file superati. Non è stato eseguito alcun rilascio.
