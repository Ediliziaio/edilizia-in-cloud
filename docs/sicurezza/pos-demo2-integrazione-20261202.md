# POS — verifica d’integrazione su Demo Azienda 2

2 dicembre 2026. Questa fase sostituisce il laboratorio sintetico come riferimento per il controllo delle schermate: è stata usata l’applicazione completa con l’account effettivo `company_admin` di **Demo Azienda 2 S.r.l.**, i suoi dati e il backend reale del gestionale. Nessuna modifica ai documenti aziendali, approvazione, creazione, migrazione, chiamata AI, commit, push o deploy è stata eseguita.

## Ambiente effettivamente verificato

Il browser di collaudo già utilizzato per la demo aveva perso l’accesso. L’utente ha effettuato nuovamente il login. La vecchia configurazione del browser è stata sostituita da una guardia che lascia passare autenticazione e letture, ma blocca le scritture aziendali e le elaborazioni AI. Nessuna credenziale è stata letta da file o riportata nei risultati.

È stata prima osservata l’app completa già in esecuzione sulla porta49514. Poi, nella stessa finestra e con la stessa sessione, le sole richieste del frontend locale sono state indirizzate al worktree POS aggiornato, servito sulla49521. Non sono state sostituite risposte REST, dati, permessi, hook o autenticazione con fixture. Le letture sono passate dal normale client Supabase e dalle API reali, con l’utente effettivamente autorizzato. L’indirizzo della finestra resta49514 per conservare la sessione: ciò non significa che il nuovo frontend sia stato pubblicato online o che tutte le finestre su49514 usino il codice nuovo.

Il riferimento remoto di main è stato verificato con lettura del repository: `c555bbd947d9fe186b3e1b90f15310aa07eb663c`. I file dei percorsi POS, della pagina Sicurezza cantiere, di usePos, delle route aziendali e di FeatureRoute non hanno differenze tra la base del worktree e quel main, prima delle nostre modifiche. Non è stato eseguito un rebase generale né incorporato il lavoro estraneo di altre sessioni. Tutte le modifiche POS precedenti sono conservate, senza commit.

## Dati e percorso reale

La lista della demo contiene **20 POS:19 bozze e1 approvato**. È stata aperta la bozza della commessa **DEMO-COLLAUDO-RIST-191126 — Ristrutturazione completa appartamento85m²**, con10 fasi reali.

Il lettore nativo non ha trovato un computo leggibile collegato a quella commessa. Una seconda lettura, limitata alle commesse già collegate ai20 POS della demo e ai computi in stato di estrazione `review/completed`, non ha trovato computi utilizzabili. Questa osservazione non prova che l’intera azienda sia priva di computi o allegati; identifica il dataset disponibile per questo percorso. La prova positiva di accorpamento su computo resta quella sintetica precedente, non viene presentata come avvenuta inDemo2.

Dall’editor reale sono state selezionate **Demolizioni e rimozioni** e **Impianto idraulico**, assegnate all’impresa del POS e inserite mediante il pulsante esistente. Sono rimaste proposte da verificare. La modifica è esistita soltanto nella bozza in memoria: il tentativo di autosalvataggio è stato fermato dalla guardia di collaudo e l’editor ha mantenuto la bozza con il relativo avviso, senza perderla.

I pulsanti nativi dell’anteprima dal vivo hanno scaricato il PDF di15 pagine e il DOCX della bozza contenente le due fasi. I testi di entrambe sono presenti nei file; autore PDF `Demo Azienda 2 S.r.l.`. Il DOCX è stato anche aperto in LibreOffice:11 pagine convertite, entrambe le fasi presenti. Il PDF è una bozza non approvata, con campi ancora da completare. Non sostituisce il documento originale online.

Il contenuto JSON originale e `updated_at` sono stati confrontati prima e dopo: **identici**, ultimo aggiornamento `2026-11-23T15:09:19.815876+00:00`. Anche i dialoghi **Nuovo POS** e **Prepara la bozza POS** sono stati aperti e annullati senza creazioni o applicazioni.

## Disallineamenti individuati e correzioni

