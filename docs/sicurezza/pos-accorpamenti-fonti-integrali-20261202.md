# POS — accorpamenti controllati e fonti complete

Sviluppo del 2 dicembre 2026 nel worktree locale `codex/pos-evoluzione-20261202`. Il lavoro precedente è conservato; nessun commit, push, deploy, migrazione o modifica ai dati aziendali. Gli esempi sono sintetici e restano bozze da riesaminare. Nessuna chiamata AI del gestionale eseguita.

## Comportamento implementato

Il percorso esistente **Fasi e computo → Computo** continua a consentire schede separate. Se vengono selezionate più voci, **Rivedi accorpamento** apre un’anteprima delle fonti originali. Una scheda comune è consentita soltanto con 2–20 righe distinte dello stesso computo, stessa impresa disponibile, descrizioni integrali equivalenti salvo maiuscole e spazi, stesso capitolo non troncato e un solo standard nativo suggerito comune. Le fasi di commessa non vengono accorpate con le voci.

L’utente deve indicare titolo, fase operativa, zona e modalità comuni e confermare la compatibilità. Queste informazioni sono dichiarazioni del compilatore; il software non prova automaticamente che un’area fisica o una modalità siano realmente comuni. Il campo fase è contesto descrittivo del gruppo, non crea una nuova fase in commessa. Le quantità e unità restano per singola riga, senza somme o conversioni.

Ogni cambiamento di fonti, standard, assegnazioni, imprese disponibili, lavorazioni esistenti o contesto azzera la conferma. La creazione ricontrolla le condizioni e le fonti già usate. La scheda è di origine modello, `verificata=false`, con domande native non risposte e verifica tecnica non effettuata. La conferma dell’accorpamento non approva rischi, misure o POS.

Il lettore conserva separatamente il titolo breve e `descrizione_integrale`, mantenendo spazi e a capo. Ricerca e suggerimenti usano il testo completo: anche una precisazione “sola fornitura” oltre il carattere 320 modifica i candidati. Oltre 20.000 caratteri la fonte è segnalata come eccedente e non inseribile; non viene presentato un prefisso come testo completo. Le nuove unioni richiedono il campo integrale esplicito, anche se il titolo storico è corto: il vecchio ciclo slice/trim poteva nascondere una troncatura a 319 caratteri.

La provenienza e il contesto sono visibili anche nelle fonti della scheda e nelle esportazioni native PDF e Word. Il PDF stampa ogni riga con codice, capitolo, quantità, unità e descrizione. Il layout è aggiornato insieme per browser e server a `pos-pdf-13-fonti-integrali`; il client rifiuta il layout precedente anziché mescolare versioni. I documenti già emessi non vengono rigenerati.

Non sono introdotti nuovi servizi o tabelle. I dati aggiuntivi usano il JSON delle fonti esistente. Il normalizzatore condiviso controlla integrità e struttura dei nuovi gruppi; la selezione semantica conservativa dello standard avviene nel builder che riusa il catalogo reale, senza duplicarlo o creare dipendenze circolari.

## Prova nel gestionale locale

Laboratorio persistente: http://127.0.0.1:49520/ — pulsante **Apri risultato del collaudo** per riaprire la bozza con una scheda e 20 fonti. Il laboratorio usa i componenti, il lettore, i suggerimenti e gli esportatori del gestionale; il contenitore della prova e le risposte HTTP del database sono simulati. Non è un accesso autenticato alla produzione né un collaudo live di Supabase.

Dataset di 20.000 righe già strutturate: 19.800 voci tecniche e 200 totali esclusi dal lettore. Rispetto alla precedente simulazione, sono stati aggiunti 20 testi equivalenti, una variante con zona diversa soltanto alla fine, una voce con posa esclusa dopo 320 caratteri e una fonte oltre il limite. Questo misura il percorso POS da dati strutturati, non l’OCR di un PDF originale.

Risultato: 20 fonti in una sola scheda non approvata. Il PDF nativo scaricato dal pulsante è di 15 pagine; tutte le 20 precisazioni finali e i 20 codici sono presenti. Il DOCX si apre con LibreOffice e produce 10 pagine, conservando gli stessi riferimenti. La differenza di paginazione tra i formati è normale. Le immagini delle pagine 8 e 13 del PDF sono state controllate visivamente, senza testo tagliato o sovrapposto.

