# Preventivi completi bagno e appartamento — collaudo locale

## Ambiente e perimetro

Branch locale `codex/collaudo-preventivi-locale-20261201`, localhost:8080, Demo Azienda 2 con ruolo Admin. Codice esistente conservato, nessun push, preview, deploy o migrazione remota. Autenticazione e risposte Silvio reali già configurate; scritture dei preventivi isolate nel PostgreSQL QA locale:8084.

Prezzi e costi sono **valori inventati e fissi di collaudo**, dichiarati espressamente a Silvio: questa prova verifica mantenimento dei dati, flusso e calcoli, non certifica prezzi di mercato. Le condizioni aziendali demo nei PDF non sono oggetto di valutazione legale.

## Risultati attesi

| Caso | Lavorazioni | Imponibile | Costi | Margine netto | Margine sul ricavo | IVA 22% | Totale cliente |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Bagno | 8 | 6.890,00 € | 4.360,00 € | 2.530,00 € | 36,72% | 1.515,80 € | 8.405,80 € |
| Appartamento | 10 | 23.340,00 € | 14.490,00 € | 8.850,00 € | 37,92% | 5.134,80 € | 28.474,80 € |

Entrambi gli elenchi sono stati creati da risposte effettive di Silvio, confermati nella revisione e applicati dal browser. I costi delle 18 lavorazioni sono stati compilati nell'interfaccia. Poi un costo per preventivo è stato svuotato per provare la scomposizione AI e il passaggio da analisi incompleta a completa.

Impianto idrico bagno: tre risorse proposte da Silvio, valorizzate manualmente con materiali 450 + 200 € e 10 ore × 40 € = **1.050 €**. Impianto elettrico appartamento: quattro risorse, manodopera 30 ore × 30 € e materiali 700 + 300 + 300 € = **2.200 €**. I costi dettagliati sostituiscono il costo semplice della voce, senza aggiungersi ad esso.

## Copertura delle prove

| Flusso | Ambiente e ruolo | Prova ed evidenza |
| --- | --- | --- |
| Elenco lavori → revisione → computo | Browser locale, Admin | 8 voci bagno e 10 appartamento; quantità, unità e prezzi mantenuti; capitoli assegnati |
| Vendita, IVA e totali | Browser e controllo numerico indipendente | Valori della tabella sopra; nessun costo usato come prezzo di vendita |
| Costi semplici → risorse Silvio | Browser, persistenza QA | Strutture proposte realmente, quantità/prezzi inseriti manualmente, salvataggi nel database privato |
| Incompletezza e ripristino | Browser e test mirati | Costi assenti e in attesa; margine da sospendere, cifra precedente conservata |
| Riepiloghi e verifica prezzi | Browser e regressioni mirate | Confronto tra analisi dettagliata, scheda Silvio, passo Economia e verifica prezzi |
| PDF cliente | Download dal browser, estrazione e rendering | Bagno 5 pagine, appartamento 6; importi corretti, costi e margini interni assenti. Evidenze `verifica-pdf-completi.json` e immagini di tutte le pagine |
| Fonti | Verifica prezzi nel browser | Prezzi manuali conservati; storico preventivi non disponibile nel QA, segnalato esplicitamente senza inventare esito positivo |

## Problemi individuati e correzioni

| Gravità | Difetto osservato e causa | Correzione |
| --- | --- | --- |
| Alta | Costo rimesso “In attesa” conservava la cifra 15; analisi mostrava ancora 4.360 € e margine 2.530 €. L'adattatore ignorava lo stato | Costo non utilizzabile nello stato in attesa/da definire; cifra conservata, zero confermato rispettato; copertura nativa e classica |
| Alta | Risorse idriche complete da 1.050 € presenti nel dettaglio, ma Economia mostrava solo 3.310 € e margine parziale | Stesso motore dei costi per dettaglio, riepilogo, capitoli e cassa; lettura privata con permessi, nessuna modifica al documento pubblico |
| Media | Verifica prezzi non vedeva il costo idrico dettagliato e presentava un conto parziale basato solo su 7 voci | Proiezione dei costi effettivi separata dalle modifiche commerciali; fonti e prezzi manuali non alterati |
| Media | “Nuovi tramezzi” classificato automaticamente come cartongesso senza materiale indicato | Capitolo neutro “Tramezzi e divisori”; cartongesso esplicito e precedenze delle demolizioni preservati |
| Media | Nel percorso classico righe escluse o alternative non selezionate partecipavano ai pesi di ripartizione del netto | Pesi limitati alle righe effettivamente incluse; zero confermato distinto da zero storico senza stato |
| Alta, intercettata durante integrazione | La prima unificazione di Economia perdeva la divisione per 100 dei costi percentuali nativi | Normalizzazione nel solo adapter nativo: base 1.000, prezzo 5%, costo 2% producono 50 € di ricavo, 20 € di costo e 30 € di margine; risorse dettagliate invariate |

