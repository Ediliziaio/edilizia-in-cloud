# Demo Azienda 2 · copia del 13 dicembre 2026

[Esiti delle esecuzioni](evidenze-copia.txt) · [Matrice](matrice.csv) · [Limiti per gruppo di scenari](COLLAUDO-DEMO2.md)

## Perimetro

Il controllo automatico ha rifiutato l'esportazione degli schemi completi per il rischio di includere dati sensibili o di altre aziende. L'estrazione in sola lettura filtra Demo Azienda 2 e seleziona i campi operativi di 21 tabelle. Gli identificativi sono pseudonimizzati. Le anagrafiche descrittive e gli utenti sono sintetici. Sono esclusi credenziali, allegati, XML originali e contatti. La seconda azienda è fittizia e serve per la prova dei permessi.

31.603 righe, incluse 18.320 movimentazioni, 4.294 rapportini, 263 DDT, 1.040 intestazioni di fatture, 39 rendiconti e 186 righe. Le 328 commesse comprendono 73 eliminate logicamente. Dopo la prima estrazione è stato acquisito anche il campo di eliminazione, verificando la stessa sequenza di identificativi. Le letture sono paginate e i conteggi sono stati verificati agli estremi. Modifiche concorrenti a parità di conteggio potrebbero sfuggire. Il database ricostruito usa il sottoinsieme storico locale di 173 tabelle con i prerequisiti del progetto, incluso il vincolo aggiornato per le righe in SAL. La copia non equivale a un backup di produzione.

## Prove sulla copia

- PostgreSQL 17 senza rete esterna. Ripristino su due database vuoti degli archivi precedenti e successivi alle 14 migrazioni. Confronto di tutte le colonne preesistenti nelle 21 tabelle, inclusi null e JSON. Impronte identiche. Verificate 58 relazioni tra campi estratti, esclusi i riferimenti interni ai JSON. Verificati anche rollback, seconda applicazione e assenza di prelievi retroattivi.
- 874 saldi su 161 commesse. 27 non negativi, 834 sospesi a corpo e 5 sospesi in mq. Su 8 commesse risultano 32 pezzi usati senza consegna abbinata nel calcolo. Nessuna quantità negativa o riserva oltre il fisico fra i 69 articoli di deposito. Le anomalie di cantiere richiedono riscontro su consegne, origini e unità. Nessuna correzione storica eseguita. La presenza di una voce a corpo da sola non dimostra un errore.
- Chiusura commessa aggiornata per dare priorità alle uscite scoperte e rendere consultabili tutte le righe. Verificata con 20 saldi sintetici in WebKit 375 e Chromium 360 e 1280 pixel. Prova separata dei permessi SQL su una commessa importata con amministratore, lettore e utente esterno sintetici.
- Bimestre simulato nella stessa istanza dopo il salvataggio degli archivi. Sei ordini, 178 DDT, 278 XML sintetici, 113 rapportini. Consegnati 1.943 m, utilizzati 1.717 m, residui 226 m. Provata la doppia conferma HTTP, la ricezione di 100 con consumo 30 e residuo 70, fattura successiva e ripresa del lotto interrotto. Il test di fusione riproduce la perdita di valore da 80 a 60 euro sulla versione precedente ripristinata. Sullo schema migrato la fusione con prezzi diversi viene respinta.
- 383 test mirati superati in 29 file. Lint e verifica dei tipi sui due file applicativi modificati riusciti. Build locale Rolldown riuscita con 11.838 moduli e avvisi sui pacchetti e Sentry. Nessuna nuova misurazione di prestazioni su scala aziendale.

## Ripetibilità e rilascio

Gli archivi prima.dump e dopo.dump sono nella cartella indicata da corrente sotto ~/Library/Caches/EdiliziaInCloud/erp-demo2-1312-43989ecd9. Contengono dati operativi riservati e restano fuori dal repository. La cache locale può essere rimossa dal sistema. La verifica indipendente richiede Docker e l'immagine PostgreSQL già disponibile. Per la ricostruzione servono anche le basi storiche locali e PostgREST.

```sh
python3 -B scripts/magazzino-integrato/verifica_demo2.py
python3 -B scripts/magazzino-integrato/laboratorio_docker.py --demo2 --bimestre --http
node scripts/magazzino-integrato/prova_prelievo_browser.mjs
```

33 scenari superati nel perimetro registrato, 66 parziali, 100 bloccato. Le prove mirate coprono parti dei flussi. Mancano ancora il portale completo collegato allo schema aggiornato con sessioni di collaudo, la verifica delle automazioni esterne e i percorsi indicati nella matrice. I risultati sui singoli componenti non certificano la sequenza completa. Nessun rilascio su main o intervento sul database condiviso.