| Problema | Evidenza | Intervento effettivo | Stato |
|---|---|---|---|
| Esportazione browser e server con modelli diversi | Risposta reale `anteprima_html`: layout11; frontend locale:13 | Errore di compatibilità distinto dal guasto tecnico; controllo prima del disegno; nessun ripiego verso vecchie azioni per versione incompatibile o azione sconosciuta | Corretto in locale, verificato con pulsante reale |
| Ripiego tecnico consentito senza prova della versione | Wrapper trasformava anche incompatibilità in errore generico di disegno | Il guasto tecnico porta la versione verificata; fallback consentito solo dopo handshake corrente. Worker in cache con messaggio incompatibile resta bloccato |51 test mirati, lint e tipi superati |
| Modalità anteprima del piano non visibile all’editor | Il wrapper intercettava click ma non montava il contesto già disponibile; autosave/tasti potevano scrivere | Provider esistente nel solo ramo preview di FeatureRoute; gate scrittura di PosEditor usato da precompilazione, autosave, tasti, approvazione e revisione |3 test con route ed editor reali; nessun cambio al piano della demo |
| Nuovi modelli personalizzati non supportati dallo schema online | Query di sola lettura: `42703`, `documento_template_fields.fonte_pos` inesistente | Verificata la necessità della migrazione locale già preparata nella fase2. Nessuna migrazione applicata | Prerequisito di rilascio, non dichiarato risolto |
| Nuovo controllo variazioni non riconosciuto dal servizio precedente | La nuova azione non è presente nel backend corrispondente a main | L’interfaccia conserva l’avviso di indisponibilità; non dichiara che le fonti siano aggiornate | Da allineare insieme al backend |
| Test guida dipendenti dai secondi reali | Nel run generale un timeout e due aspettative “nessun salvataggio” dopo oltre3secondi di CPU: l’autosave legittimo era partito | Controllo dell’orologio nei soli tre test multipasso; autosave reale e asserzioni di focus/contenuti/salvataggio mantenuti. Nessuna modifica ai timer del prodotto | Risultati definitivi nei log e in verifiche-finali.json |

Il caso PDF è stato riprovato premendo **PDF dalla versione salvata** contro il backend reale. Risultato: avviso esplicito di allineamento, nessun download e nessuna chiamata `anteprima_pdf` alternativa. I PDF già conservati restano documenti storici leggibili; il nuovo blocco riguarda la generazione incompatibile, non riscrive le emissioni precedenti.

## Copertura delle prove

| Flusso | Ambiente e ruolo | Evidenza | Esito e limite |
|---|---|---|---|
| Entrata in Sicurezza cantiere e listaPOS | App completa, account reale Demo2 | Screenshot e ricognizione DOM;20 POS reali | PASS |
| Apertura bozza esistente | App completa con REST reale | Snapshot della bozza e schermata editor | PASS; nessuna creazione |
| Apertura NuovoPOS e preparazione guidata | App completa | `verifica-dialoghi-reali.json` | PASS apertura/annullamento; creazione non eseguita |
| Caricamento fasi della commessa | Lettore/hook nativi con backend reale | `dati-letti-demo2.json`, schermata picker | PASS,10 fasi |
| Computo collegato e stato vuoto | Lettore nativo e query sui20 POS | `disponibilita-computi-demo2.json` | PASS stato vuoto; accorpamento positivo non provato su dati assenti |
| Inserimento2fasi e assegnazione | Editor reale aggiornato | `esito-editor-demo2.json` | PASS in memoria; persistenza online bloccata |
| Autosave fallito senza perdita della bozza | Editor reale, guardia collaudo | Avviso, bozza ancora esportabile, originale invariato | PASS del comportamento di errore; non equivale a salvataggio online riuscito |
| PDF/Word dal vivo | Esportatori nativi dell’editor | File scaricati e `verifica-esportazioni.json` | PASS; bozza di lavoro non approvata |
| PDF dalla versione salvata, server precedente | Pulsante e backend reali | `verifica-backend-versione.json` | PASS blocco compatibilità; nessun PDF alternativo |
| Preview del piano, legacy e Ctrl/Cmd+S | Route/provider/editor reali con confini mockati | `posEditorPreview.test.tsx`, revisione indipendente | PASS; piano aziendale reale non modificato |
| Layout mancante/precedente e guasti del Worker | Test isolati con motore PDF reale |51 test export | PASS; prenotazione liberata e fallback solo compatibile |
| Regressioni POS | Suite locale e file editor ricontrollato | Log test e verifiche finali | Distinti run originari e retest; nessuna somma dei test indipendenti sovrapposti |
| Integrità del record aziendale | Lettura effettiva prima/dopo | `verifica-record-immutato.json`, `verifica-schema-e-originale.json` | PASS, contenuto e timestamp identici |

## Prestazioni e condizioni

