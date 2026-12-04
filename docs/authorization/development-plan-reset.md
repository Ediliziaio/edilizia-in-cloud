# Piano di consegna completo — revisione del 4 dicembre

Obiettivo: completare frontend e server di tutti i permessi, preservando il lavoro legittimo degli utenti attuali, poi pubblicare il candidato verificato. Il lavoro precedente resta sul ramo candidato e non è stato applicato in produzione.

## Correzione del metodo

Il catalogo contiene 405 azioni ma 92 risorse. La lavorazione precedente ha trattato troppi casi singoli come progetti separati, con molte ricostruzioni e CI complete prima di chiudere una risorsa. Il numero elevato di test non ha prodotto una copertura equivalente: oggi il registro certifica soltanto 6 azioni delle Sedi aziendali.

Da questo punto una risorsa si completa verticalmente: tutte le sue operazioni, superfici server, ambiti, collegamenti UI e regressioni. I componenti comuni già scritti si riusano. Nessuna riscrittura generale delle routine native o della sicurezza commerciale per accelerare artificialmente la copertura.

## Ordine vincolante di esecuzione

| Passo | Consegna concreta | Azioni | Condizione di chiusura |
| --- | --- | ---: | --- |
| 0 | Congelare il candidato, correggere i tipi, salvare prove e limiti ancora aperti | — | Checkpoint riproducibile, nessuna aggiunta durante la sua verifica |
| 1 | Organizzazione e configurazioni: aree, organigramma, deleghe, utenti/sedi/HR, formazione e agenda | 102 | Tutte le risorse del blocco certificate |
| 2 | Commesse, fasi/rapportini, foto e offline, acquisti, magazzino, assistenza e subappalti | 97 | Tutte le risorse del blocco certificate |
| 3 | Fatturazione, pagamenti, scadenze, contabilità e dati economici | 53 | Flussi amministrativi Vulcano e delle altre aziende preservati, blocco certificato |
| 4 | Email/caselle/mittenti, chat/Silvio, SMS/WhatsApp, documenti e firme | 57 | Autorità di invio, privacy dei partecipanti e accesso ai file verificati |
| 5 | Clienti, CRM, pipeline, preventivi, listini, sconti e provvigioni | 78 | Lettura/azioni/portafoglio e risorse commerciali coerenti, blocco certificato |
| 6 | Automazioni, AI, servizi e lavori accodati | 18 | Attore autorevole e permessi riesaminati all’esecuzione, blocco certificato |
| 7 | Integrazione e rilascio del candidato esatto | 405 totali | Confronto aggiornato e tutti i controlli finali superati |

Il prossimo blocco funzionale dopo il congelamento è il passo 1. Le bozze Campo/quantità già presenti vengono conservate; non si continua ad ampliarle mentre si lavora al passo 1.

## Cosa deve contenere ogni risorsa completa

1. Azioni reali censite: consultare, creare, modificare, eliminare e operazioni specifiche. Accesso al menu, dati economici e ambito sono decisioni distinte.
2. Controllo server sui percorsi effettivi: RPC, edge, letture/scritture dirette, viste e storage pertinenti. Classificazione distinta dei ricalcoli automatici e delle modifiche manuali.
3. Eredità: nessuna riscrittura dei permessi esistenti. Cambiare il modello di visualizzazione dell’editor conserva i diritti effettivi precedenti.
4. Interfaccia ufficiale: gruppi, selezione multipla, azioni rapide, dipendenze esplicite, confronto prima/dopo e motivazione del diritto effettivo.
5. Test di concessione e diniego per ruolo, azienda, assegnazione/ramo, sola lettura, revoca e vincoli nativi. Prove browser dei percorsi modificati e misure dei caricamenti rilevanti.
6. Contratto registrato solo dopo le prove. Il tabellone mostra azioni certificate e mancanti, non il numero dei test come avanzamento del prodotto.

## Protezione delle persone che stanno lavorando

La baseline attuale comprende 247 righe permessi, 191 utenti e 39 aziende, con 118 configurazioni differenti. Sono presenti le quattro configurazioni staff Vulcano, inclusa Federica. Il confronto copre 115 capacità effettive e deve essere riletto prima del rilascio.

Per Federica vanno preservati consultazione/modifica commesse, fatturazione, pagamenti, email e acquisti; anche i costi derivati dagli acquisti devono restare disponibili senza trasformare il flag grezzo Costi in una concessione nuova. Il medesimo criterio vale per gli altri utenti.

La gerarchia usa le persone e le aree aziendali esistenti. Essere responsabile non attribuisce automaticamente privilegi amministrativi. Una delega deve indicare azioni, ramo/destinatari, limite massimo e scadenza, con revoca effettiva sul server.

Il contesto cliente necessario a una commessa non apre automaticamente l’intero CRM. Il diritto a una casella non concede altre caselle. Il lavoro assegnato a un operaio resta distinto dall’opportunità commerciale di origine e dal coordinamento dell’intera commessa.

## Verifiche e rilascio

Durante una risorsa si eseguono i test mirati e i controlli nativi necessari. Una CI completa si esegue alla chiusura del blocco, poi sul candidato finale integrato; i piccoli aggiustamenti non generano una nuova serie completa di job. Le prove usano gli ambienti isolati già disponibili.

Il rilascio richiede copertura completa dei contratti, tipi/lint/build e migrazioni verificati, flussi browser e confronto aggiornato senza regressioni non autorizzate. Nessun aggiornamento massivo dei diritti. In caso di differenza inattesa la pubblicazione si ferma sul candidato, mantenendo operativo il sistema corrente.

Fonti verificabili: `delivery-plan.json`, tabellone generato `delivery-board.md`/`delivery-board.json`, registro `shared/authorization/resource-contracts.json`, relazioni dei collaudi in `progress.md`. Comando di aggiornamento: `bun scripts/authorization/delivery-board.ts`.

Il censimento della prima risorsa HR ha rilevato tre operazioni mancanti: creare la sede operativa, modificarne l’anagrafica ed eliminarla. Ora sono distinte dalla configurazione GPS: il catalogo cresce da402 a405 azioni, senza cambiare alcun diritto esistente.
