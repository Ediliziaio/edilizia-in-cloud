# Piano di consegna completo — revisione del 4 dicembre

Obiettivo: completare frontend e server di tutti i permessi, preservando il lavoro legittimo degli utenti attuali, poi pubblicare il candidato verificato. Il lavoro precedente resta sul ramo candidato e non è stato applicato in produzione.

## Correzione del metodo

Il catalogo corrente contiene 410 azioni e 93 risorse. La lavorazione precedente ha trattato troppi casi singoli come progetti separati, con molte ricostruzioni e CI complete prima di chiudere una risorsa. Il numero elevato di test non ha prodotto una copertura equivalente: al momento della revisione il registro certificava soltanto 6 azioni delle Sedi aziendali. Il 5 dicembre sono state chiuse anche le 7 azioni Sedi HR/GPS e le 6 azioni QR: 19/410 complessive.

Da questo punto una risorsa si completa verticalmente: tutte le sue operazioni, superfici server, ambiti, collegamenti UI e regressioni. I componenti comuni già scritti si riusano. Nessuna riscrittura generale delle routine native o della sicurezza commerciale per accelerare artificialmente la copertura.

## Ordine vincolante di esecuzione

| Passo | Consegna concreta | Azioni | Condizione di chiusura |
| --- | --- | ---: | --- |
| 0 | Congelare il candidato, correggere i tipi, salvare prove e limiti ancora aperti | — | Checkpoint riproducibile, nessuna aggiunta durante la sua verifica |
| 1 | Organizzazione e configurazioni: aree, organigramma, deleghe, utenti/sedi/HR, formazione e agenda | 107 | Tutte le risorse del blocco certificate |
| 2 | Commesse, fasi/rapportini, foto e offline, acquisti, magazzino, assistenza e subappalti | 97 | Tutte le risorse del blocco certificate |
| 3 | Fatturazione, pagamenti, scadenze, contabilità e dati economici | 53 | Flussi amministrativi Vulcano e delle altre aziende preservati, blocco certificato |
| 4 | Email/caselle/mittenti, chat/Silvio, SMS/WhatsApp, documenti e firme | 57 | Autorità di invio, privacy dei partecipanti e accesso ai file verificati |
| 5 | Clienti, CRM, pipeline, preventivi, listini, sconti e provvigioni | 78 | Lettura/azioni/portafoglio e risorse commerciali coerenti, blocco certificato |
| 6 | Automazioni, AI, servizi e lavori accodati | 18 | Attore autorevole e permessi riesaminati all’esecuzione, blocco certificato |
| 7 | Integrazione e rilascio del candidato esatto | 410 totali | Confronto aggiornato e tutti i controlli finali superati |

Il prossimo blocco funzionale dopo il congelamento è il passo 1. Le bozze Campo/quantità già presenti vengono conservate; non si continua ad ampliarle mentre si lavora al passo 1.

## Consegne del blocco attivo, in ordine

| Consegna | Risorse incluse | Azioni censite | Prova di uscita |
| --- | --- | ---: | --- |
| 1A | Sedi aziendali; sedi HR e GPS | 13 | Consegna chiusa sul candidato: 13 azioni registrate. Replay HR reale, comandi concorrenti, browser ufficiale e tipi verificati; assegnazione, modifica parziale ed eliminazione indipendenti. Timbrature e nomi nell’organigramma restano operativi con configurazione GPS negata. Nessun apply/deploy. |
| 1B | Configurazione ordini e QR aziendali | 12 | QR chiusi sul candidato (6 azioni). Restano da separare stati, modelli fasi/pagamenti, cartelle, rapportini, squadre e QR; verificare i12 ingressi server censiti e le scritture dirette. Le regole di compilazione dei rapportini devono restare leggibili dagli operai autorizzati. |
| 1C | Profilo aziendale, personalizzazione, integrazioni, impostazioni economiche | 21 | Autorizzare soltanto i campi e gli storage pertinenti. Letture necessarie a login, intestazioni dei documenti e processi interni preservate. I controlli riservati alla piattaforma restano tali. |
| 1D | Operai, personale HR, schede dipendenti | 13 | Separare dati organizzativi, paghe e dati riservati; verificare organigramma, responsabili, assegnazioni e callback account senza privilegi impliciti. |
| 1E | Elenco utenti, persone/accessi, gestione account, ruoli/autorizzazioni, sicurezza | 23 | Azioni distinte, amministrazione delegata con limiti e revoca; nessuna autoescalation, account orfano o concessione fuori azienda/ramo. Coordinamento con il proprietario delle edge account prima di modificarle. |
| 1F | Fruizione, gestione e creazione corsi | 11 | Distinguere il corso assegnato dalla sua amministrazione; verificare iscrizione, completamento e documenti senza aprire dati di altri partecipanti. |
| 1G | Attività/appuntamenti, attività/calendario del team | 14 | Separare le proprie voci da quelle dei collaboratori; verificare gerarchia e operazioni effettive, senza attribuire accesso al CRM o a calendari distinti. |

Ogni consegna termina con codice, prove mirate e limiti registrati. Il checkpoint del blocco esegue la ricostruzione storica e la CI completa. Un test superato non promuove automaticamente la readiness di un’altra risorsa.

Le410 azioni sono il censimento attuale, non un totale da conservare a costo di omettere funzionalità. Se una voce come «gestire modelli» contiene operazioni che devono essere selezionabili separatamente, le si censisce prima del collegamento. I nuovi ID sono additivi e l’eredità dei diritti effettivi rimane la stessa. La completezza richiede anche il confronto con le attività reali della pagina, delle API e dei servizi.