| Indicatore | Prima | Dopo | Interpretazione |
|---|---|---|---|
| Fonte della prova principale | Laboratorio con dataset sintetico | App completa, account e dati reali, backend live in sola lettura | Verifica collegamenti effettivi; non è uno staging separato |
| Modello PDF dal vivo / servizio remoto | Versione13/11 potevano ripiegare silenziosamente | Incompatibilità bloccata e spiegata | Miglioramento di integrità, non accelerazione |
| Scritture in preview piano | Possibili attraverso timer/tasti |0nei test preview | Nessuna modifica al piano della demo per provarlo |
| Test multipasso con autosave | Asserzioni dipendenti dal carico CPU e dai3secondi reali | Orologio controllato e frame espliciti | Non cambia il ritardo dell’autosave nel prodotto |
| Accuratezza OCR o accorpamento su dati reali | Non misurata | Non misurata | Nessun computo leggibile nel sottoinsieme; nessuna percentuale inventata |

Non sono stati eseguiti benchmark di latenza del backend o test di carico sulle aziende. I tempi JSDOM risentono della contesa della macchina e non rappresentano tempi dell’interfaccia in produzione.

## Cosa resta prima di un rilascio

1. Pubblicare coerentemente frontend e funzione `genera-pos` con gli shared aggiornati: il servizio reale è ancora alla versione11. Il nuovo controllo impedisce che questa differenza venga nascosta.
2. Verificare e applicare la migrazione dei modelli POS già preparata, quando autorizzato il rilascio: la colonna `fonte_pos` è effettivamente assente online.
3. Aggiungere e provare la protezione dei salvataggi da client precedenti, già individuata nella fase di accorpamento. Il controllo versione PDF non protegge il salvataggio diretto del JSON.
4. Provare persistenza, rilettura e approvazione in un ambiente adeguato o su un record di collaudo esplicitamente autorizzato. In questa fase i documenti aziendali sono stati mantenuti immutati; non viene dichiarato superato un test che avrebbe richiesto scritture reali.
5. Per provare l’accorpamento suDemo2 serve un computo pertinente già presente o un caricamento di prova autorizzato; non sono stati creati dati per simulare un successo.

Le modifiche sono locali e non sono state pubblicate. La revisione indipendente è in `Revisione-indipendente.md`; i report dei due interventi sono `consegna-export.md` e `correzione-preview.md`. Il difetto lint già presente in FeatureRoute su main è documentato separatamente; non viene presentato come errore introdotto dal provider né nascosto dichiarando l’intero repository privo di problemi.


## Esito delle verifiche finali

- Suite complessiva:84 file,826 test. Il primo run ha concluso823 verdi e3 fallimenti nei test guida dipendenti dal tempo reale; gli altri83 file sono passati. Dopo aver corretto esclusivamente la gestione dell’orologio di quei test, il file editor completo è passato45/45, con un worker e senza warning. La copertura finale degli stessi826 casi è quindi positiva su questi due run; non viene dichiarato che il primo run sia stato verde.
- Revisione indipendente:54/54 casi mirati, sovrapposti alle suite principali. Non sono sommati al conteggio826.
- Controllo tipi integrato:exit0, editor, route, helper e test modificati inclusi. Lint dei file POS modificati:exit0. La sola regola preesistente `set-state-in-effect` di FeatureRoute è documentata come baseline su main, non introdotta dal nuovo ramo provider.
- Codice shared/backend invariato rispetto allo snapshot della fase precedente: i115 test Deno già superati si riferiscono agli stessi file; nessuna nuova esecuzione o nuova verifica del backend online viene attribuita a questo dato.
- Prove reali:4 controlli del percorso editor, blocco layout reale, due dialoghi aperti/annullati, verifica schema e verifica record invariato. Nessun successo di persistenza, creazione o approvazione online è stato simulato.

Il riepilogo macchina, le impronte delle sorgenti e il risultato della compilazione sono conservati in `verifiche-finali.json`. Il confronto con lo snapshot precedente è nel manifest. Il verdetto è **collaudo locale d’integrazione positivo per i flussi indicati; rilascio condizionato all’allineamento backend/schema e alla protezione dai vecchi client**.

Compilazione completa `build:fast`: **exit0**,13.522moduli; durata561.05secondi, picco RSS dell’albero build3439460352byte, nessun arresto del controllo risorse. Sono presenti gli avvisi di bundling delle dipendenze/import dinamici già osservati. Il bundle è solo di collaudo con configurazione fittizia: non va caricato in produzione. Nessun prerender SEO eseguito.

Sono passati anche **7test aggiuntivi** dei comportamenti esistenti di FeatureRoute/soft-open; separati dai826casi POS.