## Copertura di collaudo

| Flusso | Ambiente e ruolo | Prova | Risultato / evidenza |
|---|---|---|---|
| Lettura completa, paginazione e isolamento degli input | Locale, dati sintetici con azienda/commessa fittizie | 20.000 righe, 19.800 tecniche, prime 50 visibili | PASS, `browser-test.json`; non misura il database reale |
| Testo finale oltre 320 caratteri | Helper e UI nativi | Ricerca trova la clausola e il candidato posa scompare quando è esclusa | PASS, test proposte e browser |
| Unione controllata | UI desktop e builder nativi | 20 fonti, contesto e consenso, una scheda da verificare | PASS, JSON/PDF/DOCX della bozza |
| Integrità e idempotenza delle fonti | Test isolati e riapertura desktop | Codici, testi, quantità e unità conservati; fonti del gruppo non reinseribili | PASS, suite accorpamento e browser |
| Unioni non ammissibili | Builder, normalizzatore e UI | 1/21 fonti, duplicati, fasi/computi misti, imprese rimosse, modello ambiguo, capitoli/descrizioni differenti | PASS, errori espliciti, nessun sottoinsieme salvato |
| Conferma non trasferibile | UI e integrazione | A→B→A per fonti e contesto; cambi assegnazione/standard/impresa; errori al click | PASS, test `posAccorpaVoci` e browser |
| Provenienza storica e JSON non valido | Normalizzatore condiviso | Prefisso storico 319/320, fonte integrale assente, contatori/marker incoerenti, versione ignota | PASS, test fonti integrali |
| PDF e Word effettivi | Motori nativi, dati sintetici | Download, lettura PDF, apertura DOCX con LibreOffice, controllo visivo | PASS, `verifica-pdf.json`, `verifica-word.json` |
| Fonte alta più di una pagina | PDF reale nel test | 130 righe con identificatori e precisazione finale | PASS, `test-pdf-fonte-lunga.log` |
| Versione modello e emissione | Browser/server isolati | Coerenza layout13, rifiuto layout12, firma/pacchetti e regressioni esistenti | PASS, suite POS e Deno |
| Permessi | Test UI isolati esistenti | Sola lettura, azienda e commessa, perdita accesso/documento | PASS nel perimetro simulato; nessun accesso aziendale |

## Problemi individuati e risolti

| Gravità | Causa | Correzione | Retest |
|---|---|---|---|
| P2 | Descrizione della fonte ridotta al titolo di 320 caratteri | Campo integrale riusato da lettura, ricerca, suggerimenti, fonti ed esportazioni | Clausola finale trovata e stampata |
| P2 | Vecchia normalizzazione poteva ridurre un prefisso troncato a 319 | Nuovo accorpamento richiede il campo integrale esplicito | Due originali diversi con prefisso identico non accorpabili |
| P2 | Tetto storico di 20 riferimenti poteva perdere righe se applicato a un nuovo gruppo | Rifiuto esplicito di gruppi oltre limite o con fonti eliminate/duplicate | Gruppo 21 bloccato; 21 schede separate restano possibili |
| P2 | Unione per solo standard/titolo avrebbe confuso zone, metodi o imprese | Equivalenza integrale conservativa e contesto dichiarato obbligatorio | Variante zona Sud e altre incompatibilità bloccate |
| P2 | Consenso potenzialmente riusato dopo cambio dati | Conferma legata allo stato corrente e rivalidazione al click | Cambi A→B→A e errore al click coperti |
| P2 | Nuovi campi JSON incoerenti avrebbero potuto diventare fonti apparentemente complete | Normalizzazione fail-closed e guardie esplicite | Contatori/marker malformati e versioni sconosciute coperti |
| P3 | Modifica del modello HTML senza distinguere client/server vecchi | Versione13 condivisa e rifiuto della12 | Prove di rendering e emissione verdi |

## Confronti prima / dopo e prestazioni

