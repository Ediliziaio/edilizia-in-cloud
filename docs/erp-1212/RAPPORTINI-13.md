> [Aggiornamento dopo integrazione con main](ANALISI-PRE-MAIN.md). La matrice corrente include anche il controllo parziale dello scenario 94.

# Rapportini, verbali e fabbisogno · verifica locale del 13 dicembre 2026

Il ramo di lavoro è `codex/erp-verifica-1312`. La base integrata è `27ec37815`. Implementazione e prove sono nel commit locale `248614765`. Il ramo principale ha continuato a ricevere modifiche. Rilascio sospeso. Nessuna modifica remota, rettifica storica, comunicazione o invio a fornitore.

## Riscontro sulla registrazione

Il video di circa 24 secondi, senza audio, mostra la navigazione nelle impostazioni desktop. Per capire chi scrive, come si conteggiano le presenze, cosa appare nel modulo e quali sono gli effetti, l'utente passa tra schede e scorre più sezioni. La registrazione non documenta salvataggi o modifiche ai dati. Le cause sotto indicate derivano dall'esame del codice e dalle prove locali.

## Cambiamenti e limiti

| Ambito | Comportamento precedente | Intervento verificabile | Limite residuo |
|---|---|---|---|
| Configurazione | Scelte distribuite su sei schede | Guida opzionale in tre passaggi, riepilogo, conferma in bozza. Le aziende esistenti conservano le scelte | Compilazione individuale, di squadra o mista. L'approvazione resta all'ufficio. La guida non configura ancora tutti i blocchi e i ruoli |
| Modelli | Operazioni in sequenza con rischio di conferma parziale | Convalida locale di tutte le bozze, poi transazione con un solo risultato. Conferma degli ID prima di chiudere. Avviso se si sostituisce una bozza. Isolamento al cambio azienda | Le assegnazioni, le altre schede autonome e le modifiche in parallelo su versioni già aperte non sono un unico pacchetto |
| Anteprima | Ruolo e momento della stampa fissi. I verbali ereditavano ore e titolo del rapportino | Anteprima affiancata su desktop. Schede modelli e verbali anche nella pagina integrata mobile. Ruolo, momento, campi modificabili e vista ufficio. Ripristino dati di prova | Simulazione dei campi personalizzati. Ore e descrizione restano esempi. Mancano il percorso completo di invio, foto, righe personalizzate di materiale e valori economici reali |
| Verbali | Verifica visiva incompleta | Checklist riordinabile, titolo e controlli dal modello, avviso per uso riservato all'ufficio. Stampa cliente secondo il motore reale | Firma, invio, modifiche concorrenti e archivio da provare nel percorso completo |
| PDF | Riepilogo HTML | Generazione locale differita con renderRapportino e renderAcceptance. Apertura e download tramite URL temporanei revocati al cambio. Il destinatario filtra i dati | Grafica standard con intestazione dimostrativa. Logo e personalizzazioni di ogni tenant, stampa fisica e visualizzatore PDF nativo non verificati |
| Fabbisogno | 100 kg di cemento B coprivano erroneamente la domanda di A per identità di descrizione | Controllo comune fra distinta e piano. Con SKU A e 30 kg di A la proposta residua è 70 kg, con avviso per B | Confronto tra SKU e codice interno quando entrambi sono disponibili. Validare eventuali codifiche aziendali differenti e alias. Un codice di lavorazione non vale come SKU |

## Flussi e dati

La pagina RegoleCampoConfig raccoglie le modifiche dai due ModuliCantiereConfig. Le sole regole conservano la chiamata storica. Con modelli modificati useRegoleCampo invia il pacchetto a [campo_configurazione_salva](../../supabase/migrations/20291213150000_salva_configurazione_campo.sql). Le procedure di scrittura esistenti restano responsabili di campo_regole_azienda e moduli_cantiere. La nuova funzione opera con i privilegi del chiamante, verifica accesso e modifica dell'azienda, serializza i pacchetti per azienda, rifiuta i tipi duplicati e impedisce la seconda creazione identica. Una ripetizione può ricevere un errore esplicito che invita a ricaricare. Nessun recupero automatico di salvataggi concorrenti. Nessuna nuova tabella o elaborazione periodica.

GuidaCampo, AnteprimaModuloDialog, anteprimaModulo e pdfDimostrativo gestiscono la simulazione locale. I dati dell'esempio non sono passati alla procedura di salvataggio. La visualizzazione del PDF usa un intervallo di 350 ms per evitare di rigenerarlo a ogni battuta. Il calcolo di copertura riusa collegaArticoli e pianoAcquisti. Non modifica computi, ordini o scorte.

## Prove

[Estratto dei risultati](evidenze-rapportini.txt). Build locale con Rolldown riuscita in 1 minuto e 56 secondi su 11.829 moduli. Segnalazione di import statico e dinamico di Sentry. ESLint e controllo TypeScript mirato sui 17 file applicativi e di test modificati superati. Verificato anche lo script browser con ESLint. Il controllo globale tsgo su tsconfig.app.json ha terminato con codice 0 su 17.524 file. È stato avviato prima degli ultimi aggiornamenti ai PDF, al piano acquisti e alle prove. Per la versione conclusiva fanno fede il controllo mirato e la build. Ripetere il controllo globale sulla revisione destinata al rilascio.

