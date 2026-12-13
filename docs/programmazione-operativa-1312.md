# Programmazione operativa • verifica locale

## Mappa prima degli interventi (6048e4296)

Ordini → ProgrammazioneGiornata → useBozzaGiornata → useDatiGiornata. Le query React Query per azienda e giorno leggono prima la giornata tramite programmazione_leggi. Precedenza a recuperi locali in sospeso, poi server, bozza browser e proposta. Se completa=false la proposta integra la parte salvata. useCommesseDelGiorno unisce fino a 200 orders non eliminati e non completati nell’intervallo work_start_date–work_end_date (senza fine solo il primo giorno) con gli ID previsti dal personale. proponiGiornata assegna persone disponibili, mezzi, capi e aggiunge sopralluoghi e ticket. Le fasi dettagliano le schede. BinarioGiorni stima separatamente le proposte del periodo. La presenza di una scheda in questa vista non prova che sia stata salvata.

cambia → persisti → programmazione_salva (versione e recupero locale) → programmazione_giornate, interventi, persone, mezzi, esterni. programmazione_pubblica aggiorna accessi e avvisi per Campo. Periodo gestisce copie e sostituzioni. Calendario, mappa e riepiloghi leggono le assegnazioni. Consuntivi HR e rapportini restano separati. Nessun nuovo canale realtime necessario. Configurazioni notifiche e ruoli in company_governance_settings. Le RPC controllano azienda effettiva, permessi commesse e restrizioni commerciali. Non riutilizzare i permessi di lettura della commessa per condividere appunti privati.

Baseline su interfaccia reale con mock dei servizi, 64 test DayWorkspace superati in 25,04 s. Ricognizione Supabase in sola lettura su schema e funzioni. Nessuna rimozione di codice o permessi prevista.

## Comportamento e dati

Nella ricognizione in sola lettura, 57 giornate salvate su 7 aziende di cui 14 giornate pubblicate. RLS attiva su tutte le sette tabelle operative esaminate. Tra i 60 record di governance nessuno aveva il campo programmazione valorizzato. Non è stato letto il contenuto delle note. La modalità standard rimane quella precedente. Il problema principale era che la proposta automatica poteva diventare la bozza intera alla prima modifica, anche per chi voleva partire da zero.

Con l'opzione manuale o ibrida il sistema conserva il recupero locale e le assegnazioni parziali senza completarle con schede automatiche. La modalità ibrida propone aggiunte esplicite. In automatica un avviso indica che si salva l'intera proposta. Una scelta di vista nell'URL ha precedenza sul valore aziendale. La personalizzazione non modifica le date delle commesse.

## Componenti e rilascio

- src/routes/companyRoutes.tsx e src/lib/impostazioni/{indiceImpostazioni,navigazioneImpostazioni,pianoImpostazioni,titoliImpostazioni} registrano la sezione aziendale.
- src/components/programmazione/{Modalita,ProgrammazioneGiornata,VistaLavagna,BloccoNote,AnteprimaNota}.tsx e src/hooks/{useModalitaProgrammazione,useProgrammazioneGiornata}.ts gestiscono vista, origine, bozze, dettatura e conferma.
- src/lib/programmazione/{modalita,analisiNota}.ts gestiscono origine, analisi locale e confronto. La conferma usa il salvataggio della giornata con versione. Nessuna presenza, costo, ora effettiva o avanzamento viene inserito dall'editor.
- src/pages/admin/{CompanyDetail,MonitorProgrammazione}.tsx espongono solo aggregati e limiti. L'abilitazione del SuperAdmin non attiva la modalità per l'azienda.
- supabase/migrations/20291213113251_programmazione_operativa.sql aggiunge due tabelle private di opzioni e versioni personali, senza accesso diretto per gli utenti. RPC pubbliche invoker, controlli nelle funzioni private. Chiave delle note per azienda, autore, giorno e versione. Lock transazionali e confronto versione. La data della migrazione segue la sequenza futura già presente nel repository. Verificare l'ordine prima del rilascio.
- supabase/functions/programmazione-interpreta/index.ts usa autenticazione, accesso azienda, quota atomica giornaliera di Roma e percorso di addebito esistente. In modalità testo riceve solo un blocco esplicitamente selezionato, massimo 1.500 caratteri. Può restituire solo estratti del blocco da verificare. Zero crediti o chiamate reali nei test. La quota conta i tentativi autorizzati, inclusi quelli poi falliti, non gli addebiti.
- Test aggiunti in src/test/logic/programmazione{Modalita,Analisi,OperativaDb}.test.ts e src/test/ui/programmazioneNote.test.tsx.

## Manuale per la prova