## Cosa deve contenere ogni risorsa completa

1. Azioni reali censite: consultare, creare, modificare, eliminare e operazioni specifiche. Accesso al menu, dati economici e ambito sono decisioni distinte.
2. Controllo server sui percorsi effettivi: RPC, edge, letture/scritture dirette, viste e storage pertinenti. Classificazione distinta dei ricalcoli automatici e delle modifiche manuali.
3. Eredità: nessuna riscrittura dei permessi esistenti. Cambiare il modello di visualizzazione dell’editor conserva i diritti effettivi precedenti.
4. Interfaccia ufficiale: gruppi, selezione multipla, azioni rapide, dipendenze esplicite, confronto prima/dopo e motivazione del diritto effettivo.
5. Test di concessione e diniego per ruolo, azienda, assegnazione/ramo, sola lettura, revoca e vincoli nativi. Prove browser dei percorsi modificati e misure dei caricamenti rilevanti.
6. Contratto registrato solo dopo le prove. Il tabellone mostra azioni certificate e mancanti, non il numero dei test come avanzamento del prodotto.

## Protezione delle persone che stanno lavorando

La matrice esecutiva delle combinazioni e delle conseguenze è in [compatibility-case-matrix.md](compatibility-case-matrix.md). Definisce i casi da collegare a ogni consegna; non li marca come già collaudati.

La baseline attuale comprende 247 righe permessi, 191 utenti e 39 aziende, con 118 configurazioni differenti. Sono presenti le quattro configurazioni staff Vulcano, inclusa Federica. Il confronto copre 115 capacità effettive e deve essere riletto prima del rilascio.

Per Federica vanno preservati consultazione/modifica commesse, fatturazione, pagamenti, email e acquisti; anche i costi derivati dagli acquisti devono restare disponibili senza trasformare il flag grezzo Costi in una concessione nuova. Il medesimo criterio vale per gli altri utenti.

La gerarchia usa le persone e le aree aziendali esistenti. Essere responsabile non attribuisce automaticamente privilegi amministrativi. Una delega deve indicare azioni, ramo/destinatari, limite massimo e scadenza, con revoca effettiva sul server.

Il contesto cliente necessario a una commessa non apre automaticamente l’intero CRM. Il diritto a una casella non concede altre caselle. Il lavoro assegnato a un operaio resta distinto dall’opportunità commerciale di origine e dal coordinamento dell’intera commessa.

## Verifiche e rilascio

Durante una risorsa si eseguono i test mirati e i controlli nativi necessari. Una CI completa si esegue alla chiusura del blocco, poi sul candidato finale integrato. Un nuovo confine server che influenza callback condivisi richiede una verifica integrata anticipata dopo il congelamento dell’intera risorsa; i piccoli aggiustamenti non generano una nuova serie completa di job. Le prove usano gli ambienti isolati già disponibili.

Il rilascio richiede copertura completa dei contratti, tipi/lint/build e migrazioni verificati, flussi browser e confronto aggiornato senza regressioni non autorizzate. Nessun aggiornamento massivo dei diritti. In caso di differenza inattesa la pubblicazione si ferma sul candidato, mantenendo operativo il sistema corrente.

Fonti verificabili: `delivery-plan.json`, tabellone generato `delivery-board.md`/`delivery-board.json`, registro `shared/authorization/resource-contracts.json`, relazioni dei collaudi in `progress.md`. Comando di aggiornamento: `bun scripts/authorization/delivery-board.ts`.

Il censimento della prima risorsa HR ha rilevato tre operazioni mancanti: creare la sede operativa, modificarne l’anagrafica ed eliminarla. Ora sono distinte dalla configurazione GPS: il catalogo cresce da402 a405 azioni, senza cambiare alcun diritto esistente.

## Checkpoint QR del 5 dicembre

La configurazione QR è stata separata in sei autorizzazioni: gestione predefinita, consultazione, creazione, modifica, archiviazione/ripristino e copia/download. Il catalogo cresce da405 a410 azioni; gli ID precedenti restano validi. Il contratto QR è ora registrato: il replay integrato CI31 ha superato6.763 migrazioni e tutte le12 fixture finali. Le nuove restrizioni della risorsa restano non applicate in produzione.

Il lettore pubblico richiede un passaggio compatibile prima delle nuove restrizioni della tabella: PR312, ramo `codex/qr-compatibilita-20261205`, commit `9a88521ae`. Aggiunge soltanto la RPC per token e aggiorna la pagina `/qr`. Nessun cambio a grant/RLS della tabella o a utenti e permessi; i vecchi lettori restano funzionanti. Il modello completo non è incluso nella PR. La CI completa deve passare prima di applicare la sola migrazione0750 e pubblicare il lettore. Stato aggiornato:0750 applicata singolarmente dopo18/18 controlli verdi; funzione e ACL verificate, API anonima con token vuoto HTTP200 senza scansioni reali. PR312 integrata in main48703b021; frontend pubblicato con20/20 controlli verdi nel run47459725580 e verificato sul dominio reale in browser: HTTP200, nuovaAPI200, no-store, zero errori di pagina. Nessun apply del modello o della1008.

Prove del contratto configurazione QR: 32 casi su PostgreSQL nativo superati dopo l'estrazione del ponte; 12 verifiche browser precedenti sui componenti ufficiali e database locale. Revoca durante l'attesa, conflitto tra due salvataggi, scansioni concorrenti e callback di eliminazione account verificati senza utenti reali. Queste prove non equivalgono alla certificazione delle altre risorse.