Retest effettivi sul risultato integrato: bagno con costo “In attesa” → **4.030 €** noti, margine **non calcolabile**, sia in Economia sia nella verifica prezzi. La cifra **15** resta nel campo; confermando nuovamente lo stato tornano **4.360 € / 2.530 €**. Appartamento → **14.490 € / 8.850 €** anche in Economia e verifica prezzi. Schede Silvio finali: **8/8** e **10/10** lavorazioni con costo completo. Nessuna nuova cifra è stata scritta per ripristinare il costo in attesa.

La categoria del tramezzo nella bozza già creata prima del fix è stata rinominata dall'interfaccia; il PDF finale riporta “Tramezzi e divisori”. La regola corretta per le nuove generazioni è coperta da sette casi di regressione.

## Prestazioni

| Flusso | Prima | Dopo | Condizioni |
| --- | --- | --- | --- |
| Apertura passo Economia | 772 / 523 / 660 ms; mediana **660 ms** | 411 / 397 / 474 ms; mediana **411 ms** | Stessa bozza bagno con primo costo in attesa, browser locale, cache calda; misura comprende click, disponibilità del risultato e acquisizione stato dell'automazione. Tre campioni non dimostrano un miglioramento strutturale; nessun peggioramento osservato nonostante la lettura dei costi dettagliati |

## Controlli finali e persistenza

- Suite integrata pertinente: **266/266 test superati**, nessun pendente (`test-preventivi-completi-integrato.json`). Include motore costi, Economia/cassa, adattatori, coordinatore prezzi, UI, stati, capitoli e trasferimento del computo da Silvio.
- ESLint: **225 file, zero errori e avvisi**.
- TypeScript mirato: **exit 0**, 207 file espliciti e relative dipendenze. Corrette annotazioni di tipo in due nuovi test, poi ripetuti **13/13** casi interessati e lint dei due file con exit 0. Nessuna regola o esclusione allentata.
- Revisione indipendente finale: nessun altro problema bloccante rilevato dopo il fix percentuale.
- Audit indipendente del PostgreSQL QA con aritmetica decimale: **8 + 10 righe**, importi della tabella iniziale confermati, nessuna voce da completare. Costi e relativi stati assenti dal payload pubblico e presenti solo nelle tabelle private (`audit-preventivi-persistiti.json`).
- PDF finali conservati localmente: `preventivo-bagno-finale.pdf` e `preventivo-appartamento-finale.pdf`. Controllati totali, assenza dei costi privati e impaginazione delle pagine.
- Nessuna build completa ripetuta; questo collaudo esegue test, lint, type check e compilazione effettiva dei percorsi nel server locale, senza creare deployment di preview.

## Limiti della verifica

Il QA locale non riproduce tutto il database ERP collegato: il recupero dello storico preventivi segnala indisponibilità. Non si dichiara verificata una quotazione commerciale reale o la completezza tecnica per un immobile reale senza rilievi. Le prove sono circoscritte agli ambiti di lavoro e agli importi inventati dei due scenari. Nessun preventivo è stato inviato a clienti.

## Verdetto

**Collaudo con riserve** sulla disponibilità delle fonti storiche nel QA locale. I **due flussi completi richiesti sono superati**: quattro risposte AI reali (due elenchi e due scomposizioni), 18 lavorazioni salvate e compilate dal browser, margini coerenti fra le viste e persistenza verificata dopo il ricaricamento. Sei difetti confermati/intercettati chiusi; nessun difetto bloccante o alto residuo nel perimetro dei due scenari. Nessuna pubblicazione. Le due bozze restano aperte in locale sulla scheda Analisi costi.