1. Dopo l'installazione in ambiente isolato, in SuperAdmin aprire la panoramica di una sola azienda di prova, espandere Programmazione operativa e consentire la personalizzazione. Lasciare il limite AI a zero per iniziare.
2. Come amministratore dell'azienda aprire Impostazioni → Cantieri → Programmazione operativa. Attivare la personalizzazione e scegliere vista e origine separatamente. Inserire eventuali sinonimi condivisibili, uno per riga, ad esempio “Daily bianco = Iveco Daily”. Salvare e riaprire la pagina senza parametri di vista.
3. Per un'impresa tradizionale provare trascinamento e origine automatica. Per il fotovoltaico provare trascinamento e origine manuale. Per un flusso tipo Vulcano provare scrittura libera e origine manuale. Per un flusso tipo Pavingstone usare scrittura e schede con suggerimenti separati, controllando poi i rapportini. Sono raccomandazioni, nessuna di queste aziende è stata modificata.
4. Scegliere la data. Scrivere o dettare le attività. Meglio separare i cantieri con una riga vuota e indicare le fasce come 08:00-10:00. Confermare che la nota sia salvata. Cronologia permette di aggiungere una versione alla nota senza sostituire quella corrente.
5. Premere Analizza programmazione. Controllare nomi e orari, indicare un cantiere o scegliere Attività senza commessa, riportare nel campo istruzioni solo ciò che si intende comunicare. Per commesse non presenti tra i candidati cercare il nome, aggiungere il risultato e sceglierlo nella riga. Verificare la data prima di includere righe dubbie. Confermare nella bozza. Attendere il salvataggio della giornata, verificare la lavagna, poi usare la pubblicazione nativa. Copiare il riepilogo per condividere solo dati operativi.
6. Il microfono usa il servizio del browser in italiano per massimo un minuto. L'app non archivia l'audio. Il browser può elaborarlo fuori dal dispositivo. Dove la funzione manca si può usare la dettatura della tastiera. Il testo salvato rimane nello storico. Definire la conservazione con il titolare del trattamento prima del rilascio.
7. Per registrare un messaggio usare “Registra e trascrivi con AI” quando il limite AI lo consente. Registrare da 3 a 180 secondi, riascoltare, scegliere la lingua e autorizzare la trascrizione. Sono accettati WebM o MP4 fino a 4 MB. Il servizio trascrizione-audio può comportare un costo. Correggere il testo prima di inserirlo. La registrazione non viene archiviata dall’app.
8. Per una modifica scrivere un solo comando nella nota, per esempio “Sposta Mario al cantiere Monza”, “Sostituisci Mario con Marco Rossi”, “Inverti le squadre” o “Svuota giornata”. Verificare sempre data e anteprima, spuntare la conferma e applicare. L’inversione riguarda le persone e i capi. La rimozione interessa soltanto la giornata aperta. Per ripartire da ieri usare la copia, scegliere data, squadre, mezzi e fasi e controllare il risultato prima di aggiungerlo.

## Secondo intervento e verifiche

- In src/components/programmazione sono stati aggiunti AudioNota e ImportaGiornata. BloccoNote e AnteprimaNota gestiscono la revisione applicata, i comandi e le fasi disponibili. ProgrammazioneGiornata mantiene il percorso tradizionale nelle aziende senza personalizzazione. La copia selettiva esclude gli appuntamenti e salta i cantieri già presenti.
- src/lib/programmazione/modificheNota.ts e analisiNota.ts elaborano localmente i comandi e le date relative, incluso il lunedì successivo. La conferma si limita al giorno aperto. I nomi ambigui e i comandi misti richiedono correzione.
- useProgrammazioneGiornata invia una conferma immediata nella coda di salvataggio. Nella stessa migrazione locale, programmazione_conferma_nota controlla la giornata, salva con la versione prevista e registra la revisione personale applicata nella stessa transazione. Una nota superata annulla la scrittura. La stessa revisione di un comando non può essere riapplicata. I controlli aggiuntivi su stato e sovrapposizioni dei mezzi riguardano il percorso di conferma della nota.
- 21 prove superate in 7 file in 86,10 s con un processo. Suite logiche Analisi, OperativaDb, NotaCampo e interfaccia Audio, Importa, Note, PersistenzaSicura. TypeScript mirato e controllo Deno offline superati. ESLint mirato senza errori, un avviso preesistente sul tipo any in useProgrammazioneGiornata. Nessun consumo AI nei test.
- scripts/test-programmazione-note-pg.sh ha verificato in PostgreSQL 17 isolato due scritture sulla stessa versione della nota personale. Una è riuscita e l’altra ha ricevuto PT409. La prova usa permessi sintetici. Il test NotaCampo usa PGlite e funzioni SQL native su uno schema ridotto. Verificati rollback, mezzo in officina, sovrapposizione di mezzi, bozza invisibile a Campo, ripubblicazione senza duplicati, avvisi per riassegnazione e assenza di giornate HR generate.
- In Chromium a 390 e 1366 px, editor corrente con dati simulati e CSS della precedente build locale, verificati salvataggio, inserimento, seconda analisi, rimozione disabilitata fino alla spunta e riepilogo aggiornato. Nessuna eccedenza orizzontale nell’anteprima. Registratore escluso dalla prova browser e coperto con servizi simulati nella suite Audio.

## Risultati e limiti

