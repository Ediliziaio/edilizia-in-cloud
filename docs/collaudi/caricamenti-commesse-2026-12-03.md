# Caricamenti Commesse e CRM — 3 dicembre 2026

La segnalazione riguarda attese di 10–15 secondi dal 2 dicembre verso mezzogiorno. L’utente ha autorizzato indagine, correzioni, test e pubblicazione su main. Questo documento fotografa il candidato completo prima della pubblicazione; il verbale finale allegato al recupero riporta lo SHA effettivamente online e le misure successive al deploy.

## Problema dimostrato

Con un normale utente Demo Azienda S.r.l., Chromium desktop 1440×1000 e due refresh per pagina, l’elenco Commesse compare dopo 3,92/3,97 secondi. Il riepilogo termina l’attesa dopo 12,31/12,35 secondi con HTTP 500: `commesse_quadro_pagamenti` supera lo statement timeout di 8 secondi. Le letture dirette impiegano 127 ms per un ordine, 4.363 ms per dieci e falliscono dopo 8.073 ms per cento.

Il riepilogo «Da pagare» richiedeva l’intero quadro finanziario di ogni commessa, inclusi rate cliente, crediti a misura e incassi delle unità immobiliari. Il lettore delle unità ricostruiva inoltre i crediti di tutta l’azienda e filtrava la commessa soltanto dopo. I log PostgreSQL del timeout mostrano questa catena e i controlli fiscali/commerciali ripetuti. Una prima correzione del perimetro migliora dieci ordini a 1.198 ms ma non chiude il timeout reale sui cento: è quindi necessario rimuovere i dati cliente dalla lettura dei soli costi.

Nella stessa sessione le Opportunità stabilizzano il contenuto in 1,17–1,65 secondi e i Contatti mostrano 25 righe dopo 0,87–1,15 secondi. Il medesimo timeout attuale non è riprodotto su queste due pagine. I log storici confermano però errori anche sui Contatti a mezzogiorno: fra le 12:00 e le 13:00 italiane, 14 risposte 5xx su 98 richieste e p95 del tempo all’origine 8.063 ms. Fra le 14:00 e le 15:00, `orders_visibili` conta 70 risposte 5xx su 727 richieste e p95 all’origine 8.107 ms. Sono aggregati di richieste, non durate delle schermate né conteggi di utenti.

La cronologia documenta le correzioni precedenti: PR294 sui controlli commerciali per riga (commit del 2 dicembre alle 15:50), PR298 sulla cancellazione della cache a ogni refresh (20:27), PR302 sulle 213 chiamate individuali dei costi (20:45). Sono presenti nel codice esaminato. Le statistiche cumulative PostgreSQL iniziano il 20 novembre e non rappresentano da sole l’incidente. La query batch non mostra tempo JIT registrato; il primo campione non rileva attese di lock.

## Correzione finale

La migrazione `20290807101500_incassi_unita_rate_per_commessa.sql` limita alla commessa richiesta le proiezioni di incassi e rate. È già stata applicata, con storico e ACL verificati, dopo la CI del primo candidato. Le formule restano identiche; i movimenti delle fatture condivise restano completi prima dell’attribuzione delle quote. Le quattro proiezioni interne non sono eseguibili dai client; l’unico ingresso consentito verifica identità, blocco, azienda, membership, permessi, ufficio e visibilità commerciale.

La successiva `20290807102500_commesse_solo_costi_da_pagare.sql` introduce `commesse_costi_da_pagare(p_company,p_ids)`. Il gancio del riepilogo continua a lavorare in blocchi da 100 e a usare la medesima normalizzazione e somma delle uscite. Il nuovo lettore conserva il codice delle uscite del quadro e i rami legacy e RLS, eliminando i CTE e le sezioni cliente non richiesti. Non modifica importi, movimenti, rate, policy o configurazioni aziendali. Gli ID sono verificati rispetto all’azienda e il lotto è limitato a cento.

Nel ramo con accessi commerciali configurati è stato verificato anche lo staff che vede i costi senza vedere gli importi cliente. La tabella grezza degli ordini resta negata. Il calcolo riceve soltanto identità, azienda e aliquota tramite un lettore protetto, mentre le altre letture dei costi continuano a usare il contesto RLS del chiamante. Il ramo privilegiato resta dietro la verifica legacy e non è direttamente eseguibile dallo staff. L’anonimo e i ruoli senza costi sono respinti.

