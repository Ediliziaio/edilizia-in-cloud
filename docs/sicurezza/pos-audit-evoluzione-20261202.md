# POS: audit, miglioramenti e collaudo — 2 dicembre 2026

## Perimetro e stato del lavoro

Sviluppo locale isolato in `codex/pos-evoluzione-20261202`, base `aec390b7149452a54de003e3985a7e9e68f4f714`, verificata rispetto a origin/main all'avvio. Nessun commit, push, anteprima Cloudflare, deploy, migrazione o modifica ai dati delle aziende. Il lavoro precedente HR e le altre cartelle sono preservati. La richiesta corrente riguarda analisi e miglioramento del POS; il presente incremento non costituisce completamento dell'intero master plurifase.

Gli esempi scaricabili sono generati dai moduli del gestionale con dati sintetici. Non sono POS utilizzabili in cantiere. La verifica software non sostituisce sopralluogo, valutazione dei rischi, verifica documentale del professionista competente o approvazione del datore di lavoro.

## Architettura e dipendenze già presenti

Il percorso esistente è: commessa e fonti aziendali → `genera-pos` / `posDatiApp` → modello strutturato condiviso `posModello` → editor a undici sezioni e controlli → HTML condiviso → renderer PDF browser/Worker o server → prenotazione, controlli delle fonti e fascicolo immutabile PDF/HTML/allegati/manifest con hash. Le azioni AI sono separate dalle azioni ordinarie. La generazione normale non richiede chiamate generative.

La route dell'editor è `/azienda/sicurezza-cantiere/pos/:id`, disponibile anche nel contenitore della commessa. Le emissioni sono lette da `useEmissioniPos`; le bozze da `usePos`. L'approvazione passa dal backend e dalle verifiche correnti: il nuovo download Word non modifica questo percorso.

| Funzione | Stato verificato nella base | Problema / azione | Priorità | AI | Prova |
|---|---|---|---|---|---|
| Precompilazione impresa/cantiere/personale/mezzi | Presente, indirizzi committente/cantiere separati | Collezioni non paginate potevano troncare le fonti; corretto | Alta | Non necessaria | 1.203 fasi, 1.201 attestati, 205 addetti, pagina fallita/nulla |
| Orari del personale | Recuperati dai profili assegnati | Selezionato l'orario più frequente come turno unico diurno; corretti pluralità e caso notturno | Media | Non necessaria | Orari diversi/incompleti e 21–05 |
| Schede standard | 21 schede candidate, testi e quesiti da riesaminare | Keyword confondevano pratiche/noli/materiali con opere; aggiunte esclusioni conservative | Media | Facoltativa | Controesempi e lavorazioni effettive |
| Editor e completamento | Undici sezioni, guida e checklist, anteprima live | Uscita SPA poteva perdere modifiche; aggiunta conferma prima dello smontaggio | Alta | No | Editor, salvataggi, router reale, Indietro, sola lettura |
| PDF | Nativo, worker, indice, hash, QR e fascicolo | Righe/tabelle indivisibili potevano scomparire dal PDF; corretta prosecuzione e versionato renderer | Alta | No | Estrazione testo dal PDF effettivo, non sola definizione layout |
| Word | Export assente nel POS | Nuova copia DOCX modificabile di lavoro da anteprima bozza | Media | No | XML/relazioni, LibreOffice, browser e download |
| PSC e documenti | Collegamenti revisionati/hash, estratti per pagina, OCR da confermare | Preservato; nessun dato letto trasformato in validazione automatica | — | Analisi avanzata facoltativa | Regressioni lettore/PSC/fonti |
| Formazione, prodotti, SDS, DPI, attrezzature | Già presenti controlli, riscontri nominativi e originali pertinenti | Preservati; fonti complete grazie alla paginazione | — | Non necessaria per dati strutturati | Test client e server |
| Riuso e revisioni | Nuova bozza, annullamento firme e conferme specifiche; snapshot emessi | Preservato, nessuna rigenerazione degli originali approvati | — | No | Regressioni copie, emissioni e concorrenza |
| Template aziendali | Riutilizzo strutturato delle lavorazioni | Importazione e mappatura DOCX/PDF esterni ancora da implementare | Evoluzione | Facoltativa per mappatura | Non dichiarata completata |
| Motore normativo amministrabile | Riferimenti e regole condivise nel codice | Versionamento/pubblicazione dei requisiti da Super Admin ancora da sviluppare | Evoluzione | Non affidare all'AI | Richiede revisione competente |
| Eventi e variazioni | Confronto fonti, vincoli e riesami già presenti | Non verificato un motore unico per tutti gli eventi del master | Evoluzione | No | Non simulato come già operativo |
| KPI e precompilazione percentuale | Alcuni indicatori di completezza presenti | Mancano baseline e misure dei KPI globali richiesti | Evoluzione | No | Nessuna accuratezza/risparmio inventato |