Il benchmark locale di analisi e preparazione usa 10 schede sintetiche con 200 cantieri, 200 persone e 40 mezzi. Dopo 5 riscaldamenti, 100 iterazioni con nomi univoci e orari, mediana 8,05 ms e p95 72,19 ms. Tutti gli abbinamenti attesi sono stati verificati, senza duplicati alla seconda applicazione. Non dimostra accuratezza su linguaggio libero reale. EXPLAIN ANALYZE in PGlite su 20.000 revisioni sintetiche, una lettura puntuale dell'ultima versione ha richiesto una ricerca sull'indice, 4 buffer già disponibili e 0,178 ms di esecuzione. Nessuna misura comparabile del nuovo editor prima dell'intervento. Nessun dato di latenza di rete, utilizzo CPU remoto o risparmio economico. Il modulo aggiunge una lettura configurazione con cache 60 s e letture delle note solo in vista scrittura, salvataggio dopo 1,1 s di pausa. Lo storico cresce con le revisioni e la ricerca testuale può scansionare le revisioni personali. Restano da misurare cambio data, p95 reale, durata della pianificazione e pubblicazione, riduzione dei clic, correzioni e costi provider.

La verifica Chromium con servizi simulati a 390 e 1366 px ha coperto salvataggio automatico, anteprima, conferma, riepilogo, seconda analisi e indisponibilità AI. Nessun overflow orizzontale osservato. Il test DB usa una fixture isolata con autorizzazioni simulate. Verificati utente di altra azienda, appunti privati, sola lettura, amministratore, quota e versioni obsolete. Non è una prova di due sessioni simultanee sul servizio ospitato.

Funzioni ancora da completare o collaudare prima del rilascio completo

- Pianificazione multigiorno in testo libero e concatenazione di più comandi. Usare Periodo per le modifiche su più giorni. Le date relative suggeriscono di verificare la data scelta. La conferma agisce solo sulla giornata aperta.
- Editor testuale con titoli e punti elenco semplici, nessuna formattazione ricca. Dizionario per corrispondenze testuali. Restano ricerca approssimata, comprensione semantica estesa, correzione assistita degli alias, sottofasi automatiche, calendario di manutenzione e deroghe tracciate. La versione dell’ultima conferma è persistente.
- Il riepilogo corrente è calcolato dalla giornata. Il passaggio alla vista note non avvia notifiche. Restano da collaudare l'app Campo reale, comunicazioni differenziali, flussi individuali e di squadra, modelli ricorrenti e nuovi stati intermedi. Il controllo preventivo dell'editor non garantisce il blocco server di ogni conflitto.
- Da verificare dettatura sui dispositivi reali, fallback di trascrizione, servizi AI reali, guasti e fatturazione, monitoraggio dei consumi e audit storico impostazioni. Nessun collaudo con aziende operative o invio di messaggi.
- Nessun deploy né migrazione remota. Prima della distribuzione eseguire un collaudo autenticato su tenant di prova, confermare i permessi commerciali e i dati visibili con account diversi, testare rollback e pubblicazione senza destinatari reali. Estendere solo dopo esito positivo. Per rollback applicativo disattivare la personalizzazione in SuperAdmin e impostare limite zero, ricaricare il client. Ripristinare la build precedente se necessario. Non eliminare le tabelle. Le assegnazioni già confermate restano nella giornata nativa e vanno rettificate esplicitamente.

## Registro del primo intervento, prima della copia selettiva e dei comandi

- Suite locale Vitest Programmazione e ricerca impostazioni, 885 test superati in 39 file (166,83 s). In seguito aggiunta una prova specifica a src/test/ui/programmazioneDayWorkspace.test.tsx. La vista iniziale note e il ritorno alle schede senza mutazioni sono stati verificati separatamente. La pagina è montata con servizi simulati.
- TypeScript mirato con tsgo su componenti Programmazione, dipendenze, monitor, impostazioni e test modificati superato dopo correzioni ai tipi. Verifica globale interrotta per carico. ESLint mirato senza errori, due avvisi preesistenti (refresh di VistaLavagna e any nel codice di servizio del hook). Deno check offline superato per la funzione AI. npm audit non disponibile senza lock npm alla radice.
- Bundle locale di produzione tramite Rolldown, parametri pubblici fittizi di loopback, 11.837 moduli. BloccoNote separato 17,67 kB prima della compressione. La prima build usava un altro bundler, confronto dimensionale non omogeneo. Nessun artefatto destinato al deploy.
- PostgreSQL nativo non ha potuto inizializzarsi per esaurimento dei segmenti di memoria condivisa del sistema, anche riprovando fuori sandbox. I test su PGlite coprono il conflitto su revisione obsoleta. La prova simultanea è stata poi eseguita in Docker.
- Durante la compilazione quattro prove grafiche hanno superato il timeout standard di cinque secondi nella ripetizione mirata, pur essendo passate nella suite precedente.
- Ripetizione DayWorkspace con un processo e soglie invariate, 63/65 superati inclusi i quattro precedenti. Due timeout diversi (assegnazione mezzo da tastiera e cambio data con catalogo aperto), entrambi superati in isolamento in 1,51 s di test. Non c'è un'esecuzione finale unica completamente verde con tutte le modifiche. Ripetere il controllo CI in ambiente non sovraccarico prima di pubblicare.

## Terzo intervento · simulazioni operative del 13 dicembre 2026

### Manuale e limiti

