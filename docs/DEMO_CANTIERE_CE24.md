# Vista commessa ufficiale in locale

Nella tabella “Previsione a fine lavori” aprire “Subappalti e ditte”. Le sei lavorazioni appaiono nelle stesse colonne. Ogni nome apre il dettaglio del contratto. “Offerte e pagamenti” apre il confronto completo in finestra. Le sottovoci mostrano SAL approvati e residuo contrattuale. Sono informative e non si sommano ai costi della riga principale. Incassi, composizione dei costi e riparto sono consultabili aprendo le rispettive righe.

Laboratorio CE22, rete Docker disabilitata. La build locale deve usare VITE_SUPABASE_URL=http://127.0.0.1:49198 e VITE_SUPABASE_PUBLISHABLE_KEY=test. Il servizio espone solo il loopback, con accesso automatico di un amministratore sintetico. Chi ha accesso al computer può interagire con questo laboratorio. Non utilizzare dati o credenziali reali. Con il contenitore di replay già pronto e le porte interne disponibili, per una nuova esecuzione usare

```sh
NODE_ENV=production EIC_BUILD_GC=0 VITE_SUPABASE_URL=http://127.0.0.1:49198 VITE_SUPABASE_PUBLISHABLE_KEY=test node --max-old-space-size=5000 tools/local-build/build.mjs --outDir work/ce23-build
node scripts/ce-subappalti/api.mjs eic-history-d6080f21c5 --demo-locale
```

Aprire http://127.0.0.1:49198/ per la nuova commessa, il cui identificativo cambia a ogni avvio. In un secondo terminale eseguire node scripts/ce-subappalti/verifica-locale.mjs. Arrestare con SIGINT o SIGTERM per chiudere GoTrue e PostgREST e rimuovere il clone casuale. Storage, servizi esterni e funzioni Edge non sono collegati. Le chiamate di tracciamento sessione e gestione TOTP restituiscono 404.

## Quadratura CE25 e CE26

La ristrutturazione ha sei incarichi completati, con budget di 47.800 €, contratti e SAL passivi di 50.000 €, 12 fatture collegate e 24 pagamenti riconciliati. Il SAL attivo di 85.000 € lascia 35.000 € di margine diretto (41,18%). Nessun incasso, quindi saldo di cassa di −50.000 €. Mancano i dati per stimare il risultato dopo la struttura.

Il primo difetto portava il costo a 100.000 € quando più SAL si riferivano allo stesso incarico. Il calcolo ora distribuisce la copertura fra le destinazioni documentate entro il costo netto della squadra. I documenti restano consultabili. La loro somma può differire dal consuntivo quando le coperture sono parziali. Le associazioni per nome esistono solo nei dati di prova.

Il secondo difetto lasciava 150 € di costo annullato nella vista e nella lettura per commessa. Le due letture e il controllo del margine ora escludono gli annullamenti. Per il riparto si usano gli importi espliciti in centesimi o, sullo storico, le percentuali con distribuzione dei resti. La quota di SAL ancora scoperta viene attribuita ai subappalti solo quando il dato autorizzato coincide con la differenza da spiegare.

Il ciclo SQL controlla il consuntivo prima e dopo ciascuna fattura e dopo ogni pagamento, oltre al residuo di scadenziario. Il file `allineamento.sql` esegue ulteriori prove sotto savepoint e le annulla prima del commit del clone. Sono inclusi copertura parziale per ciascuna squadra, costi indipendenti, annullamenti, riparti, storni e lettura da altra azienda. Per ripristinare il laboratorio eliminare la sessione sintetica con la normale chiusura del processo e rigenerare il clone dalla base isolata. Nessuna applicazione a database remoti.
