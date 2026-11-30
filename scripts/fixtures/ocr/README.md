# Banco OCR sintetico

Documenti NON fiscali, senza dati di clienti. Generati con `node scripts/fixtures/ocr/genera.mjs`.
`manifest.json` contiene numero, data, righe, quantità, unità e totali attesi.

- DDT di due pagine: quattro righe, quantità 1000 / 12,5 / 0,75 / 2; i valori nella descrizione (25 kg, 12 pezzi) non devono sostituire le quantità.
- CMR: 1.250,50 kg e 3 colli, senza prezzi; non trasformare i colli in pezzi.
- ODA: sconto 10%, imponibile 250, IVA 55, totale 305.
- Fattura: quantità 12,5, prezzo netto 18, trasporto 25; imponibile 250, IVA 55, totale 305.
- Foto inclinata: solo pagina 1 del DDT, due righe visibili. La seconda pagina NON è stata fornita: la lettura deve segnalare la continuazione mancante senza inventare altre righe.

La fotografia è rasterizzata a 1800 px con Poppler e ruotata di 3 gradi con Sharp.
I test automatici dei gestori simulano il provider e verificano la logica del gestionale.
Una prova AI reale va registrata separatamente con modello, durata e confronto campo-per-campo: il successo HTTP e la confidenza del modello non misurano l’accuratezza.
