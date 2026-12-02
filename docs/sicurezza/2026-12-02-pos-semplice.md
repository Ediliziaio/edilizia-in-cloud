# POS desktop: percorso di compilazione semplificato

2 dicembre 2026. Intervento locale nel worktree `pos-evoluzione-20261202`, senza commit, push, deploy, migrazioni o scritture aziendali.

## Risultato

La testata presenta due azioni principali: **Continua compilazione** e **PDF e Word**. Le azioni meno frequenti sono raccolte in **Altre azioni**. Un clic su Continua raggiunge il primo campo da completare senza passare dal dialogo di preparazione; durante la guida il pulsante diventa Prossima voce. Il contatore apre l’elenco completo delle verifiche. Una bozza pronta mantiene l’approvazione come azione principale; un documento approvato mantiene Nuova revisione.

La bozza apre inizialmente una sola sezione incompleta. La guida apre la destinazione pertinente; i contenuti restano montati e i valori non vengono cancellati comprimendo una sezione. La navigazione laterale, Apri tutto e Solo da fare restano disponibili. Firme e consegna si aprono quando servono; il loro salvataggio resta esplicito. I documenti approvati e in sola lettura conservano la lettura completa.

Rimossi il riquadro di avvio e la barra guida separata, che ripetevano azioni già disponibili. Le azioni di preparazione, confronto con l’app, riutilizzo e PDF salvato sono conservate nel menu. Il monitor delle variazioni mostra l’errore nel sommario; il comando Riprova si apre solo quando richiesto. Gli avvisi operativi di riesame non vengono nascosti. Aggiunte le traduzioni delle nuove etichette nelle otto lingue già supportate.

Le modifiche non cambiano validazioni tecniche, controlli PSC, permessi, autosave, concorrenza, firme o modello dati. La revisione indipendente è documentata separatamente.

## Copertura delle verifiche

| Area | Prova eseguita | Esito |
|---|---|---|
| Editor, autosave, anteprima e permessi | 3 file di integrazione: 46 + 9 + 3 test | 58/58 superati |
| Altre funzioni POS | 81 file, un worker, nessun accesso aziendale | 774/774 superati |
| Copertura POS complessiva | 84 file distinti, esecuzioni disgiunte | **832/832 superati**; ripetizioni mirate non sommate |
| Codice modificato | TypeScript integrato, lint componenti e test modificati, diff check | Superati |
| App completa Demo Azienda 2 | Account reale company_admin, backend reale, frontend del worktree, scritture bloccate | Avvio con un clic, campo focalizzato, sidebar, menu e dialoghi verificati |
| Tastiera e scorrimento desktop | Enter/Spazio sul sommario; geometria toolbar/sidebar; hit test | Superati: avviso consultabile, focus e offset corretti |
| Esportazione nativa della bozza | Download dal gestionale di PDF e DOCX | PDF di 9 pagine; prima pagina ispezionata; DOCX e XML validi |
| Integrità del documento demo | Confronto profondo contenuto e updated_at prima/dopo | Identici; nessuna modifica aziendale |
| PDF dalla versione salvata | Richiesta reale da menu al servizio online | Incompatibilità intercettata, nessun fallback legacy o download |

Le suite di integrazione hanno richiesto 161,19 secondi e le altre 81 suite 85,48 secondi. Sono durate di test, non tempi operativi dell’utente. Il primo ciclo di adattamento ha rilevato attese obsolete e un timeout di test; i test sono stati aggiornati mantenendo le asserzioni e l’autosave reale. Gli scenari complessi usano un clock controllato sotto i 3 secondi logici per non introdurre salvataggi accidentali durante la verifica. L’esecuzione finale è verde. La suite generale emette avvisi preesistenti di descrizione mancante per alcuni dialoghi di test; non si dichiara priva di warning. Nessuna nuova build completa in questa fase: è stata usata l’applicazione Vite completa, con verifica dei tipi, lint e test; la precedente build resta evidenza della fase precedente.

