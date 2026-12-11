# Unità immobiliari: prezzi e navigazione — 11 dicembre 2026

## Riscontro dei video e dell'Excel

Confrontati i video del 2 e 7 dicembre con il gestionale corrente e il business plan originale Via Callimaco (revisione 10 novembre). L'Excel contiene 7 appartamenti, 16 posti auto e 3 posti moto: 26 unità, listino netto totale 2.496.000 €. Prezzi effettivi e pagamenti nell'Excel sono vuoti. Nessuna riscrittura dei dati Urban Vision.

Ordine naturale delle unità, riordino manuale e scelta colonne erano già presenti. L'ordine personale delle commesse di Urban Vision non è stato modificato. Il banner offline nel video non prova la causa del blocco di scorrimento.

## Correzioni

- Listino e prezzo di vendita modificabili direttamente nella tabella, con salvataggio esplicito, annullamento e gestione degli errori. Il prezzo reale assente resta vuoto; lo zero resta distinto. Nessun movimento generato dalla modifica del prezzo.
- Centesimi visibili nella tabella e nel dettaglio dei pagamenti. Prenotazione senza prezzo effettivo identificata come listino nella testata.
- Totale del residuo coerente con le righe, comprese le prenotate; etichetta «Residuo sul prezzo» distinta dai crediti delle vendite confermate.
- Vista preferita conservata per utente e azienda; i collegamenti espliciti prevalgono sulla preferenza.
- Comandi della tabella a capo sulle larghezze tablet, senza pulsanti tagliati.
- Collegamenti dal riepilogo a unità, costi registrati e piano economico, rispettando i permessi.
- Controllo database per impedire che il prezzo scenda sotto la quota già pagata. Considera permute, varianti accettate e storni, e serializza la modifica con gli incassi concorrenti. Nessuna modifica alle autorizzazioni delle RPC o ai dati storici.

## Collaudo in Demo Azienda 2

Commessa dedicata `DEMO2-0043`, «[COLLAUDO 11-12] Prezzi unità e scorrimento tablet», creata dall'interfaccia locale con 26 unità e 904 m². È un caso fittizio, non una vendita o un trasferimento bancario reale.

Appartamento 1 (`DEMO2-0044`):

| Verifica | Esito osservato |
| --- | --- |
| Listino modificato e ricaricato | 375.500,25 € |
| Prezzo trattato distinto, poi rogito | 350.250,50 € |
| Prezzo assente prima dell'inserimento | Trattino, nessun incasso |
| Acconto simulato | 25.000 € quota prezzo, 27.500 € cassa |
| Prezzo ridotto a 24.000 € dopo acconto | Rifiutato dal database; bozza conservata |
| Residuo dopo acconto | 325.250,50 €, uguale nel totale della tabella |
| Saldo al rogito simulato | 325.250,50 € quota prezzo, 357.775,55 € cassa |
| Stato finale | Rogitata, residuo zero |
| Movimenti finali | 2, con 2 riferimenti distinti alla prima nota |
| Totale quota prezzo / cassa | 350.250,50 € / 385.275,55 € |

Nessuna fattura emessa, invio SDI o operazione bancaria. I dati fittizi rimangono nella commessa di collaudo.

Verificati ordine 1/2/10 dei posti auto, passaggio fra le due pagine senza perdita delle 26 unità, persistenza della vista tabella e collegamenti del riepilogo ai dettagli. Verificato scorrimento verticale a larghezze effettive 959–1200 CSS px, anche dopo apertura/chiusura delle finestre. Safari su iPad fisico e scenario offline non sono stati collaudati: il blocco del video non si è riprodotto nel browser locale.

Con il ruolo autenticato dell'amministratore Demo, lettura RPC consentita per Demo e zero unità Urban Vision visibili tramite RLS. Nessun ampliamento dei permessi.

## Test automatici e rilascio

- Suite UI/logica unità, commesse generali, incassi e ordinamento; aggiunte regressioni per prezzi, errori, totale residuo, preferenza e collegamenti.
- 11 verifiche PostgreSQL isolate, compreso incasso concorrente e idempotenza della migrazione; inserite nella CI.
- ESLint sui file modificati: nessun errore; avviso preesistente sull'export del comparatore in TabellaUnita.
- La prima build locale ha incontrato il timeout del processo Tailwind (120 secondi), non un errore del codice modificato. Esito definitivo della build e della CI riportato nel rilascio.

Migrazione `20290901640000_unita_prezzo_copre_pagamenti` già applicata e allineata al registro database. Il frontend richiede il rilascio su main.

## Ripristino

Frontend: revert del commit tramite normale pipeline. Database: solo in caso di regressione comprovata, nuova migrazione che rimuova il trigger e la funzione privata; non modificare migrazioni già applicate. Il rollback non richiede riscritture di dati.
