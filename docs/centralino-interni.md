# Interni vocali del centralino

In Centralino → Interni ogni operatore registra il proprio recapito internazionale, anche in pausa. Attiva la disponibilità solo per ricevere passaggi. La presenza viene rinnovata ogni minuto nell’area azienda. Dopo tre minuti senza segnale l’operatore viene escluso. Una scheda aperta non riattiva una pausa.

In Configura interni e orari scegli il primo disponibile, seleziona il gruppo e assegna eventuali codici vocali da 2 a 5 cifre senza zero iniziale. La rotazione privilegia chi non riceve un passaggio da più tempo. La priorità segue l’ordine impostato saltando gli indisponibili prima dello squillo. Salva, sincronizza, pubblica e verifica il collegamento della linea. Ripeti dopo un cambio di numero. Il numero fisso deve appartenere a un operatore presente.

Prova interno simula con le presenze visibili, senza verificare la linea. La scelta definitiva avviene sul server. L’assistente chiede conferma del codice a voce. Un interno espressamente richiesto non viene sostituito. Se il passaggio fallisce l’assistente propone il richiamo. Chiama avvia una nuova telefonata esterna con conferma. Non sono previsti tasti DTMF, trasferimento manuale di chiamate in corso o squilli a cascata.

## Rilascio

Eseguire i test centralino e Fish con Vitest e node --test scripts/fish-centralino/routing-db.test.mjs. Applicare la migrazione 20291213235800 prima del rilascio Edge e frontend. Verificare che fish_route_operator sia eseguibile solo dal backend tra i ruoli API e centralino_battito dal personale autenticato sulla propria presenza. Nessuna modifica alle linee. In caso di regressione ripristinare insieme client e funzioni Edge precedenti, lasciando le due nuove funzioni SQL inutilizzate. Conservare lo storico dei passaggi.