Le nuove migrazioni sono atomiche e richiedono le firme e i frammenti di origine attesi; se lo schema è diverso interrompono la transazione. Non vengono ritoccate versioni già registrate. Il ripristino richiede una migrazione successiva e il ripristino del lettore del riepilogo; non richiede modifiche ai dati.

## Verifiche del candidato

| Pagina o flusso | Problema e prova | Intervento | Prima | Dopo | Esito | Riferimento |
| --- | --- | --- | --- | --- | --- | --- |
| Commesse, «Da pagare» | Quadro completo e timeout, anche se servono solo uscite | Lettura dedicata con azienda e blocchi da 100 | Online: 100 ordini in errore dopo 8,07 s | Clone con 200 commesse, 200 fatture e 400 costi: 100 ordini in 319,213 ms | Locale PASS; misure online necessarie dopo il deploy | Migrazione 102500 e hook useOrdersPayables |
| Incassi delle unità | Lettori aziendali ripetuti per una commessa | Perimetro anticipato, formule conservate | Clone senza costi: timeout oltre 35 s | Stesso corpus: 725,746 ms | PASS; migliora il dettaglio ma da sola non risolve il lotto reale | Migrazione 101500 |
| Valori finanziari | Rischio di spostare quote o doppiare NC | EXCEPT ALL bidirezionale di 24 proiezioni | Lettori originali come riferimento | Medesimi importi; netto 80 su fattura 100 con NC 20 | PASS locale | Fixture commesse-rate-puntuali.sql |
| Fattura condivisa | Rischio di tagliare movimenti prima delle quote | Movimenti completi per documento | Incasso vero attribuito 100/0 alle due commesse | Attribuzione conservata | PASS locale | Stessa fixture, RPC reale e ledger |
| Costi e IVA | Rischio di cambiare formule o includere pagati | Confronto di tutte le righe con molteplicità e somme note | Costo aperto 100, riparto 100, pagato 40 | Da pagare 200; tutte le righe coincidono | PASS locale | Fixture commesse-costi-isolati.sql |
| Indipendenza dagli incassi | Errore degli incassi bloccava le uscite | Controprova con eccezione forzata negli incassi | Vecchio quadro fallisce | Nuovo lettore restituisce le tre uscite senza chiamare gli incassi | PASS locale | Stessa fixture |
| Ruoli e aziende | Accessi impropri o utenti legittimi bloccati | Guardie puntuali e rami reali legacy/RLS | Admin; staff con costi senza importi; staff senza costi; altra azienda; anonimo | Positivi riusciti, negativi respinti; tabella ordini sempre negata | PASS locale | Entrambe le fixture |
| Dati e casi limite | Risorsa assente/cancellata, utente bloccato, unità libera, documento estraneo ambiguo | Prove dedicate con rollback | Possibili attese o contaminazione di una commessa certa | Dinieghi espliciti, unità libera senza piano a zero, commessa certa leggibile | PASS locale | Prove private del laboratorio |
| Regressioni frontend dipendenti | Costi, rate, banca, quote e aggiornamenti live | 14 file mirati ripetuti dopo il nuovo hook | Controlli del codice corrente | 128 test passati | PASS locale | Rapporto Vitest |
| Installazione | Rischio di oggetti e privilegi parziali | Errore forzato prima del commit e nuova connessione | Nessuna migrazione di test permanente | Nessun residuo dopo l’errore; installazione corretta e fixture riuscite nel clone pulito | PASS locale | Prove atomiche |
| Dettaglio commessa | Apertura di due record | Misura senza modifica UI | Prima vista utile 1,32–1,91 s, stabilizzazione 1,92–2,52 s | Da ripetere sul frontend finale | Nessun timeout nei due campioni | Profilo browser |
| Opportunità e Contatti | Segnalazione anche nel CRM | Due refresh e analisi log | Contenuti in 0,87–1,65 s nella sessione attuale | Da ricontrollare dopo il rilascio | Nessun errore nelle prove attuali | Profilo browser e log |
| Database completo e pubblicazione | Compatibilità di tutte le versioni e codice finale | Entrambe le fixture inserite nel replay completo | Primo candidato: CI riuscita | Nuovo candidato completo e deploy da verificare | Pendente in questa fotografia | scripts/test-migration-history.py e pipeline |

