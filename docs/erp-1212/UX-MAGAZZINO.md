# Magazzino e fabbisogno materiali · 13 dicembre 2026

Collaudo locale su Demo Azienda 2 S.r.l. con sessione autenticata, in sola lettura. Nessuna modifica alle giacenze o ai documenti. Le quantità seguenti contano righe, anche quando lo stesso prodotto ricorre in più commesse.

## Decisioni operative

- Il riepilogo del magazzino distingue valore, articoli, scorte, arrivi e anomalie documentali. Le righe di bolla si espandono su richiesta. Il codice compare sotto l’articolo se la colonna è nascosta. Le preferenze esistenti restano valide e possono comportare scorrimento orizzontale.
- Nel fabbisogno, «Da ordinare» include i ritardi e le righe senza data. Le verifiche sono separate. Le righe con residuo già in stato ordinato o con unità discordanti richiedono un controllo. Questa classificazione riguarda le priorità della pagina. Non risolve le anomalie di origine e non modifica i documenti.
- La selezione di gruppo include solo le righe mostrate e selezionabili. Ogni blocco aggiunge fino a 25 righe su desktop o 12 su telefono. I filtri azzerano la selezione. Restano i vincoli sui permessi e sulle bozze con dati incompleti.

## Evidenze

- A 390 e 1.400 pixel CSS, larghezza documento e larghezza visibile coincidevano in entrambe le pagine. Prova con emulazione nel browser. In Magazzino risultavano 53 articoli a stock, 6 senza costo e 1 sotto scorta.
- Passaggio diretto da Magazzino al Fabbisogno. Prima della correzione della classificazione, 174 righe da ordinare e 949 da verificare. Dopo la correzione, 144 da ordinare (14 in ritardo, 130 senza data) e 979 da verificare. Totale invariato di 1.123.
- Ricerca «Cucina completa» sulla commessa ORD-2026-001. Una verifica del residuo e zero righe da ordinare. Azzerando i filtri ricompaiono tutte le 1.123 righe.
- Vitest, 197 test superati in 22 file. Aggiungendo ufficioLingua.test.ts, 249 su 255. Entrambi i gruppi Magazzino e acquisti superati dopo 32 aggiunte per lingua. Rimangono sei gruppi con traduzioni mancanti in Commesse, Fatture e contabilità, Impostazioni. Nessuna soglia modificata. Dopo le rifiniture del singolare e del caricamento rieseguiti i 10 test di fabbisognoOrdina.test.tsx, tutti superati.

Questi controlli riguardano la vista operativa. Non certificano le 100 simulazioni ERP, il funzionamento su dispositivi fisici o il rilascio.
