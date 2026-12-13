# Audit OS360 — WhatsApp, Campo/Rapportini e Attività

Baseline locale: `10d1282863a175e12f4b4d2ac625e8a4d60992b3`, branch `codex/operations-os360-audit-20261203`, 03/12/2026. Ambito MP03–05, con dipendenze trasversali. Nessun file prodotto, migrazione applicata, dato cliente, messaggio, configurazione online o automazione modificati. Questo documento è un audit di sorgenti e test sintetici: presenza in repository non significa funzionalità installata o provata online.

## Letture preliminari

Letti integralmente README, MP00 e MP01–12 della cartella allegata, `CLAUDE.md` del repository e `Master_Prompt_Coordinamento_Sotto_Agenti.md`. Verificato che `MASTER_PLAN_COMPLETO.md` contiene integralmente README e i tredici prompt, con soli separatori aggiuntivi. Le indicazioni degli allegati sono requisiti da confrontare con l'implementazione; conteggi e dichiarazioni di completamento nei prompt non sono prove.

## Inventario verificabile e riuso

| Ambito | Stato locale | Evidenze e implicazione |
|---|---|---|
| Tool WhatsApp operativi | Presente, esposizione condizionata | `supabase/functions/whatsapp-ai-processor/tools/registry.ts:78` registra 32 tool: 1 condiviso, 13 operaio, 7 titolare, 11 ufficio. I commenti numerici interni sono obsoleti. `registry.ts:135` richiede tutti i grant del tool; `index.ts:418` aggiunge impostazioni operative, `index.ts:724` filtra divieti contestuali e `index.ts:1319` sostituisce alcuni tool col ponte Silvio. Non tutti i 32 sono visibili a ciascun utente: serve matrice di esposizione effettiva per ruolo, azienda e modalità. |
| Conferme e retry WhatsApp | Presente, da estendere | `frozenConfirmation.ts:339` conserva payload/media/hash/origine. `sessionState.ts:12` fa compare-and-swap su `whatsapp_sessions` con azienda; `consume():24` consuma una sola conferma senza riaprire scritture incerte. `index.ts:1261` e `index.ts:1574` passano da `runWhatsAppTool`, con chiavi di approvazione o messaggio+hash. Riutilizzare questi meccanismi. |
| Multi-intento persistente | Parziale | È possibile invocare più tool, ma `index.ts:1624` sceglie il primo risultato interattivo, `index.ts:1644` la prima proposta Silvio; lo stato persistito contiene una sola `conferma`. Non è dimostrato un aggregato durevole con voci indipendenti, conferme parziali, revisioni e ripresa per singola azione. Non equivale ad assenza di multi-tool. |
| Creazione attività ufficio da WhatsApp | Presente; collisione per più attività nello stesso messaggio | `tools/operaio/crea_attivita_ufficio.ts:65` risolve ufficio e persona; `:94` rivalida grant e identità; `:102` verifica commessa; `:107` verifica appartenenza e accesso dell'assegnatario. `:119` usa però `sourceMessageId` come PK task; `:126` riutilizza solo payload identico. Una seconda attività diversa dal medesimo messaggio fallisce. Allegati e link nativi già presenti a `:136`. |
| Meta e Locale, eventi automazioni | Presente, distinto per provider | `20261201204756_company_whatsapp_provider_automation_events.sql:23` verifica contatto/azienda, `:27` accesso e sessione Locale verificata, `:30`/`:49` emette trigger distinti ricevuto/inviato per Locale e Meta; `:56` deduplica eventi e `:59` scrive nel motore `automation_trigger_events`. `20261201212300_company_whatsapp_event_source_time.sql:6` gestisce timestamp della fonte. Evitare secondo motore eventi. |
| Locale e bot operativo MP03 | Parità non verificata | `company-openwa-webhook/index.ts:9` delega a `companyOpenWaWebhook.ts`; quest'ultimo `:283` salva il messaggio Locale e `:300` risponde. Il processor operativo letto parte da `whatsapp_messages` (`whatsapp-ai-processor/index.ts:204`) e risponde tramite delivery Meta (`delivery.ts:27`, resolver `_shared/resolveWhatsAppSender.ts:47`). Gli eventi automazione Locale esistono, ma questo non dimostra l'inoltro al bot operativo e la parità dei suoi tool/conferme. Prima di pianificare un adapter cercare/verificare l'eventuale collegamento runtime con catalogo DB e flusso completo. |
| Campo offline | Presente, non generalizzare il gap voce a tutta l'app | `src/lib/campo/sync-queue.ts:15` comprende rapportini, materiali, foto, timbrature, spese, segnalazioni e sicurezza; `:49` usa IndexedDB v3, bozze tecniche, ricevute, retry massimo 5 e lease; `:108` stabilizza operationId. `offlineProcessor.ts:24` controlla proprietario/sessione, `:32` azienda per invii tecnici e `:39` per rapportini/prelievi. `:101` respinge vecchi vocali non sicuri conservando contenuto e chiedendo riapertura nel flusso canonico. |
| Voce Campo | Presente online; bozza audio durevole mancante nel percorso letto | `src/hooks/campo/useRapportinoVocale.ts:60` richiede internet; cache Blob solo in ref a `:54`; upload a `:73`, parse edge a `:80`. `src/lib/campo/voiceProposal.ts:17` conserva solo subset del DTO. Il backend salva comunque `rapportini_vocali.dati_estratti` a `parse-rapportino-ai/index.ts:400` e crea già un alert sicurezza a `:366`. |
| Materiale fine giornata | Presente, conferma debole | `FineGiornataCaposquadra.tsx:31` usa localStorage per utente+giorno, senza azienda/commessa/squadra; `fineGiornata.ts:36` produce un solo passo materiale per tutti i cantieri. `FineGiornataCaposquadra.tsx:49` esclude il materiale dai passi da fare e `:59` può mostrare “Giornata chiusa” senza risposta materiale. Nessun registro durevole di esito dimostrato in questo flusso. |
| Attività native | Presente e articolato | `UnifiedTasks.tsx:186` riapplica filtri/vista salvabili; `:292` usa stati configurabili; `:650` usa `attivita_prendi_in_carico`. `TaskDependencySection.tsx:35` gestisce dipendenze; selettore limitato a 300 a `:82`, non ricerca server. Migrazione `20290315000001_office_area_tasks.sql:17` applica policy restrittiva, `:22` vista security_invoker, `:28` guard e `:68` RPC di presa in carico. Questi sono oggetti da verificare nel catalogo reale, non da ricreare. |
| Attività, scala 50.000 | Parziale; trasporto paginato ma full scan funzionale | `dashboardTasks.ts:100` accumula tutte le pagine da 250 finché incomplete; `UnifiedTasks.tsx:233` lo usa, con ordinamento stabile `:246`, statistiche sull'intero array `:323`, filtri locali `:364`, polling 30s `:272`. A 50.000 righe sono 201 pagine da 250 includendo quella finale vuota, più lookup autori e allegati. È una deduzione algoritmica, non un benchmark misurato. |