Le misure locali e online non sono confrontabili fra loro. I campioni browser sono pochi e vengono riportati singolarmente; non si calcola un p95 di schermata. Le parità dell’ordinamento delle uscite sono prive di chiave finale: il test confronta tutte le righe con molteplicità, senza interpretare l’ordine casuale delle parità. Nessuna sessione o token browser viene salvato.

## Copertura e limiti

Inventariate 388 voci statiche nel router aziendale: includono alias e schermate condizionate da piano e ruolo, e non equivalgono a 388 pagine attive per il demo. L’indagine approfondita riguarda quattro tipi di route: elenco Commesse, dettaglio, Opportunità e Contatti. Il normale utente usato non restituisce righe nell’altro contesto demo: ciò non dimostra che l’altra azienda sia vuota e non costituisce un suo collaudo funzionale. Le altre aziende sono coperte dai log aggregati e dai test multi-tenant sintetici.

Resta una possibile ottimizzazione separata: al primo fingerprint finanziario il client può invalidare anche letture appena completate. Ha finalità di consistenza e non è stato disattivato per velocizzare artificialmente la pagina. L’apertura a freddo include anche sessione, piano, permessi, perimetro annuale e righe correlate. Le rispettive durate vanno misurate dopo la chiusura del timeout prima di ulteriori interventi.

Il rilascio deve verificare: nuove RPC e relativi dinieghi online; equivalenza dei costi su dieci ordini reali leggibili; lotto da cento riuscito e sotto il timeout; frontend sullo SHA esatto e richieste al lettore dedicato; ripetizione delle tre pagine e delle schermate finanziarie. Nessun invio fiscale, email, messaggio a clienti o pagamento reale fa parte del collaudo.

## Verifica reale prima della pubblicazione frontend

Il candidato `8d38d289dfae46c08f0541b4d22d8f7d06aedbc4` ha superato tutte le 18 verifiche della [pipeline 47005765171](https://github.com/Ediliziaio/edilizia-in-cloud/actions/runs/47005765171). I due deploy sono esclusi per il tag di verifica. Il replay comprende 6.691 migrazioni applicative e 74 basi Storage, zero patch differite, rete e cron disabilitati. TypeScript: zero errori; lint: zero regressioni rispetto ai 700 errori e 4.060 avvisi preesistenti. Il test del gancio a blocchi viene ora eseguito anche dal gruppo economico della CI.

La sola migrazione `20290807102500` è stata applicata in produzione dopo nuovo dry-run, controllo dello SHA e della CI. Storico a 6.691 versioni, otto funzioni nuove con proprietario postgres, ingresso autenticato consentito, anonimo e lettore legacy non protetto negati, SELECT sulla tabella grezza degli ordini ancora negata.

Con il normale utente Demo Azienda S.r.l., la nuova RPC restituisce 1/10/100 ordini in 180/371/2.164 ms, sempre HTTP 200. Il lotto da cento contiene 90 righe di uscita. Le undici uscite di dieci ordini reali coincidono con il quadro precedente, inclusa la molteplicità; gli ID duplicati restituiscono una sola riga. Azienda estranea e risorsa assente sono respinte con 403; anonimo con 401. Sono prove di sola lettura e nessuna sessione viene salvata. Restano da verificare la pubblicazione finale del frontend e i tempi delle schermate, riportati nel verbale conclusivo del recupero.

L'audit Bun del lockfile, invariato da queste correzioni, segnala quindici avvisi high e uno moderate su tar 7.5.21, dipendenza degli strumenti Capacitor, e uno moderate su terser 5.46.1, usato dalla build. Non si dichiara audit dipendenze pulito. Gli advisor del database riportano inoltre avvisi preesistenti sulle viste e sulle funzioni privilegiate, da valutare nel relativo contesto autorizzativo; questa migrazione non modifica viste. Il preflight di Firefox locale fallisce prima di aprire il sito per sandbox/framebuffer; la copertura finale deve distinguere questo limite dai motori effettivamente provati.
