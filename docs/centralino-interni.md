# Interni vocali del centralino

In Centralino → Interni ogni operatore registra il proprio recapito internazionale, anche in pausa. Attiva la disponibilità solo per ricevere passaggi. La presenza viene rinnovata ogni minuto nell’area azienda. Dopo tre minuti senza segnale l’operatore viene escluso. Una scheda aperta non riattiva una pausa.

In Configura interni e orari scegli il primo disponibile, seleziona il gruppo e assegna eventuali codici vocali da 2 a 5 cifre senza zero iniziale. La rotazione privilegia chi non riceve un passaggio da più tempo. La priorità segue l’ordine impostato saltando gli indisponibili prima dello squillo. Salva, sincronizza, pubblica e verifica il collegamento della linea. Ripeti dopo un cambio di numero. Il numero fisso deve appartenere a un operatore presente.

Prova interno simula con le presenze visibili, senza verificare la linea. La scelta definitiva avviene sul server. L’assistente chiede conferma del codice a voce. Un interno espressamente richiesto non viene sostituito. Se il passaggio fallisce l’assistente propone il richiamo. Chiama avvia una nuova telefonata esterna con conferma. Non sono previsti tasti DTMF, trasferimento manuale di chiamate in corso o squilli a cascata.

## Rilascio

Eseguire i test centralino e Fish con Vitest e node --test scripts/fish-centralino/routing-db.test.mjs. Applicare la migrazione 20291213235800 prima del rilascio Edge e frontend. Verificare che fish_route_operator sia eseguibile solo dal backend tra i ruoli API e centralino_battito dal personale autenticato sulla propria presenza. Nessuna modifica alle linee. In caso di regressione ripristinare insieme client e funzioni Edge precedenti, lasciando le due nuove funzioni SQL inutilizzate. Conservare lo storico dei passaggi.

## Regole facoltative del reparto

Con Ricorda le pratiche attivo, la precedenza al responsabile usa solo il ticket concordato del cliente verificato. Il server ricontrolla azienda, cliente, stato, appartenenza al reparto, orario, reperibilità e destinazione pubblicata. Se il responsabile è indisponibile resta l’ordine ordinario. La richiesta di un interno specifico prevale.

Prova un secondo collega si applica al passaggio generico di reparto. Il primo operatore deve segnare Persa, l’assistente deve tornare in conversazione e chiedere «Vuole che provi con un altro collega?» e la risposta finale del chiamante deve essere positiva. Tutto entro due minuti dalla prima assegnazione. Si tenta al massimo un altro recapito nella stessa sessione. In assenza di conferma si propone il richiamo. Il semplice silenzio della linea non autorizza il secondo tentativo.

Il monitor conta le prenotazioni ancora aperte negli ultimi due minuti e le conversazioni dichiarate dagli operatori. Non misura la coda audio del gestore. La rubrica usa le presenze visibili e non può prevedere in anticipo il ticket concordato.

## Compatibilità e verifica

Il telefono WebRTC espone la sospensione. Il trasferimento Telnyx richiede la correlazione autorizzata tra sessione, utente e call_control_id della tratta da trasferire. Il webhook di ingresso verso SIP non dimostra tale associazione per il telefono web. Non inoltrare identificatori arbitrari forniti dal browser. Riferimento https://developers.telnyx.com/api-reference/call-commands/transfer-call

Applicare 20291214001000 prima del backend e del client. Lasciare entrambi gli interruttori spenti finché non è disponibile una linea di collaudo autorizzata. Verificare su linea dedicata ritorno al bot, trascrizione, secondo squillo e proposta di richiamo. Per il rollback disattivare le opzioni, risincronizzare gli assistenti interessati, ripristinare il codice precedente e la definizione di fish_route_operator di 20291213235800 con CREATE OR REPLACE. Conservare le schede.

## Verifica locale della modifica

| Controllo | Prima | Dopo |
| --- | --- | --- |
| Test Vitest mirati superati | 317 | 322 |
| Errori TypeScript nel perimetro verificato | 0 | 0 |
| Test SQL PGlite | superato | superato con nuove verifiche |
| File rimossi | — | 0 |

ESLint sui file frontend modificati ha riportato 22 avvisi e zero errori. La prova locale della rubrica con dati di test su Chromium e WebKit a 375, 768 e 1366 px non ha rilevato scorrimento orizzontale. Non sono stati misurati il bundle di produzione, gli avvisi di build, Lighthouse o le vulnerabilità npm per questa revisione. Nessuna chiamata reale eseguita.
