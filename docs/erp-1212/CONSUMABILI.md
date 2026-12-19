# Consumabili condivisi e rapportini · 13 dicembre 2026

## Come provarli

In Acquisti → Fabbisogno, selezionare le righe aperte dello stesso consumabile in più commesse e scegliere **Simula ripartizione**. Serve il permesso di vedere il magazzino e selezionare le righe. Scegliere esplicitamente la scorta del deposito. A parità di nome, controllare il codice e le specifiche. La proposta è in sola lettura. Le quantità diventano effettive soltanto con le operazioni di prenotazione e prelievo esistenti.

| Quantità in pezzi | Cantiere A | Cantiere B |
|---|---:|---:|
| Fabbisogno residuo | 60 | 50 |
| Prelevabile se A precede B | 60 | 30 |
| Da coprire | 0 | 20 |
| Prelevabile se B precede A | 40 | 50 |
| Da coprire | 20 | 0 |

Il deposito ha 100 connettori disponibili dopo le riserve e un minimo di 10. In entrambi i casi sono distribuibili 90 pezzi. Con un deposito già sotto soglia, il reintegro è separato dal fabbisogno delle commesse e conteggiato una sola volta.

Nel rapportino di cantiere, dopo le ore, scegliere **Avanti**, cercare il materiale oppure usare **Altro materiale…** e **Aggiungi**. Inserire quantità, unità e provenienza. Il caso verificato con 15 tubi PVC acquistati direttamente mantiene l'origine nella riga trasmessa anche senza listino o ordine. L'invio da solo non attesta un carico né un prezzo. Per la consegna successiva vedere DIRETTE-DEMO2.md.

## Errori riprodotti e correzioni

- Due fabbisogni da 50, bozza da 40 sul primo, 50 in deposito. Il piano assorbiva la disponibilità anche sulla quota in bozza. Ora assegna 10 e 40, lasciando 10 scoperti.
- Su 100 previsti, 70 assegnati e 20 ordinati, il piano poteva perdere la parte prelevata. La quota di fornitura comprende riservato e prelevato. Verificate le 71 ripartizioni intere da 0 a 70 prelevati. Restano 10 da ordinare.
- La pagina considera la stessa quota al netto di ordini e bozze. Un saldo già ridotto della quota non viene ridotto una seconda volta. Il piano e il fabbisogno vengono ricaricati dopo variazioni degli acquisti, operazioni di magazzino e notifiche di rapportino pertinenti.

## Limiti del collaudo

Simulazione aritmetica di 60 giorni e sei cantieri con reintegro giornaliero ipotetico. Le azioni della finestra sono provate con dati simulati. Il calcolo considera le sole righe selezionate e un deposito condiviso attivo alla volta. Non impegna il deposito, non crea ordini e non modifica il contratto. Gli arrivi generici, gli altri depositi e le date effettive di consegna richiedono verifica prima dell'acquisto. La scelta per nome e specifiche non prova identità tecnica. Non usare per beni su misura. Rimane il collaudo completo su portale autenticato. Nessuna modifica ai dati delle aziende.

## Verifiche locali

I due test di regressione del piano fallivano prima della correzione, poi 36 su 36 superati. Il primo gruppo esteso ha avuto un timeout di 5 secondi nella migrazione delle ore storiche. Superato nella ripetizione isolata e nel gruppo finale con 30 secondi per test. Nessuna modifica alle asserzioni di quel controllo.

    node_modules/.bin/vitest run --maxWorkers=2 --testTimeout=30000 --hookTimeout=60000 fabbisogno pianoAcquisti materialProcurement rapportini campoRapportinoMaterials scortaCondivisa saldiCantiere magazzinoP0 riservaMaterialiOperazioneSql

ESLint superato sui 13 file sorgente e test. Controllo TypeScript globale interrotto per carico della macchina, diagnostica mirata superata sui 13 file dopo annotazione esplicita di una riga di test. Ripetuti anche i 13 test del file corretto. La build completa e la verifica della revisione integrata con main restano aperte. Gli esiti locali non chiudono automaticamente gli scenari della matrice.

~~~text

 RUN  v4.1.12

{"benchmark":"computo-fabbisogno","voci":2000,"esecuzioni":5,"ms":[657.19,203.01,211.28,135.14,229.35],"mediana_ms":211.28,"ai_chiamate":0}

 Test Files  48 passed (48)
      Tests  1028 passed (1028)
   Start at  12:55:13
   Duration  336.02s (transform 49.22s, setup 13.81s, import 275.06s, tests 213.01s, environment 121.49s)

File verificati 13

 RUN  v4.1.12


 Test Files  1 passed (1)
      Tests  13 passed (13)
   Start at  13:00:21
   Duration  6.13s (transform 1.24s, setup 328ms, import 1.71s, tests 47ms, environment 2.15s)

~~~