- In Scrittura libera salva la nota, apri **Modelli personali**, assegna un nome e premi **Salva nota come modello**. **Usa modello** aggiunge alla nota corrente il testo della versione scelta. Ricontrolla la data e i nomi prima dell’analisi. Eliminare un modello rimuove il collegamento e lascia intatto lo storico. Massimo 50 per utente e azienda. Non c’è pianificazione automatica periodica.
- Per ripetere una giornata già salvata, usa come unico testo “Ripeti giornata per 3 giorni” o “Ripeti giornata fino al 31/12/2026 feriali”. Se vuoi mantenere il testo originale nell’editor, prima salvalo come modello. Puoi recuperarlo anche dalla cronologia. Il conteggio parte dal giorno successivo, fino a 62 date nei 90 giorni seguenti. “Feriali” seleziona lunedì–venerdì, senza calendario delle festività. Una data occupata si salta senza aggiungere altri giorni in coda.
- Prima della conferma verifica le schede, le date saltate e i conflitti. La sorgente è la giornata salvata sul server. L’app esclude appuntamenti collegati e consuntivi. Una data preparata nel frattempo impedisce la scrittura dell’intero gruppo. Il nuovo controllo SQL verifica anche la revisione della sorgente, la nota e i mezzi in servizio. Pubblica separatamente dopo la verifica.
- Il dizionario riconosce soprannomi configurati e più omonimi indicati per esteso. Per nomi di almeno cinque caratteri con un errore di battitura può proporre una verifica. Nessuna persona viene assegnata solo per somiglianza. Restano possibili falsi positivi e parole non riconosciute.

### Prove riproducibili

| Scenario | Prova ed esito |
| --- | --- |
| A, B, L · tradizionale, fotovoltaico e cambio di modalità | inizializza conserva la proposta automatica, apre vuota la manuale senza dati e protegge le assegnazioni parziali. L’intervallo trimestrale reale resta da misurare su tenant. |
| C · flusso tipo Vulcano | In Chromium a 390 e 1366 px, nota Rossi, Marco e Daily dalle 08 alle 10, salvataggio del modello, conferma, copia su tre date di cui una occupata, riuso ed eliminazione del modello. Quattro giornate totali inclusa quella occupata, tre interventi, tre assegnazioni persona e tre mezzo, zero giornate HR. |
| D, F · flusso tipo Pavingstone e sostituzione | NotaCampo copre la separazione da HR e gli avvisi differenziali in SQL su schema ridotto. Da provare costo effettivo, invio e ricezione su app autenticata. |
| E, G · squadre e nomi | Orari consecutivi, sovrapposizioni, due Marco, soprannome e tre refusi. Conferma richiesta per il dubbio. |
| H, I · ripetizione e isolamento | Retry con identica richiesta dopo errore di rete simulato, nome del modello duplicato, accesso da altra azienda, tentativo di eliminazione da altro utente, utente in sola lettura. |
| J · servizio AI | Guasto simulato. Trascrizione esterna e addebito reale ancora da verificare. |
| K · concorrenza | PostgreSQL 17 in Docker senza rete, due connessioni sulla stessa nota e poi due utenti sulla stessa giornata. Entrambe le seconde scritture rifiutate con PT409. Conservata la scheda Deposito alla versione 1. |
| Altri casi | Cambio all’ora legale, weekend escluso, data impossibile, assenza bloccante, limite superato, mezzo condiviso senza orari. In Chromium e SQL rifiutate anche la versione vecchia della sorgente, la nota superata e la copia con mezzo in officina. |

Il test scripts/test-programmazione-browser.mjs usa Chromium, i componenti dell’editor, un adattatore locale al posto del trasporto Supabase e le funzioni SQL in PGlite. I cataloghi sono sintetici. Esegue i controlli di larghezza se riceve il CSS compilato. scripts/test-programmazione-note-pg.sh usa connessioni PostgreSQL e identità simulate. Nessuna prova utilizza dati operativi delle aziende citate. I due rami Supabase di sviluppo visibili riguardano altre attività. Non sono stati modificati.

### Modifiche e misure

ModelliNota.tsx, RipetiNota.tsx, BloccoNote.tsx e ProgrammazioneGiornata.tsx collegano le nuove azioni. ripetiNota.ts e analisiNota.ts interpretano i testi. salvataggi.ts e useProgrammazioneGiornata.ts inoltrano alla RPC specifica solo le copie da nota. La migrazione locale 20291213113251 aggiunge anche private.programmazione_modelli e le RPC programmazione_modelli e programmazione_ripeti_nota. I modelli conservano riferimenti alla revisione, con lettura elenco all’apertura. La copia usa un controllo del gruppo e una scrittura atomica, senza una richiesta per ogni giorno. Test aggiunti o estesi in programmazioneRipetiNota, programmazioneAnalisi e programmazioneOperativaDb.

Sul campione sintetico precedente di 10 cantieri, 200 persone, 200 commesse e 40 mezzi, 100 iterazioni dopo 5 di riscaldamento, mediana 3,95 ms e p95 4,58 ms per analisi e preparazione. Tutti gli abbinamenti attesi corretti e nessuna duplicazione alla seconda applicazione. Nessuna chiamata AI. Le diverse condizioni di carico della macchina impediscono di attribuire il miglioramento al codice. Restano da misurare tempi utente, latenza di rete, riduzione dei clic, costi e accuratezza sul linguaggio spontaneo.

