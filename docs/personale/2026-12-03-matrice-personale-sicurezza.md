# Personale, sicurezza e Cassa Edile — analisi iniziale

> Documento storico della prima fase. L’autorizzazione successiva e lo stato del rilascio sono in [Collaudo del rilascio](2026-12-03-collaudo-rilascio.md). I punti aperti sotto descrivono lo stato iniziale, non quello finale.

Base: `c6f2bb4cf`, copia locale `edilizia-whatsapp-ux-20261203`. Le modifiche precedenti a WhatsApp, testata e pipeline sono presenti e vanno preservate. Nessun push, deploy o invio a persone/enti è autorizzato da questo intervento locale.

La richiesta operativa è il testo incollato “Personale, sicurezza e Cassa Edile”. I due master allegati sono riferimenti di metodo; non sono una nuova autorizzazione a pubblicare, contattare persone o modificare la produzione.

| Requisito | Esistente | Limite accertato / verifica | Intervento previsto | Accettazione |
|---|---|---|---|---|
| Identità anche senza account | hr_profili.employee_id/user_id; controlli anagrafiche | Profili organizzativi e dipendenti hanno schede diverse | Riutilizzare hr_profilo_id; niente nuovi account impliciti | Persona senza user_id apre il fascicolo corretto |
| CCNL e saldi | hr_profili; RPC richieste atomiche; calendario lavorativo | Ferie in giorni, parametri correnti; nessuna versione contrattuale nella scheda | Versioni con decorrenza e calendario in minuti, percorsi legacy conservati | Commercio e Metalmeccanici non cambiano; nessun saldo inventato |
| Causali edili | ferie/permesso/rol | Mancano non retribuito giustificato e virtuale distinto | Catalogo esplicito, virtuale da configurare escluso dalla contabilità | Nessuna trasformazione automatica in ROL |
| Richiesta → consuntivo | hr_update_richiesta_stato e snapshot calendario | Verificare calendario individuale ed effetti una sola volta | Estendere solo il percorso contrattuale configurato | Revoca e retry non alterano due volte i saldi |
| Scheda unica | HrProfiloSheet con anagrafica, ruolo, documenti, assenze | Ruolo e assenze nascosti su telefono; manca riepilogo sicurezza | Scheda ampia e sezioni raggiungibili anche su telefono | Criticità portano alla sezione corretta |
| Documenti | hr_documenti; bucket privato; URL firmati | calcStato(null) significa sempre senza scadenza; aggiornamento sovrascrive il record | Separare ignoto/non applicabile, verifica e versioni | File mancante o lettura fallita mai verde |
| Formazione | QualificheAddetto, requisitiAddetti, fonti versionate | Integrare nella scheda; niente equivalenza con corsi sul gestionale | Riutilizzare registrazioni e fonti HR | Requisiti contestuali, non tutti i corsi a tutti |
| Idoneità | categorie visita_medica/idoneita | La data non è un giudizio; non dedurre idoneità dalla prenotazione | Evidenza professionale e permessi dedicati | Nessuna diagnosi o giudizio automatico |
| Semaforo | quadroDocumentale, fascicolo, requisitiAddetti | Verificare collegamento HR e indisponibilità dati | Valutazione condivisa per contesto e periodo | Distinguere verificato, attenzione, mancante, ignoto, non applicabile |
| Avvisi | hr-check-scadenze e cron esistente | Verificare deduplica, destinatari e chiusura rinnovi | Riutilizzare processo server, test senza invii esterni | Avviso persistente anche ad app chiusa |
| DPI | gestione consegne/versioni, identità canoniche, impronta verbali | Verificare stampa/upload/reaccesso/file reale; collegare HR | Riutilizzare registro e moduli esistenti | Generato non significa firmato; omonimi isolati |
| Fascicolo PDF | FascicoloDocumenti e fonti sicurezza | Verificare PDF unico con allegati e selezione privacy | Riutilizzare motore e fonti, anteprima/esclusioni | Allegato illeggibile segnalato per nome; originale conservato |
| Ore ed eventi | Registro mensile, presenze, assenze, chiusure | Evento malattia e competenze mensili da verificare | Identità evento stabile, ripartizione per periodo | Nessuna duplicazione tra richieste e ore consuntive |
| Paghe/Cassa | HrExportDialog, pacchetti PDF/CSV/XLSX | Export generico non è denuncia MUT/DUE; mancano Cassa/tracciato confermati | Mapping versionato e anomalie; ufficiale solo dopo verifica | Nessuna falsa dichiarazione di invio/importazione |
| Accessi | RLS HR, storage protetto, permessi persone/sicurezza | Nuovi flussi richiedono test per ruolo e tenant | Riuso controlli server e test avversari | Collegamenti diretti ad altra azienda negati |

## Vincoli e punti aperti