## Gap e priorità esecutive

### P1 — identità dell'azione, prima di estendere il multi-intento

Separare `action_id` da `source_message_id`. La cache superiore distingue le chiamate tramite hash, mentre il task usa una PK unica per tutto il messaggio: le due identità non rappresentano lo stesso concetto. Contratto proposto: una pratica/messaggio contiene azioni con ID stabile, revisione e stato; retry della stessa azione riusa ID/esito, seconda azione esplicita riceve altro ID; correzione di una proposta incrementa revisione e invalida conferma precedente. L'ID non deve dipendere solo dal testo libero o cambiare al retry.

File: `tools/shared/types.ts`, `tools/operaio/crea_attivita_ufficio.ts`, `frozenConfirmation.ts`, `sessionState.ts`, `index.ts`, `_shared/whatsappOperations.ts`; estendere il modello proposte/azioni già presente se copre origine, revisione ed esiti. Prima implementare test del caso due task nello stesso messaggio, poi cambiare il contratto. Nessuna tabella “pratiche” nuova finché non è escluso il riuso dei modelli AI/proposte correnti.

Migrazione candidata solo se necessaria dopo catalogo: relazione azione→origine su task/proposte e vincolo univoco azienda+azione; backfill compatibile con task storici che hanno id=messaggio, senza riscrivere PK esistenti. RLS deve usare azienda e accesso all'entità, non la sola provenienza WhatsApp. Non allentare policy per far passare il bot.

Test: due task distinti da un messaggio; retry singolo e concorrente; interruzione tra insert task e salvataggio cache; conferma revocata per cambio grant/commessa/ufficio; altra azienda; payload cambiato con vecchio ID; secondo intento dopo successo parziale. Timeout provider rimane esito incerto, non invio automatico ripetuto.

### P1 — normalizzare la voce senza cancellare fatti rilevanti

Il tipo `DatiEstratti` (`useRapportinoVocale.ts:16`) e l'estrattore server (`parse-rapportino-ai/index.ts:48`) includono sicurezza, incidenti, qualità e lingua. Il normalizzatore li elimina. Correzione incrementale proposta: DTO validato comune, lista consentita di campi informativi, enum/lunghezze/quantità/date controllati; preservare segnalazioni come proposte da verificare, continuando a scartare identità, stato approvazione e avanzamenti arbitrari. Non inventare ore assenti né attribuire nomi ambigui a dipendenti.

