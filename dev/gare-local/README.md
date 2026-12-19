# Prova locale Gare, 26 novembre 2026

Il gestionale completo usa il suo accesso esistente. Soltanto Gare viene collegato
al laboratorio Supabase locale con un operatore sintetico per Demo Azienda 2.
Il collegamento è attivo esclusivamente con Vite `serve` e con la configurazione
privata del laboratorio; le build non usano questo adattatore.

- Applicazione: http://127.0.0.1:5173/azienda/gare/cerca
- API e archivio Gare locali: http://127.0.0.1:55431
- Worker documentale locale: http://127.0.0.1:9091
- AI di questa prova: Ollama `qwen3.5:4b`, sul computer locale.
- Configurazione privata attuale: `/Users/agenteai/.local/share/edilizia-in-cloud/gare-local` (non versionare).
- Interprete documentale: `GARE_PYTHON=/Users/agenteai/.local/share/edilizia-in-cloud/gare-local/python/bin/python`.
- La directory `/tmp/eic-gare-full-local-20261126` citata nei riscontri storici del 26 novembre non è persistente; dopo un riavvio può non esistere.

Il database esistente si avvia con `scripts/gare-local.mjs up` dal laboratorio
`/Users/agenteai/Documents/edilizia-in-cloud`. Non usare reset o migrazioni remote.
`prepare-trial.mjs` prepara in modo idempotente il caso locale, a partire dai sette
originali già acquisiti. `run-trial.mjs` avvia worker e gestionale; richiede
`GARE_TRIAL_RUNTIME` e l'interprete `GARE_PYTHON` già predisposti sul computer.
Il renderer Word usa il LibreOffice headless del runtime Codex tramite PATH.
La cache Vite del laboratorio è distinta da quella del gestionale ordinario.

## Caso verificato

