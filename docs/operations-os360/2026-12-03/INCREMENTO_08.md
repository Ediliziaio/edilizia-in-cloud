# Incremento 08 — workspace giornaliero e Settimana leggibili

5 dicembre2026. Baseline141274c3a più lavoro locale preservato. I17 allegati
restano invariati. Solo frontend ufficiale e backend nativo sintetico isolato:
nessun push/deploy, migrazione, invio, costo provider o dato cliente modificato.

## Flusso e grafica

Risposta alle schermate e alla correzione esplicita dell'utente: risorse a
sinistra, scelta dei cantieri e lavoro a destra. Non introdotto un secondo
planner o un altro archivio commesse. Il workspace contiene «Scegli un cantiere»
(ricerca autorizzata, cantiere esistente o creazione nativa) e «Nuovo intervento»
(attività libera, procedura esistente). Sono disponibili anche a giornata vuota;
sola lettura e permessi in verifica bloccano le modifiche, compresi gli shortcut.
Un cantiere già presente è indicato: aggiungerlo crea un altro intervento con
ID distinto, senza sostituire silenziosamente quello già programmato.

Risorse circa280px a sinistra; schede auto-fit di minimo21rem quando lo spazio
lo consente, titolo16px completo, orari14px e nomi estesi. Note e informazioni
secondarie progressive. Non si riservano colonne vuote per due interventi.
Assegnazione trascinando oppure selezionando la risorsa, anche con Enter, e
usando «Assegna qui la risorsa selezionata». Nessuna registrazione di presenza,
ora lavorata o costo reale deriva da un'assegnazione nel piano.

Il grande «Prima di partire» della Programmazione è sostituito da una riga
«Controlli della giornata»: conteggi reali separati per blocchi/rischi/verifiche,
dettagli inizialmente chiusi e smontati finché non aperti. Il componente comune
conserva il comportamento preesistente negli altri consumer. Valutatore e fonti
sono gli stessi, con errori/negato/ignoto distinti da zero. Sicurezza e
prerequisiti restano ignoti; nessun falso pronto da fonte incompleta.

Settimana: periodo civile lunedì–domenica nella testata, comandi contestuali,
nessun Pubblica giornaliero ambiguo. Font14px, risorse sticky200px, giorni
min180px, righe112px, orario distinto dal titolo multilinea. Copie progressive in
«Gestisci settimana». Preservati copia, anteprima/versioni, undo, spostamenti,
permessi e guardie native. Frecce nei controlli interni non cambiano la data
attraverso gli shortcut del parent. Loading/error/programma parziale espliciti.

## Autorità nei percorsi toccati

Ricerca cantieri prima company-only, attiva anche chiusa e con cache30s:
ora abilitazione esplicita quando aperta, attore/view-as/ruolo/permessi nella
chiave, azienda corrente e canViewOrders, header/AbortSignal, gc0 e mascheramento
in fetching/errore/negato. Nessuna vecchia etichetta ripescata. Ricerca cliente
solo con canViewCustomers; se autorizzata ma fallisce, l'errore non diventa
ricerca completa vuota. Senza quel permesso si cercano solo campi commessa.

Il reader Settimana aveva una cache company/day e fallback bozza del browser
non attribuibile all'autorità corrente. La revisione ha riprodotto il problema
sul vero hook con QueryClient; il normale clear al login mitiga i cambi account,
non autorizza inferenze sulla sicurezza di view-as/revoche. Ora chiave completa,
gate corrente, richiesta nativa con header/signal, dati e versione nascosti in
rinnovo/errore/revoca. La Settimana richiede il database nativo; senza fonte
verificabile mostra un limite esplicito, non una bozza locale non autorizzata.
Il resto del recupero legacy della Giornata non è stato riscritto.

## Demo ed evidenze