Per ripetere su una copia con dipendenze installate e configurazione di sviluppo del progetto, eseguire dalla radice i comandi seguenti. In questa copia è stato aggiunto temporaneamente alla configurazione Vitest il percorso delle dipendenze condivise.

```sh
node_modules/.bin/vitest run --config vitest.config.ts --maxWorkers=2 --hookTimeout=60000 --testTimeout=25000 rapportiniPagina moduliCantiereConfig anteprimaModulo regoleCampo modelliRapportinoPdf configurazioneCampo pdfDimostrativo rapportinoPdf verbalePdf moduliCantiere rapportinoMateriali rientriRapportinoSql pianoAcquistiComputo collegaArticoli distinta computoFabbisogno saldiCantiere materialiScaricoMagazzino ordinaDalFabbisogno materialiGiaUsati consumiMateriali economiaFasi
EIC_BUILD_RUNTIME=rolldown npm run build:fast
node scripts/magazzino-integrato/prova_anteprima_browser.mjs
```

- [Verifica della transazione](../../src/test/logic/configurazioneCampoSql.test.ts) con PGlite. Sono eseguiti i corpi reali delle due procedure di scrittura, della lettura regole e del controllo di configurazione. Ruoli, funzioni di sessione e dati delle tabelle sono ridotti e simulati. Verificati inserimento, modifica, rollback dopo il secondo modello invalido, ripetizione con regole diverse, due tipi identici, ruolo anonimo, sola lettura e azienda diversa. La prova non certifica le policy remote.
- [Browser](../../scripts/magazzino-integrato/prova_anteprima_browser.mjs) con Chromium 1366 px e WebKit 375 px. Controllati i componenti della guida e dell'anteprima, 42 pezzi dalla compilazione all'ufficio, intestazione binaria di entrambi i PDF, assenza di ore nel verbale, larghezza e richieste esterne. Dati sintetici, lingua italiana simulata. I test PDF separati riaprono il file e controllano i testi passati al disegno. Nessuna sessione applicativa autenticata.
- [Piano acquisti](../../src/test/logic/pianoAcquistiComputo.test.ts) con un errore riprodotto e corretto. Prima 29 test superati e uno fallito su due file, poi 30 su 30. Aggiunte prove di passaggio da prenotazione a prelievo totale senza riordino e di extra futuro di 15 kg con 5 kg residui e 10 kg scoperti. Verificato il calcolo locale senza modificare la quantità del computo. Restano da verificare gli eventi sorgente reali.
- Selezione estesa di 65 file su rapportini, rendiconto, modelli e verbali con 1.240 test superati. Il simulatore DOM segnala navigazioni non implementate. Successiva selezione su 48 file inclusi distinta, fabbisogno e prove aggiornate con 796 test superati, compresi il riordino della checklist e la conferma unica di due modelli con le regole. I due gruppi si sovrappongono. Non sommarli. Benchmark locale del computo su 2.000 voci, cinque esecuzioni, mediana 62,3 ms nella prova conclusiva e 92,49 ms nella precedente e zero chiamate AI. Nessuna misurazione comparabile precedente o su utenti reali.
- Due tentativi del laboratorio nativo PostgreSQL interrotti prima di avviare il server. Sul Mac erano impegnati tutti i 32 segmenti di memoria condivisa. Nessuna modifica ai limiti del sistema o ai processi di altri progetti. I risultati storici del laboratorio restano riferiti alla versione precedente.

## Stato e rilascio

- [Matrice ERP](matrice.csv) con 29 scenari superati sul clone SQL precedente, 59 parziali, 11 da testare e uno bloccato. [Checklist ERP](checklist.csv) con 34 sottoattività verificate localmente. Nessuna delle 74 sezioni è certificata in ogni condizione richiesta.
- [Matrice supplementare](scenari-rapportini.csv) con 13 prove parziali e 22 da eseguire. Nessuno dei 35 scenari ha concluso il percorso completo autenticato. [Checklist supplementare](checklist-rapportini.csv) con 17 sezioni in verifica, 22 da analizzare e rilascio bloccato. Completamento contrattuale delle sezioni intere 0/40. I numeri delle due matrici hanno perimetri distinti.
- Controllo in sola lettura dei metadati Supabase. Il ramo principale arriva a 20291213101000. Le procedure precedenti risultano presenti con sette parametri ciascuna e la tabella moduli_cantiere ha RLS attiva. La funzione combinata manca. Il ramo di prova funzionante consultato arriva a 20290821100000, prima delle due procedure necessarie. L'altro segnala FUNCTIONS_FAILED.
- Prima della pubblicazione occorre riallineare la base, verificare su una copia isolata tutte le dieci migrazioni locali con due tenant e ruoli distinti, provare concorrenza, ripristino e percorsi integrali. Applicare la procedura combinata prima del nuovo frontend. Per tornare alla versione precedente ripristinare il frontend, verificare che nessun client dipenda più dalla nuova firma e rimuovere soltanto la funzione aggiuntiva in migrazione controllata. Questo non annulla modifiche ai modelli già confermate. Per quelle servono snapshot verificato e autorizzazione. Rollback remoto non eseguito.
- Restano aperti la verifica storica, i casi ERP incompleti, la rendicontazione economica per periodo e commessa, gli automatismi e la compatibilità con aziende reali. [Rischi e procedure ERP](VERIFICA-INTEGRATA.md). Nessun collaudo dopo il rilascio.
