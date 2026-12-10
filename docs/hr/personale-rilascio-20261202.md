# Rilascio HR integrato — 2 dicembre 2026

Il rilascio completa registro ore, presenze mensili, controllo delle anagrafiche e documenti del personale. La schermata mostra un solo menu Scarica, controlli mensili accessibili dallo stato e un confronto HR/cantiere limitato alle stesse giornate. Le ore senza nominativo restano in un solo riepilogo espandibile.

## Integrazione e verifica

Copia isolata dall’ultimo main `0da643570b9dc63954f77cb2fb012128d22bec0f`: 38 commit successivi alla base del lavoro HR originale. Integrazione a tre versioni senza conflitti; worktree originale e lavoro delle altre sessioni preservati. La procedura CI include ora 68 suite HR e dipendenze operative nel job già utilizzato per personale e tesoreria.

| Verifica | Esito |
| --- | --- |
| Regressioni su main integrato | 91 suite, 961 test passati |
| TypeScript generale | 0 errori, soglia invariata a 0 |
| TypeScript della correzione timbrature e dipendenze | 0 errori |
| Lint generale | 0 nuove violazioni per file/regola; rimangono errori e avvisi pregressi |
| Funzioni server dei rapportini | Deno check passato, dipendenze dalla cache |
| Build integrata | Passata; 248/248 rotte prerenderizzate, 249 HTML verificati, 0 errori |
| Browser e file della fase UI | 10 verifiche e cinque download nativi, compreso controllo a 375 CSS px |
| Browser con backend reale | Prospetto completo e download PDF/Excel, nessun errore JavaScript |

Il controllo generale dei tipi è stato avviato prima dell’ultima correzione della query; quest’ultima e i relativi test hanno una verifica mirata separata. Il controllo generale definitivo viene nuovamente eseguito dalla CI sul commit di pubblicazione.

## Correzione del timeout reale

La richiesta autenticata delle timbrature di settembre su Demo Azienda 2 terminava con HTTP 500 e `statement timeout`, osservato dopo 10,82 secondi. Il collaudo precedente con la copia locale non certificava questa lettura online.

Il prospetto usa ora `hr_timbrature_mensili`: lettura paginata delle sole sei colonne necessarie, con controlli su sessione, azienda effettiva, permesso persone, utenti bloccati ed esterni. Non vengono esposti posizione, indirizzi IP o altre colonne. Il periodo deve restare nello stesso mese; la pagina ha un massimo di 500 righe, ordinate per data, ora e ID. L’errore di una pagina non produce un risultato parziale apparentemente valido.

Prova con account reale Demo Azienda 2, backend Supabase online e scritture aziendali bloccate: cinque risposte HTTP 200, 500+500+500+500+220 righe. Le risposte delle cinque pagine sono arrivate fra 2,85 e 3,54 secondi dal ricaricamento dell’intera pagina; questi tempi includono l’avvio della pagina e non costituiscono un benchmark isolato del database. Il controllo mensile ha risposto a 5,66 secondi. Risultati: 46 persone, 1.061 giornate, 7.871,25 ore HR, 3.296 ore cantiere approvate e 171 controlli da verificare. Nessuna correzione della demo online è stata applicata per ottenere questi esiti.

La differenza rispetto alle 7.868,93 ore del precedente collaudo dipende dalla rettifica di sola prova nella copia locale: non è un’alterazione effettuata ai dati aziendali durante il rilascio.

## Database e integrità dei dati

Migrazione `20290730100000_hr_registro_mensile_economia.sql`, digest finale `6c9fcec8d50de53e64ff5c128735805ae42ef1f29b0ed72bb00e309ce97bea89`. La migrazione già verificata è stata estesa con la lettura sicura delle timbrature. Le quattro proposte SQL restano coerenti con le rispettive sezioni.

Applicazione atomica del solo schema HR, con lock timeout 3 secondi e statement timeout 60 secondi, e registrazione della versione esatta nella cronologia. Non sono state rieseguite altre migrazioni né eseguiti seed o bonifiche. Le nuove colonne sono nullable senza default e le tabelle tecniche private nascono vuote. Non sono stati aggiunti indici né modificate policy commerciali di altre attività.