Restano aperti il collaudo con identità reali di prova, le notifiche e la condivisione su dispositivi, le metriche economiche, le frasi composte, le ricorrenze articolate e l’attivazione progressiva. Nessuna migrazione remota o pubblicazione. Resta valida la procedura di rollback sopra indicata.

Verifica finale del terzo intervento. Vitest su Programmazione e ricerca impostazioni con un processo e timeout di 60 s per prova, 906 test su 906 in 43 file in 84,64 s. TypeScript mirato superato. ESLint sui file interessati senza errori, un avviso preesistente per any. Bundle locale Rolldown con parametri fittizi, 11.852 moduli e 50,39 s. Test Chromium ripetuto con il CSS aggiornato a entrambe le larghezze e controllo di overflow superato. PostgreSQL isolato rieseguito sulla migrazione finale con entrambi i conflitti attesi. La suite riguarda il modulo e non costituisce un collaudo globale dell’intero gestionale.

## Quarto intervento · simulazioni estese e correzione dei permessi

### Problemi riprodotti e correzioni

- Con lo schema di prova dei permessi commerciali, la conferma da parte dello staff autorizzato falliva sulla tabella programmazione_giornate. Una verifica dei privilegi remoti in sola lettura ha confermato che le tabelle sono riservate alle funzioni SQL. La migrazione locale ora usa programmazione_salva_giorni anche per una sola nota. La conferma e la registrazione della versione sono atomiche. Nessun permesso diretto aggiunto alle tabelle operative.
- In lettura lo stesso profilo riceveva un errore tecnico dal percorso originale. Solo per quel messaggio esatto e codice 42501, useProgrammazioneGiornata usa programmazione_lettura_operativa. Questa funzione richiede personalizzazione attiva, amministrazione della giornata e ambito commerciale sull’intera origine. Un diniego applicativo resta definitivo. Se la sorgente non si legge, ProgrammazioneGiornata ferma la copia invece di attingere alle bozze locali. Verificate revoca, riattivazione, conferma, riapertura, modifica e pubblicazione senza duplicazione di avvisi.
- La prima esecuzione estesa ha segnalato 13 errori in 4 file preesistenti. Il simulatore Campo ignorava la lettura degli incarichi continuativi. Quello dei rapportini contava una lettura SQL STABLE tra le scritture. Due verifiche statiche cercavano il vecchio elenco mobile e una dicitura sostituita da icone con etichette accessibili. Aggiornati i controlli in campoWorkFlow, rapportiniPendingFilter, campoHomeSnella e rapportinoFirmaFineLavori. Aggiunti casi per incarichi di un altro utente o azienda, guasti e verifiche sui parametri della lettura.
- Le prove programmazioneCommercialeNativi, programmazioneNotaCampo, programmazioneOperativaDb e programmazionePersistenzaSicura includono i percorsi modificati. In Campo si verifica il cambio di destinatario, la marcatura di modifica successiva alla pubblicazione, l’assenza di notifiche durante la modifica, la privacy del testo e l’assenza di ore automatiche. La suite dei rapportini verifica separatamente approvazione, costi, avanzamento, firme e tentativi ripetuti. Le prove non costituiscono un’unica sessione autenticata tra tutte le applicazioni.

### Simulazioni supplementari

- `node --test scripts/test-programmazione-ai.mjs` ha superato 23 casi sul codice della funzione Edge con autenticazione, quota e provider simulati. Inclusi scadenza della richiesta, JSON invalido, istruzioni inventate, audio vuoto o troppo lungo, testo fuori limite, lingua, profilo errato e successo. Nessuna chiamata a pagamento. L’audio è sintetico e il test non misura la qualità della trascrizione.
- `bash scripts/test-programmazione-note-pg.sh` ha superato i conflitti su nota e giornata in PostgreSQL 17 isolato. Con limite 3 e 12 connessioni, 3 richieste accettate e 9 respinte. Verificati rinnovo del giorno italiano e disattivazione aziendale con blocco delle nuove richieste e conservazione della nota.
- `node scripts/test-programmazione-carico.mjs` ha provato 200 cantieri in catalogo, 200 persone con omonimi, 50 squadre e 50 mezzi. Per taglia, 3 riscaldamenti e 20 misure. Su 100 giornate misurate, 1.820 schede con cantiere, persone e mezzo attesi, zero aggiunte ripetute e blocco completo se l’ultima scheda contiene assenti. Verificato il limite di 51 blocchi respinti. Nessuna chiamata AI. Campione strutturato con codici, targhe, alias e nomi espliciti. Per ogni taglia i tempi includono solo analisi e preparazione locale.

| Cantieri nella nota | Schede controllate | Mediana ms | p95 ms |
| ---: | ---: | ---: | ---: |
| 1 | 20 | 0,42 | 0,68 |
| 5 | 100 | 1,69 | 2,05 |
| 10 | 200 | 3,22 | 3,81 |
| 25 | 500 | 8,27 | 8,50 |
| 50 | 1.000 | 16,66 | 18,45 |