## Miglioramenti implementati

1. **Fonti complete o errore esplicito.** Le collezioni della precompilazione si leggono in pagine da 500, con id come spareggio stabile. I filtri IN sono suddivisi in gruppi di 100. Una pagina fallita o nulla interrompe la preparazione, evitando di presentare dati incompleti come recuperati integralmente. Filtri azienda/commessa e identità del personale restano invariati. Nessun nuovo privilegio, indice o servizio.
2. **Orari da confermare.** Tutti gli orari assegnati sono presentati distintamente. Un orario anagrafico non è prova del turno effettivo del cantiere; anche l'orario singolo notturno resta neutro. Fonti mancanti o differenti producono un avviso.
3. **Proposte di lavorazioni più prudenti.** Direzione lavori, pratiche, sola fornitura, soli noli o trasporti non generano una scheda per semplice presenza di parole come “demolizione” o “impianto”. Fornitura e posa, montaggio dichiarato, nolo a caldo e operazioni logistiche effettive restano candidati. È una classificazione deterministica conservativa, non comprensione universale o valutazione tecnica automatica.
4. **Protezione della bozza in memoria.** Link, push/replace/go e cronologia indicizzata BrowserRouter chiedono conferma. Annullando, URL e dati rimangono; l'uscita senza salvataggio è esplicita. Il contenitore Scheda Commessa conserva la propria protezione, senza doppio dialogo. Nessun deposito persistente di dati personali e nessun autosalvataggio remoto silenzioso.
5. **Integrità dei PDF lunghi.** Il vecchio `dontBreakRows` e i raggruppamenti indivisibili potevano far perdere contenuti superiori allo spazio disponibile. Il renderer ora permette la prosecuzione dei blocchi lunghi, valuta anche intestazioni più prima riga e tabelle di firme nel loro insieme, e non tenta di ripetere intestazioni più alte di una pagina. Per i casi ordinari conserva righe intere e intestazioni. Il layout passa a `pos-pdf-12-righe-lunghe`; il protocollo rifiuta il renderer precedente nei nuovi scambi, senza riscrivere gli originali emessi.
6. **Word nativo.** Il nuovo `.docx` riutilizza l'HTML strutturato del POS, con tabelle Word, titoli gerarchici, intestazione, piè di pagina, numero pagina e testo multilingue. Funziona in locale con `parse5` e `fflate`, dipendenze già presenti. Nessuna macro, relazione esterna o download degli allegati. È sempre etichettato come bozza modificabile, senza trasferire firme, approvazione o QR. Modificare Word non aggiorna il gestionale. L'originale approvato rimane nel fascicolo. Il pulsante è nell'anteprima della bozza, senza aggiungere un'altra azione alla barra principale.
7. **Regressioni ripetibili.** `npm run test:pos` raccoglie i test POS e li esegue con due worker; lo stesso comando è aggiunto al gruppo worksite della CI. Non sono allentate soglie o disabilitati test.

## Copertura delle prove

| Flusso | Ambiente e ruolo | Prova | Evidenza |
|---|---|---|---|
| Comportamento precedente | Locale, fixture sintetiche | Baseline 59 file / 575 test, tutti superati | `test-prima.log` |
| Recupero fonti e personale | Locale, DB simulato | Paginazione, errori intermedi, tenant, filtri a lotti, orari | Suite posDatiApp |
| Classificazione | Locale, regole pure | Voci amministrative e operative, fornitura/posa/noli | Suite classificazione e schede |
| Editor e navigazione | Locale, ruoli simulati | Modifica, annulla/esci, readonly, contesto commessa, salvataggio | Test UI editor/salvataggi/uscita |
| Word | Locale, dati sintetici | Archivio OOXML, XML valido, relazioni, testo lungo, no AI/remote, readonly source | Suite Word e file generati |
| Apertura Word reale | LibreOffice 26.8 | Tre documenti aperti e convertiti in PDF | `word-render/` |
| Browser nativo | Chrome isolato, nessun account reale | Download DOCX, PDF su canvas, dialog uscita, Indietro, desktop e 375px | `browser-test.json`, screenshot |
| PDF lunghi | Motore reale e lettore PDF | Testo completo, intestazioni, firme e contenuto successivo | Suite PDF, confronti e PDF sintetici |
| Emissioni e fonti protette | Deno, memoria/storage simulati | Hash, originali, tenant, replay, concorrenti, fonti obsolete, PDF client/server | `test-server.log` |
| AI spenta / assenza crediti | Percorsi deterministici | Fetch bloccato nei test; esportazioni senza provider; browser senza richieste esterne | Test fonti/Word, `esportazioni.json`, browser |