Sono state conservate le definizioni precedenti di nove funzioni, dei trigger e dei permessi interessati, senza esportare righe aziendali. Gli errori 502 temporanei dell’API di gestione Supabase successivi all’applicazione non hanno causato una riesecuzione: l’esito è stato verificato tramite la cronologia PostgreSQL e le letture autenticate reali.

Otto migrazioni commerciali applicate da altre attività risultano presenti nel database e assenti da questo main. Non sono state importate né riapplicate nel rilascio HR: la loro verifica e pubblicazione restano di competenza della relativa attività. L’allineamento qui attestato riguarda il codice HR integrato con main e la sua migrazione.

## Rischi e limiti residui

- L’audit del lockfile, identico a main, segnala 15 advisory (13 high, 2 moderate) su `tar` e `terser`, già presenti nelle dipendenze degli strumenti Capacitor e di compilazione/minificazione. Il rilascio HR non modifica dipendenze. Non viene dichiarato un audit globale privo di advisory; l’aggiornamento di questi strumenti richiede la propria verifica di compatibilità.
- Gli elementi del controllo mensile sono casi da verificare, non errori amministrativi automaticamente accertati. Il mese della demo rimane aperto e da verificare.
- Le prove di scrittura, rettifica e concorrenza sono isolate su dati sintetici. Il collaudo aziendale online esegue soltanto letture e download.
- Chromium è verificato; le verifiche WebKit delle fasi precedenti sono documentate nei rispettivi report. Non viene dichiarata una nuova prova completa Firefox.

## Pubblicazione e ripristino

La pubblicazione segue la pipeline verificata su main: compilazione dell’artefatto con configurazione di produzione, controlli, deploy delle funzioni server e successiva pubblicazione dell’artefatto su Cloudflare. Nessuna preview Cloudflare e nessun caricamento del `dist` locale di collaudo.

In caso di necessità, ripubblicare l’ultimo frontend verificato e le precedenti funzioni server; le colonne facoltative e i nuovi helper inutilizzati possono restare senza alterare dati. Per un eventuale ripristino dello schema usare le definizioni salvate e verificare le scritture intervenute nel frattempo: non eliminare le tabelle tecniche se hanno già acquisito dati. Non eseguire un rollback indiscriminato della cronologia o delle modifiche delle altre attività.

Evidenze e stato finale della pubblicazione: `/Users/andriciuc/outputs/hr-pubblicazione-20261202/`. I report delle precedenti fasi descrivono lo stato locale al momento di ciascuna verifica e non costituiscono dichiarazioni sul successivo deploy.

## Correzioni dopo il primo controllo remoto

La prima verifica remota del commit `ce6eebc9e` ha fermato la pubblicazione dell’interfaccia. Le verifiche di compilazione, tipi, database e personale sono passate; la suite OCR e quella generale hanno rilevato nuove frasi HR senza traduzione. La verifica cantieri ha inoltre rilevato che il test unitario dei costi della commessa non isolava il nuovo pannello HR e lo avviava senza il contesto di autenticazione.

Sono state aggiunte 413 frasi in ciascuno degli otto dizionari, per 3.304 voci. Le varianti argentina e peruviana ereditano lo spagnolo. Una nuova verifica controlla disponibilità dei testi e conservazione dei segnaposto nelle dieci varianti; nessuna soglia del cricchetto è stata alzata. Verifiche locali della correzione: 66 test di lingua passati, suite OCR completa con 63 file e 946 test passati, 18 test dei due pannelli economici passati. Il test esistente dei costi mantiene tutte le asserzioni e aggiunge il controllo del collegamento del pannello alla stessa commessa; il nuovo pannello conserva i propri test dedicati.

Queste correzioni riguardano traduzioni e collaudo: non richiedono ulteriori modifiche allo schema o ai dati. Il nuovo commit ripete l’intera pipeline prima della pubblicazione frontend.