L'alert di sicurezza già esiste lato edge: estendere la visibilità/revisione, non creare un secondo alert identico. La dedup key corrente `parse-rapportino-ai/index.ts:382` è persona+giorno+tipo, quindi va verificata per due incidenti distinti o cantieri diversi; richiede una semantica di incidente/origine prima di modificarla. Verificare anche la propagazione di errore RPC: il blocco cattura eccezioni, ma la risposta espone il rilevamento, non la prova della creazione dell'alert.

Migrazione: nessuna per la sola normalizzazione; eventuali campi strutturati permanenti solo se non già leggibili dal JSON e se utili a ricerca/RLS. Test: allerta conservata, incidente/qualità/lingua validi, enum e quantità malevoli scartati, nessuna approvazione autoimpostata, alert una volta per evento distinto, ore persona parziali/ambigue e dialogo di chiarimento.

### P1/P2 — bozza vocale offline e stato materiale affidabile

Riutilizzare IndexedDB, owner/company scope, ricevute, lease e operationId esistenti. Prima persistere bozza audio con metadati e stato upload/parse/riconciliazione; poi upload riprendibile e parsing con identità operazione lato server, per evitare duplicazione di `rapportini_vocali` al retry dopo risposta persa. Mantenere il blocco dei payload legacy non attribuibili. Quote, spazio insufficiente, logout/cambio azienda e formati audio richiedono messaggi e recupero espliciti.

Per materiale usare stati distinti: non risposto, nessuna necessità dichiarata, richiesta inviata, presa in carico/confermata. La chiave deve rappresentare azienda+giorno+commessa+squadra/responsabile, non solo il telefono dell'utente. Riutilizzare ticket/richieste materiale nativi per l'eventuale richiesta: non duplicare ordini o acquisti. Non impedire l'uscita o falsificare presenza per un passaggio amministrativo incompleto; rendere chiaro quale parte della giornata è completa.

File: `sync-queue.ts`, `offlineProcessor.ts`, `useRapportinoVocale.ts`, `parse-rapportino-ai/index.ts`, `FineGiornataCaposquadra.tsx`, `fineGiornata.ts` e schermata giornaliero canonico. Migrazioni candidate: chiave operazione parse voce e conferma materiale durevole, solo dopo verifica degli oggetti esistenti e granularità. Vincoli compositi e policy per azienda/commessa; niente scritture libere di identità dall'app.

Test: ricarica app/browser dopo registrazione; perdita rete prima/dopo upload/parse; Blob quota piena; cambio azienda mentre coda in volo; retry parallelo e refresh token; stessa persona su due cantieri e aziende; cambio giorno a pagina aperta; richiesta materiale non equivale a consegna/stock decrementato.

### P2 — Attività con query limitate e autorizzate

Passare da full scan a query server filtrata, cursore stabile e aggregati autorizzati. Richiedere solo le colonne della vista; riesaminare gli embed `warehouse_costs(amount)` e `marketing_opportunities(value)` a `UnifiedTasks.tsx:236` rispetto ai permessi effettivi. La presenza di colonne nel select non prova una fuga dati, ma non basta nasconderle in UI: verificare view/RLS/ACL reali con ruoli negativi. Conservare separazione `tasks`/`tasks_personali_e_aree`, stati personalizzati, viste, ruoli ufficio e presa in carico.

Non sostituire tutti gli stati con un enum globale del master: mantenere significati semantici configurabili e mappare gli stati dei moduli. Non applicare reorder all'intero insieme non caricato: definire ordinamento e spostamento coerenti con filtri/viste e concorrenza. Picker dipendenze: ricerca server, query key che include task escluso, errore distinguibile da “nessuna dipendenza”; validazione cicli e tenant nel DB da verificare prima di considerare dipendenze complete.

File: `UnifiedTasks.tsx`, `dashboardTasks.ts`, `taskStatuses.ts`, `useTaskStatuses.ts`, componenti viste e `TaskDependencySection.tsx`. Migrazione candidata: RPC/vista invoker per filtri e aggregati e indici derivati da EXPLAIN con dati sintetici rappresentativi; mai SELECT* o grant generico per risolvere privilegi. Reuse ricerca esistente se supporta filtri e ACL richiesti.

Test: 50k task sintetici, caricamento limitato iniziale, conteggi equivalenti a riferimento autorizzato, cursori senza salti/duplicati in concorrenza, utenti personali/team/ufficio e commessa riservata, stati finali personalizzati, filtri e URL salvati, task senza assegnatario, dipendenze cicliche/cross-tenant, reorder su viste filtrate. Misurare richieste, byte, p95 e piano SQL; nessun target prestazionale dichiarato raggiunto in questo audit.