I test UI reali di questa iterazione montano i componenti nativi con dati sintetici nel laboratorio locale; non sono un'emissione, approvazione, firma o invio in produzione. Il motore server viene provato con memoria/storage simulati. Non è stato eseguito un collaudo con un professionista della sicurezza.

## Difetti e retest

| Gravità | Difetto dimostrato | Causa | Correzione | Retest |
|---|---|---|---|---|
| Alta | Fonti omesse oltre prima pagina | Query senza range/paginazione | Lettura completa, ordinamento, lotti e fallimento esplicito | Casi oltre 1.000 righe e pagina intermedia fallita |
| Alta | Modifiche perse navigando nella SPA | Solo beforeunload e guard del contenitore | Guard specifico della route diretta | Router reale e browser Chrome |
| Alta | Nel PDF spariscono 150 misure | Riga troppo alta resa indivisibile | Prosecuzione fra pagine | Da 0/150 a 150/150 righe estratte |
| Alta | Nel PDF spariscono intestazioni o firme molto lunghe | Header/insiemi di righe indivisibili | Controllo dell'intero blocco, header non ripetibile se troppo alto | Marcatori iniziali/finali e contenuto seguente |
| Media | “Turno unico diurno” pur con orari diversi/notturni | Maggioranza scelta e dicitura assunta | Orari distinti e da confermare | 21–05 e orari incompleti |
| Media | Pratiche e noli scambiati per lavorazioni | Matching solo keyword | Esclusioni conservative | Controesempi e positivi preservati |
| Funzione assente | Nessun export Word | Solo PDF e allegati DOCX | Nuovo DOCX di lavoro | Apertura, parsing e download reali |

## Prestazioni e costi

| Aspetto | Prima | Dopo | Condizioni e limite |
|---|---|---|---|
| Fonti oltre pagina PostgREST | Rischio troncamento | Tutte le pagine e filtri a lotti | Test sintetici, non benchmark della produzione |
| PDF con 150 misure lunghe | 11 pagine, 0/150 misure | 15 pagine, 150/150 misure | Stessa fixture, perdita dimostrata con lettura del PDF |
| Word | Non disponibile | Generato senza server né AI | Misure singole in `esportazioni.json`; non SLA |
| Costi AI ordinari | Percorso già deterministico | Preservato, nuovi flussi deterministici | Zero chiamate generative nelle prove dei nuovi flussi |

Non sono introdotti servizi, licenze o dipendenze runtime a pagamento. Restano i costi infrastrutturali ordinari dell'app; non sono stimati importi senza un benchmark del traffico reale. Token e costo dei sottoagenti non sono esposti dalla piattaforma, quindi non sono inventati.

## Sicurezza, dati e limitazioni

Nessuna tabella, policy RLS, permesso, funzione SQL o dato reale modificato. Il DOCX tratta i contenuti come testo, rimuove controlli XML non validi, non usa documenti come istruzioni e non incorpora risorse remote. Download e guard non hanno strumenti di approvazione autonoma. Il percorso server mantiene controlli di pertinenza e concorrenza esistenti.

La protezione di Indietro si applica alla cronologia indicizzata del router; per attraversamenti esterni/non indicizzati resta l'avviso nativo di uscita dal documento. Non è una promessa di recupero dopo crash/dispositivo spento. Il salvataggio della bozza rimane esplicito.

La copia Word conserva testi e tabelle e l'elenco degli allegati; non importa l'impaginazione di modelli esterni, non incorpora immagini/planimetrie/allegati e non contiene un indice Word aggiornabile. Questi sono sviluppi distinti dal PDF e dal fascicolo già esistenti.

## Requisiti ancora da sviluppare o validare

- Importazione di modelli esterni DOCX, PDF compilabili e mappatura visuale dei PDF statici; conservazione della loro impaginazione.
- Libreria normativa versionata e amministrabile con pubblicazione autorizzata dei contenuti.
- Estensione del questionario contestuale all'intera matrice del master, senza inferire “no” da un dato assente.
- Eventi e notifiche per tutte le variazioni pertinenti, con idempotenza e proposta di nuova revisione.
- Autosalvataggio con gestione esplicita di conflitti, revoche e rete instabile, senza toccare documenti emessi.
- Metriche di precompilazione, qualità e tempo su un dataset rappresentativo e con baseline.
- Verifica delle funzioni offline/mobile e dei template esterni non coperti dal presente incremento.
- Collaudo documentale indipendente con professionista competente; non attestato dal software.

## Riferimenti ufficiali consultati