- Chiarimento dell’utente: non esiste una configurazione unica, dipende da ogni azienda. CCNL, versione, Cassa e piattaforma devono quindi essere configurabili per azienda/persona e periodo. Nessuna integrazione ufficiale viene presunta.
- Docker CLI presente: riavviata l’istanza locale Lima già installata. Le migrazioni nuove non vanno applicate al database di produzione per aggirare i limiti locali. Per la configurazione contratti, il trasporto locale riutilizza il modello del progetto: archivio SQLite privato, autenticazione e permessi aziendali verificati sul servizio esistente. La migrazione di produzione è separata e provata su PostgreSQL PGlite; non è stata applicata online.
- Test SQL disponibili su PostgreSQL PGlite; da distinguere dal collaudo di file reali su archivio persistente.
- La build completa del progetto supera le risorse pratiche di questo Mac da 8 GB. Verifiche mirate e limiti devono essere dichiarati senza sostenere che la build completa sia passata.

## Fonti consultate il 3 dicembre 2026

- Ministero del Lavoro: pagina ufficiale Accordo Stato-Regioni 17 aprile 2025, con pubblicazione e FAQ: https://www.lavoro.gov.it/temi-e-priorita/salute-e-sicurezza/focus/pagine/accordo-stato-regioni-del-17042025-materia-di-formazione
- Garante: provvedimento 16 gennaio 2025 n. 10, docweb 10111106: https://www.garanteprivacy.it/web/guest/home/docweb/-/docweb-display/docweb/10111106
- Specifiche MUT 2.3.6 citate dalla richiesta: URL non accessibile al browser di ricerca; la disponibilità e l’applicabilità alla Cassa restano da verificare. Nessuna integrazione ufficiale dichiarata sulla sola base del riferimento.

## Fase 1 — implementata e verificata in locale

- Nuove anagrafiche: il modulo e la mutazione non assegnano più CCNL, nazionalità, orario, ferie o permessi non comunicati. Lo zero esplicito e i giorni lavorativi forniti vengono conservati. I record esistenti non vengono riscritti.
- Scheda HR: tab Contratto con modello per azienda e versioni individuali, decorrenza, qualifica esplicita, livello, integrativo e calendario in minuti interi. Ruolo e Assenze raggiungibili anche su telefono. La versione futura è distinta da quella valida oggi, calcolata in Europe/Rome.
- Persistenza locale SQLite su disco; ogni accesso verifica sessione e permesso sul servizio esistente. Approvazione di modifica necessaria anche sul server; nessun ruolo elevato usato. Storico append-only, retry con identità stabile e controllo delle revisioni concorrenti. Migrazione PostgreSQL equivalente preparata e provata localmente; NON applicata online.
- Calendario: motore puro per decorrenze azienda/persona, giorni individuali ed eccezioni, senza otto ore implicite; distinguibili destinazioni Cassa per cantiere/periodo e anomalie di esportazione. Il motore NON è ancora collegato ai saldi o agli export esistenti.
- Documenti nella scheda: data invalida, percorso file assente e scadenza ignota non vengono presentati come documento valido. La presenza di un percorso NON dimostra che il file esista: verifica storage e versionamento restano da completare.

### Evidenza browser su dati inventati

Gestionale reale su `http://127.0.0.1:8087`, Demo Azienda 2, profilo già esistente “Matteo DEMO Rossi”. Salvato soltanto nell’archivio locale il riferimento “SIMULAZIONE LOCALE — Edilizia / Scenario inventato QA 03/12/2026”, decorrenza 01/12/2026, calendario `[0,240,300,240,300,240,0]`. Chiusura scheda, ricaricamento completo e riapertura confermano versione 1 e storico. Nessun dato contrattuale reale, saldo o record remoto è stato modificato.

La prova ha rilevato che l’inserimento della data non aggiornava il modello durante l’input: corretto e riprovato con salvataggio riuscito. Il modulo viene disabilitato durante la scrittura. La qualifica non è più precompilata.

### Collaudo e limiti della fase

- PostgreSQL PGlite: append, retry, payload differente, concorrenza, divieto di cancellazione, azienda errata, sola lettura, calendari frazionari, eccezioni con date inesistenti o minuti invalidi.
- SQLite reale su file temporaneo: riapertura a freddo, isolamento azienda/persona, modello aziendale, revisioni, retry anche con ordine diverso delle chiavi JSON.
- Test UI: data, qualifica, calendario, versione futura, sola lettura, campi bloccati durante salvataggio. Test della mutazione di creazione, non soltanto della costante di default.
- Controllo consolidato: 11 file Vitest, 72 test passati; test Node dello store persistente passato (1 ulteriore scenario). Log locali `/tmp/personale-checks-consolidated.log` e `/tmp/personale-store.log`.
- TypeScript mirato passato; lint dei nuovi moduli frontend passato. La configurazione ESLint corrente non include i file dev `.mts`, che sono controllati da TypeScript e dal test Node dello store.
- Docker avviato solo per valutare l’infrastruttura locale, nessun container usato: ripristinata l’istanza Lima nello stato spento iniziale per recuperare memoria.

### Parti ancora aperte — non dichiarate complete

Integrazione causali/saldi in minuti con richieste e consuntivo; configurazione persistente Cassa e mapping ufficiali per cantiere/periodo; versioni documentali e verifica effettiva dei file; riepilogo contestuale formazione/idoneità/DPI nella scheda; deduplica robusta e collaudo degli avvisi senza invii esterni; fascicolo PDF con allegati reali; snapshot e verifiche export completi; collaudo end-to-end degli scenari residui. La build completa resta non verificata per i limiti di memoria già descritti.
