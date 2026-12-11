# Esito di build e prove sul commit depositato

Il documento 02 del fascicolo chiede l'esito di build e test eseguiti sul
commit definitivo, con la data. Questo è quell'esito.

## Che cosa è stato provato

| | |
|---|---|
| Versione | **2026.1.0** |
| Commit | `0d3b7051bf7d68957c08d69e3070cca32c6168f1` |
| Etichetta Git | `deposito-2026.1.0` |
| Data e ora dell'esecuzione | **9 dicembre 2026, dalle 09:29 alle 09:38** |
| Macchina | postazione dell'autore (macOS, Node 22, Bun) |

Le prove sono state eseguite sullo **stesso commit** da cui è prodotto
l'archivio depositato, non su una copia della cartella di lavoro.

## Esito

| Prova | Comando | Esito |
|---|---|---|
| Controllo dei tipi | `npm run typecheck:ci` | **0 errori** (soglia 0) |
| Compilazione di produzione | `npm run build:fast` | **riuscita** — bundle, service worker e precache generati |
| Prove critiche | `npm run test:critical` | **tutte superate**, catena completa, codice di uscita 0 |

La catena `test:critical` non è una sola esecuzione: dopo la prima passa alle
fatture importate, alle automazioni, agli agenti, alla stabilità di
piattaforma, alla fatturazione e ai render. Il codice di uscita 0 vale per
**tutta** la catena: se una qualsiasi delle suite fosse fallita, la catena si
sarebbe fermata lì. L'ultimo blocco, quello dei render, ha riportato
**51 file di prova e 413 asserzioni superate**, seguito dal controllo dei
rimborsi dei crediti render.

## Gli stessi controlli, sul server

Gli stessi controlli girano sull'infrastruttura di integrazione continua a ogni
modifica, e sono **obbligatori** per poter scrivere sul ramo principale: nove
controlli, fra cui la ricostruzione completa del database da zero, il controllo
dei tipi, l'assenza di nuovi errori di stile e le prove critiche. Il commit
depositato è il risultato di due richieste di modifica che li hanno superati
tutti il 9 dicembre 2026.

## Come si ripetono

Dall'archivio depositato, dopo aver installato le dipendenze:

```bash
bun install
npm run typecheck:ci
npm run build:fast
npm run test:critical
```

Le dipendenze **non sono nell'archivio** (`git archive` prende solo i file
versionati): si ricavano da `package.json` e dal file di lock, entrambi
presenti. È la prassi corretta — un archivio con `node_modules` dentro peserebbe
qualche giga e conterrebbe codice di terzi che non è oggetto del conferimento.