Non sono cambiate regole fiscali o normative né inventati nuovi obblighi. Il modello esistente cita D.Lgs.81/2008, Allegato XV3.2.1 e modello semplificato Allegato I del D.I.9/9/2014. Consultati il [testo su Normattiva](https://www.normattiva.it/atto/caricaDettaglioAtto?atto.codiceRedazionale=008G0104&atto.dataPubblicazioneGazzetta=2008-04-30&tipoDettaglio=vigente) e il [decreto del Ministero del Lavoro](https://www.lavoro.gov.it/documenti-e-norme/normative/Documents/2014/Decreto_Interministeriale_9_settembre_2014). La consultazione non equivale a validazione professionale del catalogo o dei singoli POS.

## Rilascio e ripristino

Le modifiche sono locali e non ancora pubblicate. Per il successivo rilascio, verificare origin/main e integrare senza sovrascrivere altri lavori; rieseguire la suite POS, typecheck e controlli di build. Pubblicare la funzione `genera-pos` e il frontend con il medesimo identificativo di renderer12. Le altre funzioni che importano shared POS vanno incluse secondo il rilevamento dipendenze già esistente nella CI. Nessuna migrazione o bonifica dei dati necessaria.

Per ripristinare il codice, ritornare alla versione precedente coerente sia del frontend sia della funzione, senza eliminare o rigenerare emissioni/archivi. Il DOCX scaricato è soltanto una copia di lavoro locale. Le dipendenze ulteriori esclusivamente di test Deno sono mantenute in un lock separato negli output. Il lock runtime è stato completato con pdfjs-dist4.0.379, già importato prima di questo intervento ma assente dal lock: il controllo congelato falliva anche sulla base originale. Nessuna versione o integrità di pacchetti già registrati è cambiata, nessun pacchetto rimosso; sono aggiunti solo metadati della dipendenza preesistente e della sua risoluzione, comprese dipendenze opzionali. Il controllo finale --frozen passa; confronto in lock-verificato.json.

## Coordinamento

Due sottoagenti Codex hanno curato separatamente fonti/motore e UX, con ownership dei file; un terzo sottoagente non implementatore ha revisionato l'integrazione e riprodotto i casi limite del PDF. Il coordinatore ha implementato Word, integrato, eseguito prove browser/esportazioni e controlli complessivi. I modelli Claude indicati come preferenze nel master non sono disponibili in questo ambiente; usati i sottoagenti Codex disponibili, senza selezioni di modello non esposte.

Il riepilogo aggiornato dei controlli finali è nel report di consegna sotto `/Users/andriciuc/outputs/pos-evoluzione-20261202/`.

## Esiti finali del controllo software

- Suite unica POS: **67 file / 640 test passati**, compresi i test PDF reali con intestazioni, righe e firme lunghe.
- Motore server: **115 test passati**, incluse le emissioni con storage simulato, i conflitti e il caso del fascicolo grande.
- Browser Chrome isolato: **6 flussi passati**, zero errori di pagina e nessuna richiesta esterna tentata; desktop e 375px.
- Tre DOCX aperti realmente con LibreOffice e convertiti in PDF; tre PDF generati direttamente dal motore applicativo. Nessuna pagina vuota o parola oltre i limiti fisici del foglio nei sei documenti verificati; marker finale presente in entrambe le versioni lunghe.
- ESLint sui file modificati: nessun errore. Controllo diff superato.
- TypeScript: la scansione globale iniziale ha rilevato due annotazioni mancanti nei nuovi helper/test; corrette e ricontrollate con esito zero errori nel progetto mirato che include anche i nuovi test PDF/Word. La scansione globale non è stata rieseguita dopo queste sole correzioni di tipo. Nessuna soglia modificata.
- Deno: controllo finale dei tre moduli shared con cache soltanto e lock runtime congelato superato; il lock incompleto preesistente è stato integrato senza aggiornare versioni.
- Revisione indipendente: casi limite del renderer riprodotti e chiusi; nessuna criticità bloccante/alta aperta nel perimetro implementato.

Verdetto: **collaudo tecnico dei miglioramenti superato nel perimetro locale; con riserve rispetto alla copertura dell'intero master**, che richiede gli sviluppi ulteriori e la verifica documentale competente sopra elencati. Il risultato della compilazione integrale è registrato nel report finale degli output. Nessuna pubblicazione effettuata.

Compilazione finale: **`npm run build:fast` completato con codice 0**, 13.510 moduli, tutte le route incluse, PWA e chunk Word/PDF prodotti. Risorse entro il limite di 8 GiB; nessun arresto di sicurezza o errore di cleanup. La prima esecuzione aveva completato Vite ma incontrato una limitazione dell’ambiente nel controllo dei processi; il retest con accesso a quel controllo ha chiuso anche questa verifica. Non eseguito il prerender SEO, estraneo alle modifiche POS. Il bundle locale usa configurazione sintetica e non va caricato direttamente in produzione: il rilascio deve passare dalla CI configurata.