Le simulazioni usano dati sintetici e permessi riprodotti localmente. Nessuna scrittura remota, migrazione applicata a clienti, pubblicazione esterna o spesa. Per il rilascio sono ancora necessari un ambiente isolato con utenti autorizzati, il percorso completo sui dispositivi, il riscontro degli invii e il controllo della fatturazione dei provider.

Esito finale del 13 dicembre 2026. Vitest su Programmazione, ricerca impostazioni, Campo, rapportini e notifiche con due processi e timeout di 60 s per prova, 3.564 test superati in 176 file in 175,07 s. Le 23 prove della funzione AI sono separate. TypeScript mirato superato. ESLint senza errori, un avviso preesistente sul tipo any. Bundle locale Rolldown con parametri fittizi, 11.852 moduli trasformati, 1 min 16 s. Chromium a 390 e 1366 px con CSS aggiornato ha superato creazione, conferma, copia, esclusione delle date occupate, riuso, eliminazione e verifica dei conteggi. Da ripetere sul ramo integrato prima del rilascio.

## Quinto intervento · organizzazione per azienda e controlli prima della pubblicazione

### Uso in azienda

- In Impostazioni scegli Tradizionale per lavorare col calendario e il trascinamento, Manuale per iniziare con schede vuote, Blocco note per dettare o scrivere, Ibrida per alternare note, schede e suggerimenti. Puoi nascondere i pannelli inutilizzati. Tutte le viste aggiornano la stessa giornata.
- Scrivi ad esempio «Sostituisci Mario con Marco Rossi e poi sposta Marco Rossi a Monza». Rivedi l'anteprima e conferma. Se il secondo passaggio è ambiguo, la prima modifica rimane inapplicata. Limite di 12 passaggi, svuotamento separato. Per le ripetizioni puoi escludere singoli giorni della settimana. L'amministratore può registrare un soprannome nel dizionario aziendale. Nessun addestramento automatico.
- Premi Pubblica, apri le schede segnalate e risolvi i blocchi. Controlla assenze, sovrapposizioni, mezzi fuori servizio, materiali e completezza dei dati. Documenti e caposquadra richiedono attenzione. Se gli orari e le coordinate sono disponibili, il controllo dei trasferimenti usa la distanza in linea d'aria e una soglia di 60 km/h oltre 300 metri. È un avviso indicativo. Nessuna consultazione del traffico.
- Dopo la pubblicazione puoi aprire la condivisione. In Gruppo WhatsApp scegli giornata, cantiere, intervento, mezzo o squadra. Controlla tutte le persone incluse nelle schede filtrate e scegli il destinatario. Il filtro squadra comprende i colleghi presenti sugli stessi interventi. Il link prepara il testo, l'invio resta manuale.
- Nel riepilogo confronta ore pianificate e rilevate. Un dato mancante resta distinto dallo zero. Seleziona una persona e un periodo con almeno tre giornate passate confrontabili e ore future pianificate. La stima applica il rapporto fra ore rilevate e previste alle ore future prive di consuntivo. Esclude oggi. È un'indicazione descrittiva senza modifiche a presenze, costi e calendario. Il test con 3.030 righe verifica 240 ore, evitando il doppio conteggio tra HR e rapportini, e la visibilità del costo approvato secondo il ruolo.

### Dati e rilascio

- Modalita, AliasNota, BloccoNote, AnteprimaNota, RipetiNota e le librerie modalita, analisiNota, modificheNota, ripetiNota e deltaNota gestiscono preferenze, comandi e note. Per piccole variazioni in testi lunghi la richiesta trasmette solo la parte cambiata. Il database ricostruisce la nota e ne mantiene lo storico completo. Gli estratti AI identici sono riutilizzabili nella sessione dell'editor fino a 50 elementi. Nessuna chiamata a pagamento durante le prove.
- ProgrammazioneGiornata, ControlloPubblicazione, controlliPubblicazione, giornata e DialoghiProgrammazione aggiungono verifica e condivisione. La migrazione locale non rilasciata 20291213113251_programmazione_operativa.sql include preferenze, modifica parziale e pubblicazione verificata. La funzione blocca la riga, controlla versione, disponibilità e mezzi prima della pubblicazione nativa. I controlli contestuali di prontezza restano nell'interfaccia. Nessuna modifica remota.
- useProgrammazioneGiornata e useCruscottoProgrammazione separano la cache per azienda, identità e ruolo. Le schede dello stesso browser comunicano azienda, data e timestamp. Una scheda senza modifiche rilegge la giornata. Il diniego esplicito impedisce di mostrare la bozza locale. CruscottoProgrammazione e cruscotto calcolano scostamento e stima.
- Prima del rilascio integrare il ramo aggiornato, rieseguire la suite e provare i profili autenticati in ambiente isolato. Verificare anche la consegna Campo e WhatsApp, le quote reali e i costi. Abilitare poi solo l'azienda pilota autorizzata. Per tornare alla modalità precedente disattivare l'opzione per l'azienda, conservando note e giornate. Evitare di eliminare le tabelle.