Fonte pubblica: [Sintel 226424458](https://www.sintel.regione.lombardia.it/eprocdata/auctionDetail.xhtml?id=226424458),
Comune di Castelcovati, autorimesse e parcheggio via Marconi, CIG BDB4703564.
Gli originali sono reali; identità e risposte dell'impresa sono sintetiche.

Il fascicolo locale ha ID `744e0db6-5427-4dd3-8514-b9011a73467b`.
Cerca gare trova il CIG e riapre lo stesso fascicolo. La preparazione AI ha letto
gli atti e conserva estratti e fonti. Due richieste documentali riscontrate sono
state applicate attraverso la UI. L’analisi è stata revisionata con una nota: la domanda DGUE sul subappalto non
è stata importata come obbligo. Le proposte escluse restano consultabili; il
completamento dell’analisi non le applica automaticamente. Le condizioni non
riscontrate restano da verificare.

La simulazione è stata completata con dati sintetici coerenti: microimpresa con
8 addetti, fatturato 1.200.000 EUR, impresa singola senza avvalimento o subappalto.
La SOA OG1 II è soltanto ipotetica e non è accompagnata da attestazioni reali.
Le sezioni non pertinenti sono indicate come non applicabili.

Le tre bozze Word ufficiali hanno tutti i campi mappati compilati: domanda v4
(101/101, incluse 30 caselle), integrazione DGUE v3 (20/20, incluse sette scelte
SI/NO esplicite), art.102 v3 (17/17, comprese le modalità di adempimento).
Sono state lette e verificate visivamente tutte le pagine renderizzate (11+2+1).
Il riconoscimento include ora blocchi di righe puntinate e caselle singole;
le risposte non vengono dedotte automaticamente.

Il DGUE dimostrativo v4 usa la Request originale (186 domande, 29 criteri con
domande, LOT-0001), caso revisione 5: 47 risposte complete, 139 domande non
attive e zero risposte del questionario aperte. Dopo i metadati di paese,
lotto e riferimento alla Request della v3, la v4 aggiunge il codice MICRO,
scelto esplicitamente nella UI per l’impresa sintetica. Nessuna deduzione
automatica da organico/fatturato. Il codice non attesta requisiti reali.
Identità, risposte, criteri e ContractFolderID originale restano invariati.
XSD e coerenza locale sono superati; i rilievi europei rimasti sono 48,
tutti riscontrati anche nella Request: 46 su criteri/tassonomia e due sui
metadati del servizio. I tre avvisi e tutti i rilievi restano consultabili;
la compatibilità Sintel e l’ammissibilità non sono confermate.

Le quattro bozze correnti sono state verificate nella UI e nei record locali:
**4/4 al revisore**, stato `in_verifica`, controlli e consegne attuali, nota
esplicita di simulazione per ogni documento. La nuova consegna del DGUE v4
è passata dalla UI e dal servizio locale di revisione; le versioni precedenti rimangono
nello storico. Nessun file è approvato o firmato; nessuna offerta è presentata.

Il percorso guidato mantiene Analisi → Moduli → DGUE → Revisione. La correzione
dalla revisione riapre il modulo e il campo dello stesso operatore; dal campo si
apre il paragrafo originale. I questionari DGUE precedenti restano nei dettagli,
senza confondere la compilazione corrente con un nuovo questionario.

I risultati tecnici e i file generati sono nella directory privata del laboratorio.
Le ricevute sono in `completion-handoffs.json`; i file in `completed/`.

## Checklist ed esportazione di prova

Il fascicolo è passato a `in_revisione`; nessun documento è stato approvato.
Le due richieste documentali sono collegate alle versioni correnti della domanda
e dell’art.102. Il codice del lotto è stato riconciliato esplicitamente con
l’unico lotto della Request originale: `1` → `LOT-0001`, conservando il medesimo
ID. Il DGUE compare ora nella checklist insieme ai tre moduli.

L’esportazione `309a0e50-ce8a-430b-8599-a7f31392d7f3` è una **bozza** creata e
scaricata dalla UI: 7 originali + 4 documenti, oltre a manifest e indice HTML.
Tutti gli 11 hash corrispondono al manifest. Il file locale è
`/Users/agenteai/Downloads/BOZZA_Fascicolo_309a0e50.zip`.
La checklist distingue l’inclusione nel pacchetto di prova dal caricamento sul
portale e segnala documenti con codici lotto non riconosciuti, senza assegnarli
per somiglianza. Firma e presentazione restano assenti.

I riscontri sono in `final-review-after.json`, `final-lot-alignment.json` e
`final-export-verification.json`, nella directory privata del laboratorio.
Restano aperte decisione/ammissibilità, approvazioni e verifica del profilo DGUE
su Sintel: il pacchetto non è utilizzabile come offerta reale.
Non sono stati eseguiti push, deploy, acquisti o modifiche alle Commesse.

## Requisiti, ammissibilità e confronto Sintel

Nel lotto LOT-0001 sono registrati 15 controlli, ciascuno con pagina e citazione
riscontrate sul disciplinare. Ne rimangono aperti 13. Non sono state inventate
prove aziendali: SOA OG1 II, regolarità, poteri del firmatario, CCNL, L.68/1999,
sopralluogo e ANAC richiedono riscontri reali. Sono inoltre da verificare gli
impegni occupazionali, la soglia del rapporto sul personale, progetto completo,
DGUE della piattaforma e documento economico. La garanzia provvisoria non è
richiesta; definitiva e polizza riguardano la fase successiva all’aggiudicazione.

La pagina pubblica e il disciplinare riportano codice gara **226307971**;
il ContractFolderID della Request allegata è **226307791**. La discordanza è
registrata come verifica aperta, senza correggere l’originale o presumere una
conferma ufficiale. L’ID della pagina Sintel, 226424458, è un terzo identificativo.

Le richieste documentali sono ora sette. Mancano quattro file: attestazione
SOA, ricevuta ANAC, PDF DGUE prodotto dalla piattaforma e offerta economica
Sintel. Il DGUE XML è collegato alla v4. Lo ZIP 309a0e50 resta uno snapshot
storico con la v2; nessun pacchetto precedente è stato sovrascritto.

Il confronto con la Request aggiunge provenienza ai rilievi e mantiene la
revisione 1 del contratto di validazione esistente. Non cambia severità,
regole, condizioni di consegna o esito europeo. Il formato del confronto ha
una propria revisione. Controlli e consegna del DGUE v4 restano attuali anche
riaprendo la scheda; il rilievo sulla dimensione aziendale ha una spiegazione
italiana e conserva il messaggio tecnico integrale nei dettagli.

Riscontri privati: `eligibility-final-report.json`, `dgue-v3-handoff.json`,
`dgue-v3-semantic-comparison.json` e `dgue-sintel-local-check.json`.
Verifiche eseguite: 52 test server; suite Gare con 202 test; cinque test mirati
sulla revisione dopo l’aggiunta del confronto; lint dei file coinvolti e diff
senza errori di whitespace. Riapertura UI del DGUE e checklist del lotto provate.

## Secondo riscontro delle fonti e guida ai controlli

XML e PDF Request sono stati riscaricati dalla medesima pagina pubblica. Le
impronte SHA-256 coincidono con gli originali locali. Il PDF a pagina 1 mostra
226307791, come il ContractFolderID XML; la pagina 2 riporta Comune, lavori e
LOT-0001 coerenti. La pagina pubblica e il disciplinare riportano 226307971.
Non è stato ottenuto un chiarimento ufficiale; il riferimento non è corretto
automaticamente. `chiarimento-codici-BOZZA.txt` è soltanto una bozza locale,
mai inviata. Riscontri in `code-reconciliation-report.json` e
`source-recheck/provenance.json`, nella directory privata.

L’allegato pubblico `prog.esecutivo.zip` supera 40 MB. Nessun archivio parziale
è stato salvato; con il disco quasi pieno non sono stati estratti o analizzati
gli elaborati. Il controllo sul progetto completo resta aperto.

La valutazione filtra ora i medesimi controlli in tre gruppi, senza cambiare
stati o nascondere funzioni: Fonti e codici (2 aperti), Impresa e requisiti
(7 aperti), Adempimenti e documenti (4 aperti, più due controlli già riscontrati
come non applicabili alla presentazione). Il filtro è nel parametro URL
`controlli`; “Tutti” ripristina i 15 controlli del lotto/ambito selezionato.
Le tre viste sono state provate nella UI. La pagina finale è su Fonti e codici.

La revisione spiega i rilievi per famiglia e conserva i dettagli integrali.
Il confronto delle versioni include ora identità, lotti e gruppi ripetuti:
per la v4 mostra un solo valore cambiato, Dimensione aziendale: Vuoto → MICRO.
Sono rimaste invariate le 47 risposte salvate, come verificato nel confronto
semantico locale. Riscontri in `dgue-v4-semantic-comparison.json`,
`dgue-v4-current-check.json`, `dgue-v4-handoff.json` e
`eligibility-final-report.json`. Quattro consegne correnti, zero firme,
zero approvazioni e zero presentazioni; nessun nuovo ZIP esportato.

Verifiche di questo passaggio: 55 test server e 205 test della suite Gare
superati; suite mirata revisione/desk ripetuta dopo il confronto esteso.
Lint senza errori; tre avvisi preesistenti sugli effect di DguePanel restano
separati dalle modifiche di questo passaggio. Nessun push o deploy.

## Percorso dei tredici controlli

La valutazione ora propone “Un controllo alla volta”, con posizione 1–13,
scelta diretta, precedente e successivo. L’ordine parte da coerenza delle fonti
e progetto, prosegue con qualificazione/firmatario e condizioni dell’impresa,
poi adempimenti e documenti. La navigazione cambia solo i parametri URL
`controllo` e `controlli`: non aggiorna esiti, prove o approvazioni.
“Elenco completo” conserva tutti i 15 controlli, inclusi i due già riscontrati
come non applicabili alla fase. Il filtro per lotto continua a includere le
condizioni comuni. Ogni passo espone il riscontro atteso e la fonte da leggere.

In questa vista le altre attività restano raccolte nel pannello laterale.
L’avvio AI rimane disponibile per le gare senza requisiti; in caso di errore
il recupero “Ricarica controlli” resta visibile anche in modalità guidata.

Il modulo di verifica mostra prima esito, prova e nota; condizione, ambito e
fonte rimangono modificabili in un pannello espandibile. Sono conservati anche
i tipi non più elencati e l’ambito di un lotto fuori selezione: un salvataggio
non li sostituisce automaticamente con il primo valore della lista.

Prova UI: aperto il disciplinare a pagina 5, annotato sul controllo dei codici
il canale Comunicazioni procedura e il termine previsto dalla fonte, mantenendo
“da_verificare”. Il confronto prima/dopo registra soltanto nota e revisione;
tipo coerenza_fonti, lotto, pagina, citazione e tutti gli altri campi sono
invariati. Percorsi tutti i 13 punti, testati indietro, salto diretto ed elenco
completo. I 13 controlli restano aperti e le quattro consegne restano correnti.
Riscontri privati in `walkthrough-before.json`, `walkthrough-after.json` e
`walkthrough-report.json`.

Il disco pieno aveva provocato errori I/O nel laboratorio Colima. Sono state
rimosse soltanto due vecchie cache di aggiornamento Codex del 17–18 novembre,
verificate non in uso, recuperando circa 4 GB. Il profilo locale eic-gare è
stato riavviato senza reset o migrazioni: database, auth e storage sono tornati
healthy; record e consegne verificati. Le vecchie immagini PNG intermedie delle
revisioni precedenti sono state rimosse, conservando originali, bozze, PDF e
le anteprime dell’ultima revisione. Nessun dato di produzione o Commessa toccato.

Verifiche finali del percorso: 42 file e 212 test Gare superati; lint dei sette
file interessati senza errori e `git diff --check` superato.

## Spazi e testi delle schede Gare

Ritmo comune in `gare-refinement.css`: intestazioni compatte, titoli e metadati
più leggibili, descrizioni brevi, controlli di documenti e attività allineati.
Non sono stati modificati dati, operazioni, criteri degli atti o contenuti dei file.
La testata della fase passa da 64 a 32 px; la sintesi AI da circa 192 a 157 px.
Prova browser su ricerca (filtro e azzeramento), pipeline, fascicolo, agenda,
archivio, valutazione, documenti, attività, preparazione, DGUE, revisione e checklist.
A 390 px: nessuno scorrimento orizzontale della pagina; campi verificati a 16 px
e altezza minima 40 px. Vista ripristinata e localhost lasciato sulla preparazione.

212 test Gare superati; ripetuti i test della ricerca dopo la correzione del
singolare. Lint senza errori: sei avvisi già presenti nei tre componenti DGUE,
moduli e revisione, verificati anche sulle copie precedenti. Tre aspettative
di testo aggiornate nei test; invariate le verifiche su dati e azioni.
Report privato: `/tmp/eic-gare-typography-20261126/report.json`.
Nessun push o deploy; file Commesse verificato invariato.

## Prova completa con la nuova grafica

Provato nel browser il percorso Cerca gare → pipeline → Valuta/fonti → analisi AI
esistente → tre moduli → DGUE → revisione. Nessuna nuova importazione duplicata,
analisi, generazione o consegna: ritrovate e controllate le quattro bozze correnti.

Corretto il percorso: le bozze salvate sono subito visibili, mentre la compilazione
di lavoro precedente resta separata e conservata. “Riprendi dati” apre la singola
bozza con operatore, valori e fonti propri. I tre moduli riaprono rispettivamente
101/101, 20/20 e 17/17 campi valorizzati. La compatibilità del profilo DGUE non è
più presentata come un campo mancante nei moduli; i questionari JSON parziali non
contano come bozze di offerta. I rilievi storici dell’analisi restano consultabili.

Il controllo DGUE senza modifiche ora chiama case-check senza case-save: nella
prova reale la revisione del caso è rimasta 5. In caso di modifiche, il salvataggio
precede ancora il controllo, con i vincoli di concorrenza esistenti. Controllo
risposte: 47 complete, 139 non attive, zero da risolvere. Rieseguiti i controlli di
tutti e quattro i file: tre rapporti passed e DGUE attention, senza blocchi
tecnici e senza attestare compatibilità Sintel o ammissibilità.

Confronto DB prima/dopo: documenti, requisiti e caso invariati; quattro consegne
ancora attuali; nessuna presentazione. Restano aperte tredici verifiche reali.
43 file e 218 test Gare superati; lint senza errori (cinque avvisi preesistenti).
A 390 px le tre bozze sono disponibili senza overflow e la vista di lavoro
precedente resta chiusa inizialmente. Commesse invariate; nessun push o deploy.
Report privati: flow-new-ui-before.json, flow-new-ui-after.json e
flow-new-ui-report.json nella directory del laboratorio.

## Recupero dei blocchi nei casi complessi

Riprodotte sette regressioni prima delle correzioni: valori dei moduli trascinati
al cambio operatore; busta e firma richiesta azzerate ricaricando un modello;
collegamento a un operatore inesistente aperto sul soggetto predefinito;
conflitto DGUE senza recupero; errore del piano senza pulsante per riprovare
nella preparazione; errore delle consegne non ricaricato; vista di preparazione
non riconosciuta senza contenuti.

Le compilazioni di lavoro sono ora distinte per operatore, con ripristino della
selezione più recente. Le correzioni di una bozza restano vincolate al suo soggetto.
Il ricaricamento dei modelli conserva busta, firma richiesta e valori già inseriti,
richiedendo di nuovo la conferma prima della generazione. I collegamenti non
validi offrono un ritorno esplicito alla scelta corretta.

Il recupero di un conflitto DGUE conserva una copia separata e scaricabile dei
valori locali prima di aprire la revisione corrente dello stesso caso e Request.
Se lo spazio del browser è esaurito o il servizio non risponde, non sostituisce
i valori in compilazione. Non unisce dichiarazioni automaticamente e non salva
o genera una Response durante il recupero. Gli errori del piano e delle consegne
mostrano il pulsante di ricaricamento anche nelle viste compatte; il tentativo
ricarica entrambe le letture e non avvia analisi AI.

Verifiche: sette regressioni riprodotte, nove nuovi scenari inclusi i due casi
di recupero senza spazio/collegamento. Suite Gare: 43 file e 227 test superati.
Lint dei componenti e test interessati: zero errori, quattro avvisi preesistenti.
Controllo browser su Castelcovati: tre bozze salvate, domanda 101/101 campi,
recupero operatore inesistente, vista AI di ripiego, DGUE del soggetto corretto
e quattro documenti ancora visibili in revisione.

Confronto locale in sola lettura: documenti, requisiti e caso DGUE invariati
(revisione 5), quattro consegne attuali, tredici verifiche aperte, nessuna
presentazione. Compatibilità Sintel ancora da verificare. Commesse invariate;
nessuna firma, invio, push o deploy. Riscontri e copie dei file prima degli
interventi in `/tmp/eic-gare-hardening-20261126/`.


## Concorrenza e interruzioni reali — 28 novembre

Collaudo concluso con due worker e sessioni indipendenti sul database locale:
18 scenari HTTP reali superati, oltre a 428 test di regressione e due suite SQL.
Report, metodo, limiti e comando di riproduzione in
[CONCORRENZA-2026-11-28.md](CONCORRENZA-2026-11-28.md).
Le fixture QA sono conservate in archivio; Castelcovati è invariata.

## Job AI, concorrenza e recupero — 28 novembre

Completato anche il collaudo dei job AI e della preparazione coordinata:
24 scenari HTTP con processi e PostgreSQL reali, inferenza locale controllata,
445 test automatici e revisione indipendente favorevole. Nessun credito
OpenRouter consumato. Migrazioni 04 e 05 applicate soltanto al laboratorio;
worker ordinario aggiornato su 9091, gestionale su 5173.

Metodo, comando ripetibile e limiti in
[AI-CONCORRENZA-2026-11-28.md](AI-CONCORRENZA-2026-11-28.md);
[revisione indipendente](AI-REVIEW-2026-11-28.md).
Castelcovati mantiene quattro documenti consegnati al revisore e DGUE revisione 5.
Nessun push, deploy, firma o invio; Commesse invariate.

## Prova con Ollama reale — 28 novembre

Completata su una copia distinta di Castelcovati con i sette originali invariati.
SIGKILL durante l'analisi, ripresa dopo la lease reale e annullamento/ripresa dopo
il salvataggio hanno conservato il lavoro. Il ciclo finale con Qwen locale è
arrivato alla revisione in circa 80 secondi: tre moduli, 13 valori proposti e
inventario DGUE di 186 domande. Nessuna firma, invio o acquisto.

Corretti formato JSON del modello, lettura Word con testo rasterizzato,
classificazione prudente delle proposte e riuso della cache storica. Passati
457 test e ripetuta la regressione di 24 scenari con modello controllato.
Vedi [AI-REALE-2026-11-28.md](AI-REALE-2026-11-28.md) e
[revisione indipendente](AI-REALE-REVIEW-2026-11-28.md).
