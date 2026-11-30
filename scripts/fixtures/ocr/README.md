# Banco OCR sintetico

Documenti NON fiscali, senza dati di clienti. Generati con `node scripts/fixtures/ocr/genera.mjs`.
`manifest.json` contiene numero, data, righe, quantità, unità e totali attesi.

- DDT di due pagine: quattro righe, quantità 1000 / 12,5 / 0,75 / 2; i valori nella descrizione (25kg,12pezzi) non devono sostituire le quantità.
- CMR: 1250,50kg e3colli, senza prezzi; non trasformare i colli in pezzi.
- ODA: sconto10%, imponibile250, IVA55, totale305.
- Fattura: quantità12,5, prezzo netto18, trasporto25; imponibile250, IVA55, totale305.
- Foto inclinata: solo pagina1 del DDT, due righe visibili. La seconda pagina NON è stata fornita: la lettura deve segnalare la continuazione mancante senza inventare altre righe.

La fotografia è rasterizzata a1800px con Poppler e ruotata di3gradi con Sharp.
I test automatici dei gestori simulano il provider e verificano la logica del gestionale.
Una prova AI reale va registrata separatamente con modello, durata e confronto campo-per-campo: il successo HTTP e la confidenza del modello non misurano l’accuratezza.