### Misure locali del 13 dicembre 2026

Lo script test-programmazione-carico.mjs ha ripetuto i controlli su 1.820 schede. A 50 cantieri la mediana è passata da 16,66 a 15,52 ms e il p95 da 18,45 a 15,72 ms. Due esecuzioni locali non bastano per attribuire il miglioramento a una modifica specifica.

| Persone | Cantieri | Giornate | Assegnazioni | p95 locale con secondo tentativo in ms |
| ---: | ---: | ---: | ---: | ---: |
| 5 | 2 | 30 | 150 | 0,49 |
| 20 | 7 | 30 | 600 | 1,30 |
| 50 | 17 | 30 | 1.500 | 3,35 |
| 100 | 34 | 30 | 3.000 | 7,86 |
| 300 | 100 | 30 | 9.000 | 39,81 |

Totale di 150 giornate aziendali e 14.250 assegnazioni sintetiche. Il caso da 100 cantieri usa due gruppi da 50. I tempi riguardano analisi, preparazione e ripetizione locale. Restano da misurare rendering completo, rete e carico Supabase. Il risparmio di traffico delle note dipende dalla modifica e va confrontato con le letture di verifica prima di pubblicare. Nessuna stima economica basata su dati fittizi.

### Esito delle verifiche

Durante la prima suite estesa, avviata prima dell'aggiunta del filtro per cantiere, la nuova prova WhatsApp ha incluso anche il secondo cliente. Con i file aggiornati il test verifica l'esclusione sia dall'anteprima sia dal link. Superate 38 prove mirate e poi l'intera selezione Vitest di Programmazione, ricerca impostazioni, Campo, rapportini e notifiche, 3.581 test in 177 file in 259,65 s con tre processi. A parte, 23 prove AI simulate e test PostgreSQL isolati con conflitti e quota di 3 su 12. TypeScript mirato superato. ESLint senza errori, rimane l'avviso preesistente sul tipo any in useProgrammazioneGiornata. Compilazione Rolldown locale con configurazione fittizia, 11.856 moduli in 3 min 15 s. Chromium ha superato i flussi dell'editor a 390 e 1366 px. La compilazione era già in corso durante l'ultima modifica sul diniego di lettura, coperta dalla suite finale. Ricompilare sul ramo integrato. Nessun deploy.

## Sesto intervento · preparare domani dal telefono o dalla lavagna

### Uso quotidiano

Con la personalizzazione aziendale attiva, nella vista giornaliera scegli Scrivi, Detta oppure Organizza. Il conteggio considera una volta sola ogni persona disponibile assegnata, esclude gli assenti dal denominatore e distingue i cantieri per commessa. Per vedere tutte le funzioni apri Altre viste, calendario e strumenti. L'opzione aziendale rimane modificabile. Per tornare alla navigazione standard disattiva la personalizzazione. I colori delle schede descrivono lo stato dell'assegnazione. La verifica completa si avvia prima di pubblicare.

- Scrivi mette il cursore negli appunti privati. Detta apre la scelta vocale. Occorre avviare esplicitamente la registrazione. Chiudendo il pannello si smontano i controlli vocali. Verifica le schede e conferma nella bozza.
- Copia oggi su domani apre l'importazione selettiva. Escludi i lavori cambiati e modifica solo le eccezioni. Ripeti settimana conserva il percorso di verifica. Continua fino a fine lavori usa il termine previsto della commessa e richiede conferma per un massimo di 40 giorni lavorativi. Le copie si rimuovono giorno per giorno.
- In caso di assenza o doppia assegnazione il controllo propone fino a tre alternative per il primo caso. Considera ruolo, abilitazioni richieste, disponibilità e trasferimenti quando sono presenti i dati. Se sostituisci un capo, scegline poi uno nella scheda. Verifica di nuovo la giornata. Nessuna pubblicazione automatica.

### Baseline vs finale

| Metrica | Prima | Dopo |
|---|---:|---:|
| Errori TypeScript mirato | 0 | 0 |
| Avvisi build | 3 | 3 |
| Vulnerabilità npm | Non misurate | Audit senza lockfile npm non disponibile |
| File rimossi | — | 0 |
| ProgrammazioneGiornata gzip | 64.774 byte | 67.362 byte |
| BloccoNote gzip | 12.617 byte | 13.097 byte |
| Lighthouse prestazioni e accessibilità | — | Non eseguito |

### Rimosso e sicurezza

Nessuna eliminazione, migrazione o modifica alle autorizzazioni. I suggerimenti modificano la sola bozza, richiedono un profilo abilitato alla modifica e ignorano la scelta se la scheda è stata sostituita. Nessun invio o costo AI nelle simulazioni.

### Bug corretti e accessibilità

- analisiNota.ts, funzione analizza. I riferimenti relativi erano calcolati dalla pagina già aperta su domani. L'editor passa la data di oggi a Roma. Le frasi con assenze o più tappe vengono segnalate per la revisione. «Come oggi» offre la copia selettiva per domani.
- BloccoNote.tsx e AnteprimaNota.tsx. Il testo viene prima degli strumenti. Focus da tastiera, chiusura del pannello vocale e pulsanti più grandi. Gli stati della lavagna hanno etichette anche testuali.

