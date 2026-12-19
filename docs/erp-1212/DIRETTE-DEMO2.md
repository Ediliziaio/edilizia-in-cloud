# Consegne dirette del 13 dicembre 2026

Aggiornamento a PORTALE-DEMO2.md. La matrice passa da 34 a 42 scenari superati su 100 nei livelli indicati, 58 parziali. Il conteggio degli scenari è distinto dal completamento delle attività. Esiti in evidenze-dirette.txt.

## Copia isolata e sessioni autenticate

Eseguire dalla radice con la copia locale preparata come in COPIA-DEMO2.md e il portale locale configurato come in PORTALE-DEMO2.md.

    python3 -Bu scripts/magazzino-integrato/portale_demo2.py

Il ripristino delle 14 migrazioni riceve la quindicesima in ambiente temporaneo, con rollback e riapplicazione. Ripristinato anche il controllo fattura_ddt_quantita_guardia presente nel sistema condiviso. La sua assenza nella ricostruzione permetteva di fatturare 51 su 50. Ora l'eccesso viene respinto. Dati di prova sintetici, preparazione anche via SQL, azioni verificate tramite API autenticate.

- 8, 11 e 38. Due conferme parallele della bolla senza ordine e del listino producono una sola voce per 50 sacchi. Dopo il rapportino ne restano 30.
- 6 e 4. Fatturazione parziale di 20, eccesso respinto, poi altri 30. Valore 800 euro, media 16, saldo fisico invariato.
- 13. Numero equivalente inviato due volte in parallelo. Una registrazione nello stesso anno, ammessa nel successivo.
- 16. Due richieste da 3 su 4, una respinta. Correzione a 1 e ripetizione senza altro carico.
- 53. Consumo di 30 prima della creazione della bolla. Saldo a −30 fino alla conferma fisica di 100, quindi 70 con una sola bozza.

## Blocco delle ricezioni da ordine

Riprodotto errore 409 per ordine estraneo a precedenti ingressi anonimi senza ordine. La migrazione 155000 esclude dal blocco solo ingressi anteriori tracciati nello stesso deposito con articoli fungibili distinti secondo i riferimenti disponibili. Stesso articolo e nome identico su schede diverse restano bloccati. Da approfondire gli alias con nomi diversi e codici mancanti. Nessuna correzione storica o pubblicazione.

## Regressione su dati sintetici separati

    python3 -Bu scripts/magazzino-integrato/laboratorio_docker.py --bimestre --http

15 migrazioni, rollback, riapplicazione e ripristino verificati. Sei cantieri, 178 DDT, 278 XML, 1943 metri ricevuti, 1717 utilizzati, 226 residui. La riproduzione della fusione errata riguarda la versione precedente.

## Limiti

Chromium ha verificato accesso, sessione e visibilità di un articolo. Restano errori HTTP su servizi e relazioni assenti nella copia, compreso il dettaglio degli acquisti di campo. Il conteggio di riserva funziona. Mancano il percorso completo attraverso l'interfaccia, le integrazioni esterne e la risoluzione documentale delle anomalie storiche descritte in COPIA-DEMO2.md.

## Ordini concorrenti e annullamenti

    python3 -Bu scripts/magazzino-integrato/portale_demo2.py --oda

Il comando separato ricostruisce la funzione di creazione ordine e la politica di lettura fornitori dalle migrazioni locali. Usa la copia effimera e tre sessioni di prova. Il test di creazione opera con quella amministrativa. Prepara via SQL gli impegni e lo stato dell'ordine, invia le richieste autenticate e verifica direttamente le righe salvate.

- 79. Su 100 metri, con 70 riservati e 20 ordinati, respinta la richiesta da 11. Due richieste da 10 in parallelo e una ripetizione lasciano una sola nuova bozza da 10, senza movimento.
- 76. Annullando i 20 già ordinati si rendono nuovamente ordinabili esattamente 20. Respinti sia 21 prima dell'ordine sia 1 dopo l'esaurimento del residuo.
- 68, 69, 71, 72 e 78. Confermati i limiti di 10, 80, 50 e zero nelle combinazioni in evidenza. Scorte e riserve invariate. Restano da verificare la selezione attraverso il portale, l'assegnazione della riserva e le date utili degli arrivi.

Dopo questa prova la matrice conta 44 scenari superati al livello indicato e 56 parziali. La checklist conta 40 attività completate e verificate su 114 (35,1%). Il criterio finale 72 resta bloccato.