Giornata principale **04/12/2026** con due interventi salvati, piano non
pubblicato. Due esempi aggiuntivi **01/12 e03/12** creati solo se il giorno non
esisteva, mediante vere RPC GoTrue/RLS: bozze dimostrative, nessuna presenza o
pubblicazione. Script `seed-programmazione-design-preview.mjs`, manifest
`work/operations-os360/native/design-preview.json`. Nessun piano esistente
sovrascritto per preparare questi esempi.

Risultati definitivi, source freeze, revisione, test, tipi mirati, lint, build
completa e prove browser in `work/operations-os360/increment08-validation.json`.
Autori separati day/week/controls; il revisore dei controlli ha revisionato
indipendentemente day/week e ricerca, non il proprio componente. Il coordinatore
ha controllato il componente compatto e i consumer preesistenti separatamente.
Rapporti `20261205-increment08-{day,week,controls-review}.md` nella cartella work.

Restano aperti piano OS integrale, fonti sicurezza/prerequisiti, provider reali,
Realtime e benchmark dell'intera applicazione. Nessuna certificazione di presenza,
sicurezza o consegna esterna. Rollback solo diff UI/hook di questo incremento,
preservando i precedenti; nessuna DDL da annullare. Gli esempi sono bozze locali.

## Prova effettiva del workspace e correzione finale

La prova browser con sessione GoTrue reale ha scoperto che il filtro legacy
`status != completato` escludeva anche i NULL: i quattro cantieri sintetici
non comparivano nel selettore. Corretto il predicato per includere lo stato
non valorizzato e preservare ricerca, azienda e cancellazione logica. Una sola
espressione OR annidata evita parametri duplicati. Verificata la query su
PostgREST nativo: quattro cantieri senza ricerca e solo la commessa richiesta
con codice esatto. Due regressioni SDK controllano la composizione effettiva.

Dalla UI è stato aggiunto OS360-MAT-PREVIEW-C alla giornata 4 dicembre e
assegnato Operaio Locale mediante selezione a sinistra e pulsante nella
scheda. Verificato il salvataggio nativo, poi ripristinati i due interventi
originari con versione ottimistica e confronto integrale di ciascun originale;
nessuna pubblicazione. Evidenza `increment08-browser-native-report.json`.

## Capienza della build

Un primo tentativo si è fermato sulla riserva disco durante crescita dello
swap di sistema. Rimossi solo dist generato e cache npm scaricata. Applicata
compressione trasparente del filesystem a dipendenze/artefatti locali e cache
di runtime, confrontando SHA256 e permessi prima di ogni sostituzione; nessuna
versione o contenuto logico modificato. Trim dei blocchi liberi della VM;
nessuna eliminazione di immagini, container, volumi o progetti. Build con VM
ferma, guardie originali 8 GiB RSS e 1,5 GiB liberi conservate. La build viene
ripetuta dopo la correzione emersa nella prova browser; fa fede il report finale.


## Esito definitivo

- 1.868 test /83 file PASS, processo exit0 e nessun errore asincrono.
- Corretto teardown del test dipendenze: drenato il timer reale FocusScope
  prima della distruzione di jsdom e puliti i QueryClient, senza soppressioni.
- Typecheck mirato PASS; lint50 file0 errori/31 avvisi preesistenti; il test
  teardown aggiuntivo ha lint0/0.
- `npm run build` completo exit0:248/248 prerender, verifica249 pagine,
  0 errori e2 avvisi SEO preesistenti; artefatti finali dopo fix ricercaNULL.
- Postbuild finale nativo:80 permessi,15 prontezza,12 incarichi,8 Regia,
  2 launcher PASS. Source freeze14.522 file invariato a chiusura.
- Browser finale: ripristino2 interventi verificato, apertura/chiusura controlli
  compatti, Giornata/Settimana reali; schede locali lasciate aperte.

La build non viene rieseguita dopo il solo fix del teardown del test: hash del
prodotto invariato rispetto alla build finale. Fonte definitiva di conteggi e
limiti: `work/operations-os360/increment08-validation.json`.