### UX e prestazioni

AzioniGiornata, ProgrammazioneGiornata, VistaLavagna e Modalita espongono riepilogo, azioni rapide e configurazioni consigliate. ControlloPubblicazione e sostituzioni calcolano i candidati solo a verifica aperta, riusando i dati locali. I tempi operativi reali restano da misurare con titolari e squadre. Nessuna promessa di riconoscimento automatico di testo arbitrario, tappe o ferie HR.

### Checklist test finale

- Vitest esteso su 178 file, 3.585 prove superate. Dopo la rifinitura del pannello vocale rieseguite 76 prove di interfaccia in quattro file, tutte superate. Inclusi passaggio da nota a schede, modalità di sola lettura, omonimi, recupero, conflitti, requisiti e sostituzione.
- Compilazione locale Rolldown con parametri fittizi, 11.858 moduli. Tre avvisi su cartella temporanea, importazione di Sentry e dimensione dei blocchi. ESLint dei file interessati senza errori, un avviso Fast Refresh preesistente in VistaLavagna.
- Simulazioni Chromium sui componenti con dati sintetici alle larghezze 375, 768, 1280 e 1920 px. WebKit per barra mobile e proposta di sostituzione. Prove editor con database locale. Nessuna attestazione sulla pagina completa in produzione.

### Problemi non risolti

Firefox è andato in timeout all'avvio. Restano da verificare Safari su iPhone, microfono reale, flusso autenticato completo, console dell'app integrata, Lighthouse e tempi su aziende pilota. Integrare prima il ramo principale e ripetere i controlli prima del rilascio. Nessun deploy.

### Ultima verifica del salvataggio dei modelli

Durante la ripetizione del test a 768 px il pulsante di salvataggio è rimasto disabilitato. Il campo del nome era nel gruppo disattivato durante la lettura dei modelli. ModelliNota ora permette di scrivere il nome durante la lettura, lo protegge durante il salvataggio e mostra lo stato di caricamento. Lo script scripts/test-programmazione-browser.mjs simula una risposta in ritardo di 700 ms e verifica anche la conservazione del nome. Entrambe le esecuzioni con ritardo hanno completato creazione, conferma, copia, esclusione delle date occupate, riuso, eliminazione e conteggi a tutte le quattro larghezze. Dopo questa correzione sono passati anche sei test mirati, TypeScript ed ESLint dei due file aggiornati.

### Calendario, persone e mappa del 13 dicembre

Per le aziende abilitate il selettore conserva la data tra le viste e apre Settimana e Mese. Per le altre resta disponibile il percorso precedente. Nessuna migrazione o attivazione automatica. La settimana raggruppa per cantiere, squadra o persona. Le disponibilità HR sono su richiesta. Il mese legge fino a 31 giornate con un massimo di sette richieste simultanee per istanza, senza interrogazione periodica mensile. Misurare la latenza su una rete mobile prima di estendere il pilota.

Il trasferimento di una persona fra due attività richiede anteprima e conferma. La verifica della versione protegge da cambiamenti nel frattempo. Lo spostamento si ferma se la copia salterebbe un'attività duplicata. Dopo il salvataggio si aggiornano le giornate coinvolte e il riepilogo, conservando eventuali modifiche locali in attesa. Le ore rimangono pianificate. Il test SQL isolato sposta un'assegnazione da otto ore fra due cantieri e verifica il totale invariato.

Per ripetere la simulazione eseguire `node scripts/test-programmazione-viste.mjs <file CSS index della build> <cartella esistente>`. Il test monta componenti reali con dati sintetici e salvataggi in memoria. Leaflet usa punti locali senza sfondo esterno. Verifica anche la ricerca delle tappe con 10, 50 e 100 cantieri. Le schermate rappresentano i componenti isolati. Nessun servizio a pagamento o dato cliente usato.

Prima del rilascio ripetere in staging autenticato con azienda pilota autorizzata, due sessioni simultanee, permessi diversi e dispositivi fisici. Controllare anche cartografia e percorsi del fornitore. Per ripristinare il percorso precedente disattivare la nuova esperienza per l'azienda. Per annullare tutto il cambiamento ripristinare la versione precedente del frontend. Il ripristino dell'interfaccia conserva le assegnazioni salvate.

Verifiche locali della revisione. Suite estesa di 184 file con 3.655 test superati. Ripetizioni mirate con le ultime modifiche, 127 verifiche UI e 27 SQL superate, conteggiate separatamente. Chromium a 375 e 1280 px e WebKit a 375 px, 30 schermate senza eccedenze orizzontali della pagina. Su desktop il trascinamento del lunedì al mercoledì già occupato blocca il doppione e quello al giovedì apre una conferma annullabile. TypeScript mirato e build Rolldown riusciti. ESLint mantiene un avviso preesistente su any. La build segnala directory esterna, import Sentry misto e bundle oltre 1500 kB. Confronto gzip locale prima e dopo sui file JavaScript, Giornata da 67.362 a 67.990 byte e Periodo da 7.075 a 11.205 byte. Nessuna misurazione Lighthouse o verifica Firefox completata.