## Problemi individuati e stato

| Problema | Correzione / evidenza | Stato |
|---|---|---|
| Troppi comandi equivalenti nella testata | Due azioni principali e menu secondario | Risolto localmente |
| Accesso alla guida tramite preparazione intermedia | Continua compilazione raggiunge il campo con un clic | Risolto e provato nella demo |
| Troppe sezioni aperte insieme | Prima sezione incompleta; apertura mirata durante la guida | Risolto; conservazione dello stato testata |
| Focus perso annullando Prepara dal menu | Ritorno esplicito al pulsante Altre azioni | Risolto; test e browser positivi |
| PDF salvato occupato senza indicazione visibile dopo lo spostamento nel menu | Stato di avanzamento e annullamento nella testata | Risolto; test positivo |
| Barre sticky e titoli sovrapposti | Offset calcolato dall’altezza della testata e margini di scorrimento coerenti | Corretto; geometria e hit test browser positivi |
| Servizio PDF online ancora layout 11; frontend layout 13 | Errore di compatibilità esplicito; nessuna emissione alternativa | Blocco di rilascio preesistente, conservato |
| Campo fonte_pos assente nel database online nella fase precedente | Migrazione locale già preparata, non applicata | Da allineare nel rilascio; non modificato qui |
| Client precedenti potrebbero salvare JSON perdendo nuovi metadati delle fonti | Serve protezione server rispetto al formato delle versioni precedenti | Lavoro residuo preesistente, non risolto dalla semplificazione UX |

Il POS demo contiene dati mancanti: i file esportati sono **bozze non approvate**, non un POS tecnicamente completato. Non sono stati aggiunti dati fittizi per superare le verifiche. In questa commessa la fase precedente non aveva trovato un computo leggibile: il presente collaudo non certifica un accorpamento positivo su un computo aziendale reale.

## Misure e limiti delle conclusioni

| Misura | Riscontro | Limite |
|---|---|---|
| Avvio della compilazione | 1 clic, senza dialogo | Non misura minuti risparmiati |
| Sezioni aperte all’ingresso | 1 su 11 nella bozza demo | La sola lettura mantiene sezioni aperte |
| Azioni principali della bozza incompleta | 2 più menu Altre azioni | Il contatore delle verifiche resta cliccabile |
| Funzioni secondarie durante la guida | 6 voci accessibili nel menu | Visibilità e abilitazione dipendono dai permessi e dalle modifiche pendenti |
| Esportazioni reali | PDF e Word scaricati dalla bozza | Il PDF salvato remoto richiede ancora l’allineamento del servizio |
| Integrità aziendale | Contenuto e data originali invariati | Le scritture erano intenzionalmente bloccate nel browser di collaudo |
| Facilità d’uso | Ridotti passaggi e contemporaneità; verificati focus e raggiungibilità | Nessuno studio con utenti o percentuale di risparmio dichiarata |

## Evidenze e ripristino

Le evidenze sono in `/Users/andriciuc/outputs/pos-semplice-20261202`: screenshot finale, rapporti dei test e revisione indipendente, verifiche browser, PDF e Word della bozza. Il manifesto e l’archivio delle sorgenti conservano anche il lavoro locale precedente senza sovrascriverlo. Il riferimento precedente è il manifesto `pos-demo2-20261202`, SHA256 `6f263f8c6a9145989e66a4f6dee1f90d15b8c7be4924044f8db7af87cc78d543`.

Non essendoci rilascio o migrazione, non occorre ripristinare dati online. Per annullare esclusivamente questa fase, confrontare `phaseChangedFiles` con l’archivio della fase precedente; per i file allora identici a HEAD usare la base indicata nel manifesto. Non eseguire un reset generale: cancellerebbe anche i precedenti miglioramenti POS non ancora pubblicati. Prima del futuro rilascio vanno chiusi i tre blocchi di compatibilità indicati e ripetuti i controlli online pertinenti.
