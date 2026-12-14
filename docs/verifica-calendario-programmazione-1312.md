# Programmazione e Calendario lavori · 13 dicembre 2026

**Correzioni verificate in locale. Rilascio in attesa di prova integrata.** La nuova funzione programmazione_calendario è prevista per il pilota. In sua assenza (PGRST202 specifico) viene mantenuta la lettura storica con verifica delle commesse visibili e assegnate. Il conteggio per ID richiede la nuova funzione. Nessun ripiego in caso di accesso negato.

## Baseline e finale

| Metrica | Prima | Dopo |
|---|---|---|
| TypeScript mirato | 0 nella verifica precedente | 0 sul perimetro del calendario e dei test |
| Build locale Rolldown | 3 avvisi | 3 avvisi, directory esterna, import Sentry misto e dimensione dei bundle |
| Dimensione gzip del file Calendar | 60.499 byte | 61.115 byte |
| Occorrenze dei pattern tecnici della checklist in src | 3.155 | 3.154 |
| Vulnerabilità npm | non misurate, progetto con bun.lock | non misurate |
| File rimossi | 0 | 0 |
| Lighthouse prestazioni e accessibilità | non eseguito | non eseguito |

## Sicurezza e perimetro

Il primo test con la sola migrazione storica restituiva due interventi per una sola commessa autorizzata. La verifica in sola lettura dei metadati Supabase ha rilevato un dispatcher commerciale aggiuntivo. La simulazione iniziale non dimostra l’esposizione di dati reali. Nessun dato aziendale usato nel collaudo.

Il nuovo SQL preserva il dispatcher esistente e i due rami di lettura. Verifica utente, azienda, blocco, permessi, ordine, fonte, incarichi e soggetti collegati. Le regole di riga rimangono attive per il ramo limitato. I test ricostruiscono anche un dispatcher con una policy restrittiva su dati sintetici. Verificare in staging le autorizzazioni effettive sulle tabelle. In caso di diniego il client non tenta una seconda via. Durante la simulazione di ruoli amministrativi il riepilogo è disattivato per evitare di usare i permessi reali dell’amministratore.

## Bug corretti e comportamento

| Area | Correzione | Prova |
|---|---|---|
| Commesse | Controllo server per singola commessa, esclusione delle cancellate senza toccare lo storico | Due cantieri, uno consentito, poi zero dopo archiviazione |
| Calendario personale | Assegnatario, capomastro o incarico Campo, con chiave distinta per azienda, utente, permessi e ambito | Squadra e personale, revoca, utente diverso e richiesta di squadra senza diritto |
| Lettura interrotta | Avviso accessibile e pulsante Riprova. Il diniego è distinto dal giorno vuoto | Errore nella seconda pagina, nuovo caricamento e successo |
| Gantt | Periodi completi in blocchi consecutivi di 62 giorni al massimo | Fine trimestre e dettaglio di dicembre con intervallo annuale |
| Aggiornamenti | Notifica dopo il salvataggio, chiavi per azienda e ascolto tra schede dello stesso browser | Cambio di giorno, azienda diversa, dettaglio, Gantt, lavorazioni e nuova commessa |
| Omonimi | Conteggio per ID interno, senza inviare gli ID dei profili al browser | Due Mario Rossi distinti e assegnazioni ripetute |

Le date della commessa restano indipendenti dagli interventi. Le attività senza ordine di tipo commissione rimangono nel piano di squadra. La modifica delle date non pubblica il piano e non genera presenze, costi, messaggi o nuovi eventi esterni.

## Accessibilità, prestazioni e verifica

- Caricamento con ruolo status, errore con ruolo alert, azione Riprova da 44 px. Nelle prove a 375 e 1280 px nessuna eccedenza orizzontale o eccezione JavaScript nei componenti verificati.
- Un mese richiede una lettura, un trimestre due, un anno sei. Le richieste sono sequenziali e annullabili. Nessuna interrogazione periodica sui periodi lunghi. Gli eventi tra schede comunicano solo i riferimenti per rileggere, senza copiare i contenuti. La sincronizzazione istantanea tra dispositivi diversi non è certificata.
- Suite estesa di 101 file, 1.174 test superati. Altri 149 test superati nella suite su fasi e rapportini. Ripetizione finale mirata di 47 test su quattro file, inclusa la migrazione ripetuta e il dispatcher simulato. Le serie si sovrappongono. I quattro test prima falliti hanno ora le fixture del controllo squadra e dei servizi finanziari correnti.
- ESLint sui file modificati, zero errori e 17 avvisi in righe preesistenti. Build locale con configurazione fittizia riuscita. Nessun file rimosso.
- Simulazioni con componenti reali e servizio dati fittizio tramite node scripts/test-programmazione-calendario.mjs seguito dal percorso del CSS index compilato e dalla cartella per le immagini. Chromium e WebKit, 375 e 1280 px. Non è un test autenticato della pagina completa.

## Rilascio e ripristino

SQL in supabase/migrations-pending/programmazione_calendario.sql, escluso dall’applicazione automatica. Le migrazioni del calendario e della modalità operativa rimangono in attesa anche con il rilascio del codice su main. Integrare il ramo principale e ripetere i controlli. Non è stato identificato un ambiente dedicato a Programmazione tra i rami Supabase disponibili. In staging isolato verificare la versione della funzione, i permessi effettivi, i ruoli reali e le assegnazioni Campo. Provare due sessioni, rete intermittente, telefono fisico, pubblicazione, consuntivi ed eventuali connettori esterni con account di prova. Dopo il collaudo seguire il flusso di migrazione del progetto e abilitare inizialmente una sola azienda autorizzata. Per il ripristino del client rimane disponibile la firma storica protetta. Se occorre ripristinare il database, usare le definizioni e i grant salvati nell’ambiente di destinazione prima dell’intervento, conservando i controlli di visibilità.
