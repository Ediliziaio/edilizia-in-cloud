# Silvio: computo nella chat principale — collaudo locale

Preparazione nella chat principale: conversazione, tabella delle lavorazioni, revisione e salvataggio. Il documento compare in Preventivi/Computi ed è modificabile nell’editor. Nessun popup necessario o navigazione automatica dopo il salvataggio.

## Prova reale

Provider AI configurato, dati inventati: 2 finestre × 300 €, 1 portafinestra × 350 €. Una richiesta successiva aggiunge 30 m² di tinteggiatura × 8 €/m². Due salvataggi sullo stesso documento 856739e9-5646-4213-b597-bcc5067289be: revisione finale 2, tre lavorazioni. Verifica indipendente SQL locale: 600 + 350 + 240 = 1.190 € imponibili.

Verificati ripresa dopo ricaricamento senza nuova richiesta AI, nuova chat con conservazione della precedente, comparsa nell’elenco e apertura dall’elenco con prezzi modificabili. IVA e dati cliente restano da completare nell’editor: l’imponibile non è il totale cliente definitivo.

## Correzioni emerse dalle prove

- Tabella inline compressa dal layout flex fino a 2 px: ripristinata altezza naturale e scorrimento orizzontale interno.
- Prezzo “8 euro/mq” interpretato come budget complessivo: corretto riconoscimento delle tariffe unitarie, mantenendo i budget autentici.
- Gestiti stesso ID, revisioni concorrenti, risposta di salvataggio persa, memoria serializzata e testo non accettato conservato.

## Controlli

Suite finale dedicata: 200 test superati, zero fallimenti. Lint delle otto sorgenti interessate: zero errori e avvisi. TypeScript mirato: superato senza errori (221 file espliciti e dipendenze). Corretti anche i tipi nei mock e le opzioni delle query in tre test Economia preesistenti; regressioni rieseguite. Compilazione e flusso reale verificati con Vite; build completa non rieseguita per questa modifica.

Solo localhost e database QA locale; nessun push o deployment preview. Conversazione e indice dei preventivi in chat conservati nel browser locale. Salvataggio nativo intercettato dal database QA durante il collaudo. Layout desktop verificato; collaudo mobile completo non dichiarato.
