# Verifica locale: fatture su più commesse

Stato: **incompleto; non distribuire**. Le modifiche sono nella cartella di lavoro e le migrazioni applicative non sono state eseguite in produzione.

## Verifiche svolte

- Nella demo con database locale isolato, salvataggio e ricarica delle quote di una fattura da 122 € su due commesse; eliminazione consapevole delle quote; doppia selezione e importo eccessivo rifiutati.
- Due modifiche simultanee: un salvataggio riuscito e un conflitto 409; nessuna sovrascrittura silenziosa.
- Suite mirata delle quote: 102 test superati al momento dell'esecuzione; controllo TypeScript CI senza errori.
- Note di credito: nella simulazione di una fattura da 100 € divisa 50/50, uno storno da 50 € attribuito alla prima commessa lascia crediti 0/50. Le attribuzioni ambigue e quelle che superano la quota sono rifiutate.
- Confronto indipendente dei saldi prima e dopo: `/private/tmp/eic-browser-sicuro-20261201/confronto-storico-quote.mjs` e relativo JSON. Alcune differenze richiedono riconciliazione storica, non backfill automatico.

## Da completare prima della pubblicazione

1. Collegare un registro immutabile ai movimenti reali, con storni inversi, quote, note, ritenute, rate e importi storici verificabili. I prototipi in `/private/tmp/eic-browser-sicuro-20261201/` non sono collegati all'app e non sono migrazioni pronte.
2. Garantire idempotenza end-to-end con una chiave persistente per intenzione in tutti i client e percorsi server, compresi banca, rate, prima nota, effetti e inserimenti diretti. La RPC esistente non distingue un retry da due incassi legittimi uguali.
3. Verificare che le rate e i riepiloghi leggano gli stessi movimenti e segnalino esplicitamente le situazioni storiche non ricostruibili. Riconciliare i dati antecedenti senza inventare attribuzioni.
4. Ripetere i test su schema completo, permessi reali, concorrenza e UI per tutti i percorsi; riesaminare il diff e le migrazioni finali, riallineare a main e verificare CI e distribuzione.

Non è stata fatta una verifica completa dell'app per tutti i flussi finanziari e non si deve considerare la soluzione pronta alla produzione.

L'inventario sul catalogo dello schema locale mostra che `rate_da_incassare` alimenta anche cruscotto, scadenzario, scheda cliente e strumenti Silvio, oltre ai riepiloghi di commessa. L'avviso su una singola schermata non è sufficiente a rendere affidabili tutte queste viste. È necessaria una gestione coerente dell'incertezza in ciascun consumatore.

La demo UI iniziale ha uno schema ridotto: manca `public.rate_da_incassare(uuid)`. Un aggiornamento transazionale alle migrazioni sulle rate è quindi fallito ed è stato annullato; le schermate aggiornate delle rate non sono ancora state provate end-to-end con tale demo. Lo schema completo vuoto ha invece compilato le migrazioni in una transazione con rollback. Occorre una demo con schema completo e dati sintetici coerenti, non una funzione fittizia.

Una suite integrata successiva ha superato 163 test in 17 file. Il risultato riguarda i file al momento dell'esecuzione; dopo ulteriori modifiche ai permessi delle RPC va rieseguita. Il lint CI ha rilevato zero regressioni rispetto alla baseline, che contiene errori e avvisi preesistenti.

Il prototipo separato per l'idempotenza dell'incasso ha superato test su PostgreSQL sintetico e prove Web Locks in due schede Chrome locali, inclusi ricarica e riavvio del browser. Non è integrato con i client o i percorsi server, e non copre ancora l'intero ciclo degli storni e delle note: queste prove non dimostrano l'assenza di duplicati nell'app completa.

In una successiva demo locale con schema completo e sessione sintetica sono state provate le schermate del piano rate: piano sano visibile e azione di creazione disponibile, piano incerto con avviso e azione disabilitata. È stato inoltre simulato un errore 503 della RPC per verificare che l'azione resti disabilitata. Non sono stati creati documenti durante questa prova; le altre superfici globali restano da verificare. Evidenze: `/private/tmp/eic-browser-sicuro-20261201/rate-ui-scenari.log`.

Nella demo con schema completo è stata successivamente creata una bozza sintetica da 100 € con ruolo aziendale di prova: i log mostrano un solo collegamento alla commessa e nessun movimento. La bozza non è stata emessa. I grant del clone sono ampliati e alcuni dati iniziali sono stati inseriti con trigger disattivati: non è una prova della parità dei permessi di produzione né del flusso contabile completo.

L'ultima suite integrata eseguita dopo l'allineamento dei permessi ha superato 164 test in 17 file. Rimangono le limitazioni di integrazione e collaudo descritte sopra.

Il controllo `typecheck:ci` è stato rieseguito dopo gli aggiornamenti di interfaccia: 0 errori. Le simulazioni successive di chiavi di incasso, note/ritenute e rimborsi sono prototipi isolati, non una verifica delle RPC applicative né del trattamento fiscale completo.

La segnalazione delle rate incerte è stata estesa al portale cliente. Sul clone sintetico con schema completo sono stati verificati i payload della lista e del dettaglio e la separazione fra due identità cliente; il clone conserva grant di test e non dimostra i permessi di produzione. La suite rate/cliente più recente ha superato 42 test in 6 file. La stessa segnalazione resta da integrare nei riepiloghi globali aziendali.

La correzione locale per un identificativo SDI tardivo riguarda solo i documenti ancora controllati dal tick; stati definitivi e documenti fuori finestra non sono coperti. La garanzia globale di unicità SDI/XML, il recupero degli esiti concorrenti e il ciclo completo provider restano da verificare.

Un'esecuzione consolidata successiva, dopo nuove modifiche alle RPC, non è passata: 208 test superati e 7 falliti perché la fixture aziendale non definiva una funzione ora necessaria. Il setup e la suite devono essere corretti e rieseguiti prima di qualsiasi rilascio. Il controllo dei tipi successivo alla correzione delle annotazioni è passato con zero errori.

La suite consolidata successiva ha superato 216 test in 23 file dopo l'aggiornamento della fixture aziendale. Rimane riproducibile, su schema completo, il blocco del calcolo aziendale per una fattura ambigua di un'altra commessa. Le simulazioni di storno hanno inoltre trovato un caso esistente con due incassi e due scadenze in cui la transazione fallisce per un vincolo sulla prima nota; nessuna correzione integrata è stata ancora verificata per quel caso.

La prova indipendente con barriera PostgreSQL ha riprodotto un deadlock tra il prototipo di storno e la riconciliazione bancaria a causa dell'ordine dei lock; il rollback del perdente ha lasciato coerenti i dati verificati. Il problema di disponibilità resta aperto. I prototipi isolati di storico, scadenze e aggregati non sono codice integrato nell'app e non garantiscono ancora l'assenza di doppie contabilizzazioni.

Ulteriori rilievi della revisione: la vista dei ricavi può escludere una fattura nativa distinta da una importata quando coincidono numero/data/tipo; il test sintetico lo ha riprodotto anche con cliente e totale diversi. La corrispondenza tra documenti nativi e importati, inclusi XML multicorpo, non è ancora stabilita da un legame verificato. Uno stato fattura ambiguo può inoltre bloccare il calcolo aziendale di altre commesse; il calcolo isolato per commessa e gli aggregati sono ancora prototipi non integrati. Non considerare la verifica completa.