## Dipendenze e parallelizzazione

1. Baseline/catalogo reale e matrice permessi condivisa MP00/01/02: blocca decisioni su migrazioni e adapter, non le correzioni DTO pure.
2. Contratto eventi/azioni tenant-scoped: prerequisito per multi-intento, retry voce e automazioni operative. Un solo responsabile delle migrazioni, revisione indipendente di policy e privilegi.
3. In parallelo dopo contratto: (A) identità azioni e conferme WhatsApp; (B) DTO voce/bozze offline/fine giornata; (C) query e UX Attività. Ogni gruppo mantiene il proprio percorso canonico e può preparare test sintetici prima delle migrazioni.
4. Adapter Meta/Locale solo dopo prova di collegamento effettivo: separare trasporto/sessione/provider dal dominio condiviso; non copiare il processor, non mescolare trigger o credenziali tra i due canali.
5. Integrazione con MP06–11 attraverso eventi e identificativi origine: task→richiesta materiale/acquisto→stato consegna→Campo; rapportino→rendiconto/Programmazione; eventi→Regia/Mappa. I trigger configurabili restano nel motore automazioni esistente e disattivati fino ad autorizzazione.
6. Gate finale: revisione permessi/tenant indipendente, replay test provider simulati, test DB locale su clone sintetico, UI su Demo autorizzata senza modifiche reali, test/build globale coordinati dal responsabile. L'audit non autorizza attivazioni produzione.

## Sviluppi recenti da preservare

Git conferma sviluppo sostanziale già integrato: `a28a3b758` (02/12, incarichi multipli/riepiloghi/notifiche Programmazione); `24bd01982` (materiali/fine giornata/approvazioni spese); `b8d7161e2` (spese Campo/materiale mancante/risposte ufficio/QR mezzi); `da4500e29` (rapporto rapido, voce, squadra e fasi); `388de0add` (WhatsApp attività/ticket/preventivi riprendibili); `f83cb666e` (bolle/rapportini/ufficio WhatsApp); `bdb00beb1` (sicurezza e mezzi senza rete); `dbf79dc87` (richieste domani e segnalazioni offline); `cb4176c01` (Regia/personale/calendario/i18n ufficio). Date e titoli git dimostrano presenza locale, non rilascio o assenza regressioni.

Migrazioni preesistenti da controllare nel catalogo prima di proporre altre: `20281018180000_campo_rapportini_protocollo.sql`, `20290422150000_rapportini_modifica_e_fasi_idempotenti.sql`, `20290422230000_whatsapp_rapportini_squadra.sql`, `20290315000001_office_area_tasks.sql`, `20290629100100_attivita_ufficio_commessa_senza_margini.sql`, `20290529110300_campo_spese_costi_e_note_spese.sql`, `20290610100500_campo_materiale_avvisa_chi_lo_chiede.sql`, `20261201164026_company_openwa_isolated_sessions.sql`, `20261201172932_company_openwa_operations.sql`, `20261201204756_company_whatsapp_provider_automation_events.sql` e `20290802130300_commercial_openwa_visible_pagination.sql`. Il timestamp nel nome non è prova di applicazione né ordine effettivo del catalogo.

## Controlli eseguiti separatamente

### Campo, Attività e simulazione bot operativo

Eseguito `npx vitest run --maxWorkers=2` sui file `campoVoiceProposal`, `campoSimulazioniOperative`, `campoSpeseSegnalazioni`, `dashboardAgenda`, `attivitaTeamVisibility`, `contractOfficeTasks`, `whatsappOperationalTriage`, `whatsappAssistenteDemo` in `src/test/logic/*.test.ts`: **8 file, 664 test passati**, exit 0. La simulazione bot usa database finto, AI e provider mock, aziende/URL sintetici; nessun invio reale. Il passaggio dei test non copre automaticamente i gap sopra: per esempio i tre test del normalizzatore non verificano conservazione sicurezza/eventi.

### Retry e sequenze WhatsApp

Eseguiti `whatsappLocaleSequenza.test.ts` e `whatsappOperationsSafety.test.ts`: **2 file, 24 test passati**, exit 0. Sono verifiche sintetiche/source-contract e helper, non proof di esecuzione dei trigger/RLS hosted.

Totale di questo sotto-audit: **10 file e 688 test passati**. Nessuna suite globale/build ripetuta da questo agente. Nessuna verifica runtime di QR/sessione/consegna WhatsApp, bucket audio, sincronizzazione reale offline, catalogo RLS installato, automazioni attive o dati delle aziende: restano evidenze richieste al coordinatore e ai successivi gate locali. Nessun claim di completamento funzionale online.
