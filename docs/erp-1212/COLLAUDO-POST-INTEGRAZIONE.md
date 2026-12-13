# Magazzino e fabbisogno · verifica del 13 dicembre 2026

Il ramo locale integra main fino a 77ed932fe. La [matrice](matrice.csv) registra 50 scenari superati al livello indicato e 50 parziali. La [checklist](checklist.csv) resta a 40 attività verificate su 114 (35,1%), con il criterio di accettazione 72 bloccato. [Estratti dei risultati](evidenze-post-integrazione.txt).

## Cause e correzioni

- Due migrazioni diverse usavano la versione 20291213150000. Il primo tentativo sul bimestre si è interrotto nella selezione dei file. Conservata la versione di main per i progetti interni, spostata la configurazione campo locale a 20291213150100 e aggiornati i riferimenti. Una nuova prova automatica cerca versioni duplicate in tutta la cartella. Mantenute le voci di entrambi i rami negli otto dizionari.
- Il simulatore per più commesse cercava solo depositi senza cantiere e si fermava oltre 100 articoli. Ora legge per pagine, separa i cantieri esterni ed esclude quelli di destinazione. Scorte minime preservate. Codici interni discordanti, unità incompatibili e voci a corpo non vengono sommati. Un articolo senza codice richiede ancora verifica dell'identità da parte dell'operatore.
- Nel confronto con altri cantieri resta visibile la quantità da coprire prima del trasferimento. La simulazione assume trasferibile la disponibilità oltre la scorta minima del sito selezionato. L'utente deve verificare che sia effettivamente cedibile, inclusi i lavori futuri. Non vengono creati ordini, prenotazioni o movimenti.
- Il test di accesso all'ultima voce del listino superava il limite di 5 secondi sotto carico. Ora verifica anche che la voce sia inizialmente assente e che la selezione riesca. Cerca la casella nella riga interessata senza calcolare il nome accessibile di tutte le altre. Limite di tempo invariato.

## Verifiche

Sulla [copia pseudonimizzata](COPIA-DEMO2.md) sono state importate e ricontate 31.603 righe. Le 15 migrazioni ERP hanno superato applicazione, rollback e riapplicazione su PostgreSQL 17 con lo schema parziale ricostruito. Ripristino su database vuoto con 22 impronte invariate. Nessuna modifica remota. Gli archivi originali sono rimasti intatti.

Il bimestre sintetico su sei cantieri include sei ordini, 178 DDT, 278 XML, 169 valorizzazioni per 16.522 euro e 113 rapportini. Consegnati 1.943 m, utilizzati 1.717 m, residui 226 m. A parte, confermata la sequenza 100/30/70 con fattura successiva e una sola valorizzazione da 1.000 euro. Le anomalie storiche della copia rimangono separate dai risultati sintetici. Su 874 saldi sono sospesi 839 e negativi 8. Servono riscontri su unità e provenienza.

| Casi | Livello e risultato |
| --- | --- |
| 7, 10, 12 | Fattura predisposta in SQL, richieste HTTP autenticate. 50 pezzi e trasporto. Nessun movimento prima della conferma. Due preparazioni riusano il documento e due conferme simultanee producono un carico. Conferma del listino ripetuta, un articolo con fornitore e prezzo 10. |
| 9 | Fattura sintetica anticipata, ricezione contro ordine e DDT separato tardivo. Entrambi gli abbinamenti ripetuti. Una quota per documento e un solo carico da 4 m. |
| 39 | Stessa tipologia di fattura destinata al cantiere, una voce operativa da 50 a 10 e nessun passaggio in deposito. |
| 70 | Componente reale con fabbisogno sintetico e giacenze lette via PostgREST dopo login GoTrue. Con 100 richiesti, 20 ordinati, 40 centrali e 30 esterni, mancano 40 adesso e 10 dopo l'eventuale trasferimento. WebKit 375 e Chromium 360 e 1280. Verificata anche l'assenza di scorrimento orizzontale del dialogo. Saldi e numero di movimenti invariati. |

I test HTTP del magazzino eseguiti con account locali temporanei hanno dato 18 esiti positivi. Due scarichi simultanei incompatibili danno una risposta 200 e una 400. Il registro contiene uno scarico e il carico di ripristino. Rifiutati zero, valore negativo e null. La prova separata di unicità delle versioni è passata.

Nella prima esecuzione estesa durante le modifiche due prove della selezione deposito non hanno trovato il controllo. Nella seconda il test del listino è scaduto. Dopo la correzione, 2.639 test superati in 196 file. Le prove più piccole sovrapposte non si sommano. Il simulatore DOM segnala navigazioni non implementate. ESLint sui file TypeScript modificati e verifica mirata dei tipi su sette file. Build locale con destinazione demo2.invalid riuscita, inclusa la PWA. Restano avvisi sulle importazioni miste. Nessun confronto prestazionale a parità di carico.

## Riproduzione

Richiede le immagini locali e gli archivi indicati in [Portale](PORTALE-DEMO2.md). Usare una build con origine demo2.invalid, senza collegamenti ai servizi reali. EIC_DIST_CLONE indica la cartella della build di collaudo. Il database viene eliminato alla fine di ogni prova.

```sh
python3 -Bu scripts/magazzino-integrato/portale_demo2.py --scarichi
python3 -Bu scripts/magazzino-integrato/portale_demo2.py --fatture
python3 -Bu scripts/magazzino-integrato/portale_demo2.py --scorte
python3 -Bu scripts/magazzino-integrato/portale_demo2.py
node_modules/.bin/vitest run --maxWorkers=4 warehouse fabbisogno scortaCondivisa configurazioneCampoSql acquistiAMano ufficioLingua pianoAcquistiComputo ordinaDalFabbisogno rapportin rendicont listino fatturaRicezione
node_modules/.bin/vitest run src/test/logic/versioniMigrazioniErp.test.ts
```

Per ripetere il bimestre usare laboratorio_docker.py --demo2 --bimestre --http su una copia temporanea della cartella di lavoro di demo2_snapshot, perché il laboratorio rigenera gli archivi.

## Condizioni aperte

Accesso Chromium al portale compilato riuscito. Il laboratorio non include tutte le relazioni di campo_acquisti (400 simulato), i moduli accessori (404), i permessi di piattaforma (403) e le automazioni esterne. Verificato il solo conteggio protetto della pratica quando il dettaglio manca. L'intero ciclo dall'importazione XML alla rendicontazione in browser richiede un ambiente completo. Restano anche test su rettifiche economiche, riparto, attrezzature, extra, ordini dal calendario e controlli trasversali elencati nella matrice. Nessun rilascio o intervento sui dati storici. Per tornare allo stato precedente usare la revisione 36a6f0a7e in un ambiente separato. Nessuna migrazione remota da annullare.