| Indicatore | Prima | Dopo | Condizioni e limiti |
|---|---|---|---|
| Schede per le stesse 20 fonti equivalenti | 20 schede nel percorso separato | 1 soltanto dopo consenso, oppure ancora20 separate | Builder nativo, stesso insieme di fonti, test esplicito |
| Fonti e quantità conservate | 20 riferimenti su20schede | 20 riferimenti su1scheda, ogni quantità distinta | Nessuna somma o stima, confronto profondo dei dati |
| Testo disponibile al suggerimento | Prefisso fino a320 | Descrizione integrale entro20.000 | Oltre limite segnalazione; non misura precisione semantica generale |
| Precisa esclusione finale nel caso di prova | Prefisso propone serramenti | Testo completo non propone una lavorazione di posa | Un caso deterministico verificato, nessuna percentuale di accuratezza |
| Caricamento 20.000 righe nel browser | Riferimento precedente su dataset diverso: 391ms | Misura aggiornata in `browser-test.json` | HTTP locale, cache e carico macchina variabili; non è un confronto controllato né una promessa sul live |
| Analisi delle voci | Indice e analisi lazy già introdotti nella fase precedente | Conservati, ricerca estesa al testo completo | Nessuna scansione di tutte le schede per ogni riga |
| AI e dati aziendali | Nessuna chiamata / scrittura nella prova | Nessuna chiamata / scrittura nella prova | I costi degli strumenti di sviluppo non sono stimati qui |

## Limiti residui e rilascio

- Accorpamento volutamente conservativo: testi semanticamente simili ma differenti restano separati. Fase, zona e modalità fisiche richiedono il giudizio del compilatore.
- Tetto di20fonti per gruppo, descrizione integrale entro20.000caratteri per riga. I titoli storici non recuperano automaticamente il testo perso: serve una nuova lettura della fonte.
- Rimane il limite preesistente di1.000.000caratteri per il contenuto POS; le fonti integrali lo raggiungono più rapidamente. Non è stata aggiunta una nuova prevalidazione di quel budget nel dialogo, che non riceve l’intero documento. Restano i controlli di salvataggio e gli avvisi esistenti.
- È necessario rilasciare insieme frontend e backend condivisi. Il controllo versione del PDF impedisce il rendering misto; non impedisce a un vecchio client di salvare un nuovo gruppo scartando campi che non conosce. Prima del rilascio occorre gestire l’aggiornamento dei client; questa fase locale non dichiara compatibilità di scrittura con client precedenti.
- Nessuna migrazione nuova in questa fase. La migrazione dei modelli POS preparata nella fase2 resta locale e non applicata.
- Non eseguiti ora: produzione, autenticazione reale, persistenza su Supabase, prova su documenti aziendali, approvazione tecnica del POS o OCR. Nessun risultato viene presentato come certificazione del piano.

Il rilascio non è stato eseguito. Per un eventuale rilascio: confrontare prima il manifest con le altre sessioni, integrare senza perdere le precedenti fasi, allineare frontend/backend, usare un client aggiornato e ripetere una prova autorizzata di lettura/salvataggio su ambiente appropriato. Conservare snapshot delle fonti; un rollback a client vecchi non deve risalvare documenti con i nuovi gruppi, altrimenti può scartare metadati. I file già emessi rimangono immutati.

## Verdetto

**Collaudo locale superato. Pubblicazione bloccata fino alla protezione dei salvataggi da client precedenti.** La revisione indipendente ha riprodotto il caso: una fonte nuova di 780 caratteri, normalizzata dal vecchio editor, perde accorpamento e descrizione integrale e torna al titolo di 320 caratteri, senza la precisazione finale. Serve una capacità/versione con guardia anti-downgrade server/database, con test di vecchio editor che rilegge una bozza nuova e salva un altro campo. Non basta il confronto `updated_at` né il layout PDF13. La protezione è individuata e proposta, non implementata o applicata in questa fase locale.

## Evidenze finali

Risultati definitivi: **811 test Vitest in 83 file**, **115 test Deno**, **8 flussi desktop**, tipi e lint senza errori, compilazione completa `build:fast` conclusa con codice0 (13.522 moduli;160,5secondi;picco RSS dell’albero build7.346.176.000byte, con test contemporanei). Gli avvisi di bundling su import statici/dinamici e commenti delle dipendenze restano nel log, senza errori di compilazione. Non è stato eseguito il prerender SEO. Questi risultati, insieme al manifest, sono raccolti in `verifiche-finali.json`. `Revisione-indipendente.md` contiene il controllo di un agente diverso dagli autori. L’archivio sorgenti e la patch contengono tutto il lavoro locale conservato; il manifest distingue i file cambiati in questa fase rispetto allo snapshot precedente.
