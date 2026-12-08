# Edilizia in Cloud — piano esecutivo integrato Operations OS 360°

Data: 3 dicembre 2026. Baseline analizzata: `10d1282863a175e12f4b4d2ac625e8a4d60992b3`.
Branch locale: `codex/operations-os360-audit-20261203`.

> Aggiornamento implementazione: il piano e le evidenze sotto descrivono la fase00. Le successive patch locali e i gate effettivamente verificati sono tracciati in [INCREMENTO_01.md](INCREMENTO_01.md), [INCREMENTO_02.md](INCREMENTO_02.md) e nel backlog aggiornato; non considerare il paragrafo storico “soltanto documenti” come stato attuale del working tree.

## 1. Risultato, perimetro e stato effettivo

Questo è un unico programma di evoluzione del prodotto. I numeri 00–12 identificano aree di requisiti, non tredici applicazioni né tredici nuovi motori. La prima consegna è la fase 00: lettura integrale, confronto con il repository aggiornato, audit mirati, piano e backlog verificabili. **Non è l'annuncio che l'intero OS sia implementato.**

In questa fase sono stati modificati soltanto documenti e artefatti locali di audit. Nessun push, deploy, DDL/DML remoto, invio reale, cambiamento di dati clienti o attivazione di automazioni. Il catalogo remoto è stato consultato con sole SELECT di metadati; non sono stati estratti documenti, conversazioni o registrazioni dei clienti.

L'app ufficiale è stata consultata autenticata dentro **Demo Azienda 2**: Attività, Regia, Programmazione, Mappa, una commessa con rapportini/materiali, Automazioni e pagina WhatsApp Locale. I percorsi e i limiti sono in [RICOGNIZIONE_DEMO.md](RICOGNIZIONE_DEMO.md). Nessuna creazione/modifica/approvazione/pubblicazione/invio effettuata. La consultazione non dimostra i flussi di scrittura né i permessi di ruoli diversi dall'account disponibile. Il localhost usa il backend cloud: prima di prove che scrivono occorre un ambiente separato con soli dati sintetici.

**Vincolo aggiornato e confermato dall'utente:** il bot operativo e le nuove automazioni OS 360° usano **Meta / WhatsApp Business API, escludendo WhatsApp Locale**. Locale resta separato; nessun nuovo ponte, fallback o instradamento OS verso Locale. Le integrazioni Locale preesistenti non vengono disattivate o modificate. I riferimenti alla sua parità nei tre audit precedenti sono osservazioni storiche, non lavoro autorizzato nel pilot.

Sono stati letti README, prompt 00–12, MASTER_PLAN_COMPLETO e i due master di coordinamento allegati, oltre a CLAUDE.md. Il consolidato contiene integralmente README e tredici prompt, con soli separatori aggiuntivi; i due coordinamenti hanno SHA-256 identico. Il manifest delle fonti è in [inventario.json](inventario.json).

Gli allegati sono requisiti e ipotesi da verificare. Non sostituiscono le evidenze del codice né autorizzano operazioni vietate dalla richiesta corrente. In particolare, le precedenti autorizzazioni al rilascio di altri lavori **non si estendono a questo progetto locale**.

## 2. Baseline e qualità delle evidenze

| Verifica | Esito osservato | Limite |
|---|---|---|
| Allineamento iniziale | Fast-forward locale a main `10d128286`; albero tracciato iniziale pulito | I file non tracciati di lavori precedenti sono conservati |
| Cronologia SQL | 6.713 versioni locali e remote, massimo `20290808233000`, zero versioni duplicate; digest delle versioni ordinate identico | Non prova identità dei corpi SQL, correttezza RLS o esecuzione dei flussi |
| Campione schema | RLS attiva nelle 12 tabelle censite; `tasks` ha 22 policy, `orders` 18, `automation_flows` 16 | Numero di policy e RLS attiva non equivalgono a isolamento dimostrato |
| Figlie senza company_id | `task_dependencies` e `order_employees` nel campione | Verificare l'antenato e tutti gli ingressi; non duplicare il tenant automaticamente |
| Test locali mirati | Permessi/governance: 378; input/Attività: 688; moduli operativi: 97 | Test sintetici/helper/source-contract, con provider simulati; dettagli in [VERIFICHE.md](VERIFICHE.md) |
| UI ufficiale Demo 2 | Consultazione autenticata dei moduli principali completata | Nessuna scrittura, misura payload o verifica con ruoli negativi; due anomalie UI registrate |
| Performance | Full scan Attività identificato nel codice | Nessun p50/p95 nuovo misurato; stime algoritmiche distinte da benchmark |
| Build e replay globale | Non eseguiti per questa consegna documentale | Obbligatori sui successivi incrementi applicativi/SQL; non riusare i vecchi numeri come esito del nuovo OS |

Classificazione usata: **E** presente nel codice; **P** presente ma con lacune; **NV** funzionamento non verificato; **A** assenza dimostrata nel perimetro indicato. “Pubblicato” richiede anche evidenza di applicazione/deployment della versione corretta; “completato” richiede prove del comportamento. Un documento storico di rilascio non basta da solo.

## 3. Cosa esiste e cosa va esteso

| MP | Stato e fonti concrete da riusare | Lavoro residuo prioritario |
|---|---|---|
| 00 Audit | Tre audit locali; catalogo/versioni; `CLAUDE.md`, types Supabase, fixture e CI esistenti | Ampliare osservazione dei casi non coperti, misurare baseline prestazioni e matrice endpoint/permessi prima delle patch |
| 01 Permessi | **E/P** `usePermissions`, `useUserPermissions`, `accessiEffettivi`, `modificaSegueVisibilita`, `OrderDataPermissions`, `commercial/access`, `useCommercialAccess` | Inventario autorità server, spiegazione dei diritti effettivi, revoca durante lavoro, riproduzione dei contratti SQL segnalati |
| 02 Governance | **E/P** builder e salvataggio atomico/versionato; preview pura; `process-automation`, guard/fence commerciali; routine e code | Politica aziendale uniforme a sei modalità, eccezioni/efficacia/approvazioni e catalogo degli eventi operativi |
| 03 WhatsApp | **E/P** registry con **32 tool**, grants, conferme congelate, cache, sessioni; trigger automazioni Meta/Locale distinti già presenti | PK task legata al messaggio, pratica multi-intento durevole su Meta; Locale escluso dalle nuove automazioni |
| 04 Campo/rapportini | **E/P** `voiceProposal`, `useRapportinoVocale`, parser edge, IndexedDB/sync queue, foto/materiali/spese/sicurezza | Campi vocali persi, bozza audio durevole nel flusso voce, stato materiali fine giornata persistente e per commessa |
| 05 Attività | **E/P** `UnifiedTasks`, stati e viste salvate, uffici, presa in carico, checklist, dipendenze, task personali/aree | Paginazione funzionale sul server, aggregati autorizzati, ricerca dipendenze, routing delle richieste ed esiti parziali |
| 06 Programmazione | **E/P** incarichi continuativi, ruoli, giorno/settimana/persona/commessa/periodo, ricorrenze, versioni, preflight, notifiche; commit `a28a3b758` | Integrare fabbisogni e blocchi alle fonti native, senza creare un altro pianificatore |
| 07 Commessa | **E/P** `OrderDetail`, cinque macroaree, `detailNavigation`, attività, materiali, costi, sicurezza, rendiconti e SAL | Riepilogo operativo piccolo/lazy, link canonici e compatibilità, stessa prontezza della Regia |
| 08 Materiali | **E/P** approvvigionamento, quantità riservate/disponibili, uscita v2 idempotente, ricezione ODA/DDT/residui | Collegare richiesta→fase/intervento→copertura; verificare split, unità, concorrenza e resi su procedure native |
| 09 Regia | **E/P** `useRegiaOperativa`, `useAzioniRegia`, agenda 14 giorni, ticket, ODA, approvazioni e lavori | Stati errore/ignoto/non autorizzato distinti da zero; prontezza spiegabile condivisa |
| 10 Mappa | **E/P** `VistaMappa`, `MappaOperativa`, `useStradeGiri`, `mappa-operativa`, calcoli condivisi | Layer operativi autorizzati e coerenti; limiti espliciti, dati assenti, revoca cache; nessun nuovo tracking personale |
| 11 Risorse/extra | **E/P** HR/assenze, riconciliazione ore, piano mezzi, SicurezzaCommessa, `ordini_variazione`/approvazioni | Adapter comuni; inventario del ramo legacy `varianti_cliente`; nessuna fusione distruttiva |
| 12 Qualità | **E/P** suite CI, fixture native, test source-contract/UI e replay storico | Scenari integrati, concorrenza, offline, sicurezza e benchmark per ogni incremento; build finale isolata |

### Sviluppi recenti da preservare

- Programmazione: cinque migrazioni già presenti `20290803100000`, `20290804110000`, `20290805100000`, `20290805130000`, `20290806100000`. Non ripetere incarichi, ruoli, periodo o promemoria già realizzati.
- Campo: commit `24bd01982`, `b8d7161e2`, `da4500e29`, `bdb00beb1`, `dbf79dc87`; esistono spese, segnalazioni e numerose operazioni offline. Il gap audio non implica assenza di offline nell'intera app.
- WhatsApp: `388de0add`, `f83cb666e` e migrazioni provider `20261201204756`, `20261201212300`. Gli eventi Meta e Locale sono distinti; non realizzarli una seconda volta.
- Materiali: `20290801083000_ciclo_materiali_integrato.sql`, uscita v2 e collegamento ricezioni/DDT. Il saldo deve continuare a provenire dai movimenti nativi.
- Extra: `20290701090000_lavoro_extra_accettato_senza_documento.sql`; esiste già l'approvazione con vincoli e idempotenza.
- Sicurezza/compatibilità: `20290807110000` e le correzioni `20290808…` per callback, antenati, conversazioni e fisco. Nessun bypass generale di trigger/RLS per semplificare il nuovo OS.
- I due ultimi commit fino alla baseline riguardano il blog: non aggiungono funzionalità operative. Le note del 2–3 dicembre sono fotografie storiche da confrontare con codice e catalogo.

## 4. Decisioni architetturali e correzioni alle proposte

| ADR | Decisione | Motivo / alternativa scartata |
|---|---|---|
| 01 | Un prodotto, fonti di dominio native | Nessun secondo task manager, pianificatore, inventario o cruscotto finanziario |
| 02 | Estendere code/worker e registri presenti | `automation_trigger_events`, `automation_execution_log`, outbox e guard già esistono; un bus nuovo richiede una lacuna dimostrata |
| 03 | Distinguere policy di esecuzione, stato workflow e stato della pratica | OFF/manuale/simulazione/proposta/automatico/approvazione non sono nuovi stati universali di ogni task; draft/published e pending/claimed/failed restano concetti diversi |
| 04 | Conservare compatibilità dei permessi finché non è deciso il cambiamento | Alcune eredità vista→modifica sono esplicite; rimuoverle senza diff potrebbe bloccare lavoro lecito. Deny/sola lettura e autorità effettiva restano controllati sul server |
| 05 | Separare messaggio, azione, revisione e tentativo | Una PK task uguale al messaggio non supporta due azioni. Un hash del testo o il solo indice della risposta AI non sono identità robuste |
| 06 | Bot operativo e nuove automazioni OS solo su Meta / Business API | Conferma esplicita dell’utente: Locale escluso. Conservare separazione e configurazioni preesistenti; nessun adapter o fallback Locale nuovo |
| 07 | DTO voce esplicito, non pass-through di JSON AI | Conservare fatti informativi validati e proposte, scartare identità/approvazioni arbitrarie. L'alert sicurezza edge esiste già: non duplicarlo |
| 08 | Offline come estensione della sync queue | Riutilizzare owner/tenant, operationId, lease e ricevute; non una seconda coda audio con altri criteri di revoca |
| 09 | Prontezza deterministica e autorizzata | Una fonte mancante/negata non vale “tutto pronto”. Non calcolare indicatori da dati vietati e nascondere soltanto il dettaglio |
| 10 | Mappe e routing condivisi | Codice attuale: contenitore Leaflet e layer vettoriale MapLibre/OpenFreeMap secondo configurazione; OSRM dedicato se configurato, HERE come fallback. Nessuna sostituzione del provider basata sui soli documenti |
| 11 | GPS registrato, pianificato e ignoto distinti | Le timbrature non sono tracking live; non inferire viaggio o presenza attuale. Qualunque nuova raccolta continua è fuori dal pilot iniziale |
| 12 | Compatibilità link e dati storici | `section-attivita` e vista canonica `tab=cantiere&vista_cantiere=ufficio` hanno semantiche da censire; niente rinomina automatica o modifica di PK storiche |
| 13 | Niente exactly-once distribuito promesso | Unicità degli effetti nativi per chiave e transazione; esito esterno incerto da riconciliare prima di ritentare |
| 14 | Migrazioni solo dopo contratto e confronto catalogo | Nessuno schema “OS universale” preventivo, nessuna rinumerazione/cancellazione dello storico. In questa fase non si applica alcuna migrazione |

### Proprietà dei dati

| Fatto | Fonte autorevole | Cosa non deve diventare una seconda verità |
|---|---|---|
| Attività umana/richiesta operativa | Task e relativo workflow nativo; riferimenti a origine/commessa/ufficio | Un task non copia saldi stock, consensi, stato fattura o contratto come stato indipendente |
| Piano e incarichi | Programmazione nativa e versioni | Incarico non è presenza, ore, costo, diritto amministrativo o nomina di sicurezza |
| Ore/costi | Rapportini/HR e riconciliazione nativa | Non sommare due volte ore HR e rapportino |
| Materiali | Movimenti, riserve, ODA, ricezioni e DDT nativi | Ordinato, ricevuto, consegnato e consumato non sono sinonimi |
| Extra/consenso | Workflow variante/contratto approvato | Testo del cliente o proposta AI non è accettazione contrattuale |
| Prontezza e mappa | Proiezioni dei fatti autorizzati con data, regola e fonte | Semaforo e pin non producono movimenti o pubblicazioni |
| Esecuzioni automatiche | Registri/queue/outbox esistenti + policy versionata | Conferma in UI, consegna al provider e consegna al destinatario sono esiti diversi |

## 5. Contratti comuni prima del lavoro parallelo

### Evento e azione

Schema logico, da mappare nei record/payload esistenti prima di aggiungere colonne:

```text
schema_version, event_id, company_id,
actor_id + actor_kind, source_channel + provider + source_message_id,
correlation_id + causation_id,
case_id opzionale, action_id stabile, action_revision,
entity_type + entity_id + order_id/fase_id se autorizzati,
occurred_at + recorded_at, policy_version,
status + result_reference + error_code + retryability
```

L'azienda e le identità vengono risolte/verificate dal server. I campi sensibili restano nel dominio autorizzato; l'evento trasporta riferimenti minimizzati. Una sola fonte emette l'evento per ogni effetto: inventariare i trigger già attivi per evitare doppie emissioni dal nuovo adapter.

Persistenza del piano azioni **prima** degli effetti. Il retry riprende la stessa azione e il risultato memorizzato; una seconda azione esplicita riceve altro ID. Correzione = nuova revisione che invalida conferme precedenti, non riuso silenzioso di una vecchia approvazione. Non ricalcolare gli ID da una nuova risposta AI dopo un successo parziale.

La deduplica di trasporto è per tenant/provider/messaggio. La convergenza WhatsApp/App deve usare un identificativo operazione condiviso o un collegamento verificato: non accorpare automaticamente due richieste simili solo per testo. L'identità di un tentativo esterno e quella di un addebito AI sono distinte dall'identità dell'operazione.

### Policy aziendale e approvazioni

Risolutore unico server, mappato alle strutture esistenti: entitlement piattaforma → configurazione tenant → eccezione autorizzata commessa/ufficio → regola/versione → autorizzazioni correnti di attore e destinatario → preferenze di canale/orario. Eccezioni non possono superare un deny, un blocco account o un limite di autorizzazione. Il modello non concede diritti.

- **OFF:** nessun effetto, nessun invio o recupero retroattivo implicito.
- **Manuale:** esecuzione solo su comando autorizzato, non da timer/evento automatico.
- **Simulazione:** piano e spiegazioni; niente scritture business, enqueue di effetti o chiamate a provider a pagamento. Eventuale audit tecnico separato e dichiarato.
- **Proposta:** contenuto/versione congelati, conferma selettiva e riesame di permessi/fonte prima del consumo.
- **Automatico:** solo azioni ammesse e limiti espliciti; kill switch tenant/regola, quote, quiet hours, fair scheduling.
- **Approvazione:** livelli/approvatori configurati, scadenza, segregazione dei compiti quando richiesta; modifica o revoca invalida il consenso pendente.

Non convertire in massa le regole già attive. Il primo incremento applica la nuova policy solo a regole nuove/esplicitamente migrate e inizialmente disattivate. Il `execution_mode` degli agenti Silvio è un gate distinto, non il sostituto della policy aziendale.

### Prontezza

DTO minimo: commessa/intervento/giorno, versione regole, `evaluated_at`, copertura delle fonti, stato, motivi consentiti, riferimenti e azioni consentite. Stati: pronto / con riserva / da verificare / a rischio / bloccato / dati insufficienti. Un blocco certo prevale su un eventuale punteggio. Una fonte negata o fallita non diventa né zero né indicatore derivato che ne riveli il contenuto.

La prima versione è un calcolo puro testabile su DTO già autorizzati. Aggregazione server e indici solo dopo misure; niente snapshot globale accessibile a ruoli con scope diversi. I moduli consumano lo stesso contratto, senza ricreare formule.

## 6. Ordine esecutivo, dipendenze e checkpoint

```mermaid
flowchart TD
  F00[00 Inventario, schema e baseline] --> F01[01 Permessi, revoche e contratti SQL]
  F01 --> F02[02 Contratti azioni, eventi e policy]
  F02 --> WA[03 WhatsApp: identità e conferme]
  F02 --> CA[04 Campo: DTO, voce e fine giornata]
  F02 --> AT[05 Attività: query e workflow]
  WA --> IN[06 Integrazioni native di dominio]
  CA --> IN
  AT --> IN
  IN --> RD[07 Prontezza autorizzata condivisa]
  RD --> UI[08 Regia, Commessa, Programmazione e Mappa]
  UI --> QA[09 Collaudo integrato e build locale]
  F01 -. verifiche continue .-> QA
```

Il diagramma rappresenta dipendenze di integrazione: test puri, censimenti e UX possono partire prima; una fonte non verificata non abilita effetti reali.

| Fase / priorità | Consegna concreta | File/aree principali | Migrazioni e uscita dalla fase |
|---|---|---|---|
| F00 / P0 | Inventario, piano, matrice prove/limiti; ricognizione Demo 2 in sola consultazione | Questi documenti; tre audit; schema/types; note rilasci | Nessuna DDL. Ampliare i casi UI non coperti e misurare benchmark di partenza; registrare i punti non verificati |
| F01 / P0 | Matrice capability×ruolo×azienda×risorsa e test positivi/negativi; replica dei problemi SQL già documentati | `usePermissions`, `OrderDataPermissions`, `accessiEffettivi`, `useCommercialAccess`, worker, fixture native | Solo adapter puntuali dopo prova rossa nativa; zero nuovi grant generici. Nessuna regressione su letture/scritture lecite |
| F02 / P0-P1 | Contratti comuni, catalogo dei produttori/consumatori, risolutore policy e piano di compatibilità | `commercialAutomation`, `automationTriggerAccess`, `process-automation`, builder/preview; tipi condivisi di dominio | Estendere config/versioni correnti. Schema nuovo ammesso solo con lacuna persistente provata e revisione indipendente |
| F03 / P1 | Multi-azione WhatsApp Meta, correzioni/retry per azione; Locale escluso dal pilot | `whatsapp-ai-processor/index.ts`, `tools/registry.ts`, `frozenConfirmation`, `sessionState`, `crea_attivita_ufficio`, trasporto Meta | Eventuali chiavi origine/azione additive. Non cambiare PK storiche; non clonare processor o confondere canali |
| F04 / P1 | DTO voce completo; bozza audio durevole; materiale fine giornata per contesto | `voiceProposal`, `useRapportinoVocale`, `parse-rapportino-ai`, sync queue/processor, `FineGiornataCaposquadra` | Normalizzazione: zero DDL. Audio e stato finale: aggiunte minime solo dopo verifica degli oggetti esistenti |
| F05 / P1 | Attività con query server limitate, aggregati autorizzati, routing e ricerca dipendenze | `UnifiedTasks`, `dashboardTasks`, task statuses/views/dependencies, API ricerca esistenti | Eventuale RPC/view invoker e indici motivati da EXPLAIN sintetico; non scaricare 50k righe per la giornata |
| F06 / P1 | Collegare richieste a persone/mezzi/materiali/extra e piano nativo | Programmazione, procurement/warehouse, HR, piano mezzi, sicurezza, varianti | Prima usare FK/commandi nativi. Solo relazioni mancanti, non tabelle alternative di stock, piano o varianti |
| F07 / P1 | Prontezza spiegabile, data/fase e regole tenant, senza effetti | Cruscotto Programmazione e adapter di fonte; modulo puro condiviso da definire | Nessuna DDL per il calcolo puro; eventuale proiezione/RPC autorizzata soltanto se necessaria e misurata |
| F08 / P1-P2 | Widget e drill-down coerenti nelle UI esistenti, mappa lazy e link compatibili | `useRegiaOperativa`, `useAzioniRegia`, `OrderDetail`, `detailNavigation`, `VistaMappa`, `MappaOperativa` | Nessuna nuova cartografia. Compatibilità dei vecchi link; errori/ignoto/negato distinti da zero |
| F09 / P0 trasversale | Collaudo integrato, performance e build locale della versione finale | Suite esistenti, fixture/runner SQL, test mobile, replay, build | Nessun rilascio in questa autorizzazione. Registrare limiti, falliti/saltati, rollback e versione esatta |

Il backlog puntuale, con responsabili di area, dipendenze, test e criteri di accettazione, è in [backlog.csv](backlog.csv). Le fasi non equivalgono a date promesse; stime e parallelismo vanno aggiornati dopo F00/F01.

## 7. Catalogo minimo delle automazioni operative

Prima di implementare ciascuna riga: censire il produttore già esistente, la chiave naturale, la regola di apertura/aggiornamento/chiusura e il destinatario autorizzato. Le righe sotto sono obiettivi da mappare, **non eventi dichiarati tutti già implementati**.

| Famiglia | Fonte / comportamento da specificare | Vincolo |
|---|---|---|
| Rapportino mancante/approvato/rifiutato | Programma effettivamente pubblicato + rapportino nativo e sue revisioni | Azienda senza timbrature gestita; assenza non diventa rapporto mancante |
| Richiesta senza responsabile/scaduta | Task/ufficio, SLA, calendario e stato di attesa | Inbox autorizzata se nessuna regola; mai primo utente trovato |
| Materiale insufficiente / consegna parziale / ODA ritardato | Richiesta, riserve, residui ODA/DDT e data necessaria | Nessun acquisto/invio o scarico inventato dal modello |
| Assenza / sovrapposizione / squadra scoperta | Assenze e piano nativi con versione | Proposta di sostituzione; non riscrivere automaticamente un piano pubblicato |
| Mezzo guasto / attrezzatura mancante | Manutenzione, disponibilità e assegnazioni | Guasto su più interventi non crea ticket duplicati |
| Fase conclusa / extra da verificare | Avanzamento confermato, workflow variante | Non equivale a SAL, consenso cliente o fattura |
| Documento mancante / cantiere bloccato | Evidenze sicurezza/documenti/prerequisiti autorizzati | Esito ignoto distinto da conformità; valutazione umana per rischi gravi |
| Chiusura e richieste residue | Checklist nativa, rientri, collaudi, rendiconti | Chiusura amministrativa distinta da criticità aperta |
| Briefing mattina/sera/settimana | Aggregati autorizzati e versione del piano | Testo deterministico; AI opzionale senza inventare numeri |
| Attese esterne / ricorrenti / errore AI persistente | Stato di attesa, prossimo controllo, routine e health esistenti | Convertire in task solo errori persistenti e azionabili, con deduplica |

Per tutte: nuove regole OFF/simulazione; quiet hours e timezone Europe/Rome; revoca verificata al claim e prima dell'effetto; stop tenant/regola; nessun recupero retroattivo silenzioso; esito incerto riconciliato. Una fonte risolta chiude o propone chiusura solo con coerenza di dominio.

## 8. Migrazioni, sicurezza e rollback

Registro delle migrazioni candidate, senza SQL da applicare e senza timestamp prenotati:

| ID | Quando serve | Scelta minima / controlli |
|---|---|---|
| M0 | Solo audit/contratti/DTO/link | Nessuna migrazione |
| M1 | Persistenza stabile azione→origine non coperta dal modello esistente | Campo/relazione additiva; unicità tenant+azione; revisione; compatibilità con task storici. Originale, azienda e padre verificati sul server |
| M2 | Modalità/eccezioni/approvazioni tenant non rappresentabili nelle config versionate correnti | Una fonte policy comune, non una tabella per modulo; revisione, efficacia, ambito e approvatori. Nessuna conversione automatica delle regole attive |
| M3 | Audio con replay upload/parse o conferma materiali durevole non già modellati | Riutilizzare owner/tenant/operation receipts; chiave contesto completa; retention/accesso audio; dati cliente invariati |
| M4 | Filtri/aggregati task e readiness richiedono aggregazione server | RPC/view con autorizzazione effettiva e DTO minimali; indici da piano misurato, non da intuizione. Nessun `SELECT *` su colonne protette |
| M5 | Relazioni richieste↔fase/intervento/risorsa effettivamente mancanti | FK e vincoli coerenti con il tenant del padre; niente copia dello stato autorevole |
| M6 | Bug di callback/contratto riprodotto | Adapter chiuso a sorgente/chiamante/ACL verificati; non trasformare ingressi generali in DEFINER o concedere DML privilegiato ai client |

Vincoli: snapshot delle policy e dei corpi coinvolti; fixture reali PostgreSQL con JWT/ruoli sintetici, trigger/FK e ACL nativi; test sia autorizzati sia negati. Tabelle figlie, storage, ricerca, export, badge, AI, queue e Realtime fanno parte della stessa superficie di accesso. Il permesso sul padre non concede automaticamente quello sulla figlia. Revoca e cambio tenant devono eliminare i dati sensibili anche in cache e risposte tardive.

CLAUDE.md contiene istruzioni storiche sul riallineamento dei timestamp; il flusso CI corrente e i registri effettivi devono essere riconciliati prima di un futuro rilascio. **Questo piano non autorizza applicazione remota né riscrittura manuale della history.** Proposte non pronte fuori da `supabase/migrations`; versione nuova solo dopo confronto con main e registro. Migrazioni pubblicate immutabili.

Nessun backfill massivo sui clienti per provare il progetto. Eventuali backfill futuri devono avere ambito, anteprima, lotti, lock/statement timeout, idempotenza e autorizzazione separata. Fixture: transazioni annullate su database isolato; non usare un rollback in produzione come sostituto dell'isolamento.

Rollback applicativo: flag del nuovo incremento disattivo, lettori legacy compatibili e conservazione delle righe create. Non riattivare invii pendenti o regole vecchie per effetto del rollback. Per dati già consumati o effetti esterni, usare procedure native di rettifica/riconciliazione; non cancellare movimenti, documenti firmati, invii o history. SQL compensativo solo riesaminato e autorizzato.

## 9. Verifiche per fase e performance

1. **Permessi:** due tenant, utente multi-azienda, operatore/ufficio/acquisti/admin/esterno/sola lettura; risorsa assegnata/non assegnata; costi/margini/HR/GPS/audio negati; URL/ID diretto, RPC, storage, ricerca, export, notification, cache e Realtime. Ramo lecito obbligatorio per evitare falsi successi “nega tutto”.
2. **Comandi:** chiave stabile, due sessioni, retry dopo commit con risposta persa, payload cambiato con vecchio ID, conflitto di versione, revoca tra preview/claim/commit e tra render/invio; status parziale e dead-letter; loop/fan-out controllati.
3. **Input:** audio misto italiano/rumeno con 8+6 ore, materiale usato vs richiesto, correzione 15/non20, due cantieri omonimi, allegati successivi e messaggio citato; output AI/documento malevolo; nessuna decisione autorizzativa o contabile affidata al modello.
4. **Offline:** registrazione e riavvio, perdita rete prima/dopo upload/parse, spazio pieno, logout/tenant switch, lease scaduto, dati originali recuperabili e rettifica dopo approvazione senza alterare documenti firmati.
5. **Materiali/risorse:** 20 richiesti, 12 disponibili, 8 residui da ordinare; arrivo dopo posa, due prenotazioni sullo stock, ricezione parziale/resi, mezzo guasto su due cantieri, assenza dopo pubblicazione, variante rifiutata. Bozza ordine distinta da invio.
6. **Prontezza/UI:** stessa fonte e stesso esito autorizzato su Regia/Commessa/Programmazione/Mappa; conteggi coerenti con drill-down; fonti negate/errore/ignote non mostrano “pronto”; link legacy e mobile precedente.
7. **Provider:** timeout/rifiuto/risposta incerta con adapter simulati. I test reali di consegna o servizi a pagamento richiedono autorizzazione specifica; l'audit non li effettua.

Dataset locali: 100/1.000/10.000/50.000 task, 1.000 commesse, 6.000 incarichi, commesse con molti allegati/righe e 1.000 pin. Profilo hardware/browser/rete/cache e permessi fissati; almeno p50/p95, richieste, byte, righe lette, memoria, errori, tempo di claim ed effetti, chiamate/costo AI e routing separati. La stima di 201 pagine per 50k task nel loader attuale è algoritmica, non una misura del p95.

Obiettivo iniziale delle viste operative: 2 secondi sul profilo di test concordato, **non SLA già conseguito**. Definire prima la baseline. Filtri/paginazione/aggregati sul server, lazy load, mappe solo on demand e invalidazioni mirate; virtualizzare dopo aver limitato i dati, non per nascondere il full download. EXPLAIN ANALYZE e carico soltanto su dati sintetici isolati. Niente benchmark sui clienti.

Gate di ogni incremento: prove rosse del difetto → patch minima → unit/test di contratto → SQL nativo positivo/negativo e concorrenza se coinvolto → UI locale con utenti sintetici → typecheck/lint pertinenti → revisione indipendente. Sul candidato integrato: replay completo, suite obbligatorie e build completa. I test passati oggi non chiudono i futuri gate.

## 10. Coordinamento, parallelizzazione e primo incremento

Audit eseguiti da tre sotto-agenti separati: permessi/governance; WhatsApp/Campo/Attività; Programmazione/Commessa/materiali/Regia/Mappa/risorse. Le nomenclature Haiku/Sonnet/Opus degli allegati non sono disponibili come tali nell'interfaccia usata: è stato ereditato il modello della sessione, senza inventare nomi effettivi, token o costi non esposti. Un revisore nuovo controlla il piano integrato senza averlo scritto.

Durante l'implementazione: un proprietario per file/servizio condiviso e **un solo integratore delle migrazioni**. Matrice test e audit si possono parallelizzare subito. Dopo F02 si possono separare adapter WhatsApp, Campo e query Attività; chi modifica i contratti condivisi li congela prima dell'integrazione degli altri. Materiali e persone/mezzi possono avanzare separatamente sui rispettivi adapter dopo il contratto fonte/stato. Non far scrivere da agenti diversi la stessa policy, il medesimo worker o una seconda formula readiness.

Ordine del primo incremento locale:

1. Usare la ricognizione autenticata Demo 2 già eseguita come baseline e riprodurre le anomalie soltanto in locale; ampliare casi non coperti senza premere pubblica/invia/modifica o attivare regole. Nuove automazioni WhatsApp esclusivamente Meta / Business API.
2. Preparare ambiente dati sintetico isolato e matrice F01; riprodurre i contratti SQL segnalati dalle note recenti prima di considerarli bug confermati sulla versione corrente.
3. Congelare contratto azione/origine/revisione e test rossi di due attività da un messaggio; in parallelo specificare DTO voce e stati materiale.
4. Correzione locale incrementale della perdita dei campi informativi voce e dell'identità azione, mantenendo conferme e ACL. Nessun nuovo bot/adapter Locale nel progetto; migrazioni soltanto dopo il relativo riscontro.
5. Solo dopo quei checkpoint: completare workflow richieste e integrazioni; poi prontezza e UI. Non anticipare nuovi semafori/automazioni su fonti incomplete.

La fase 00 consegna questo piano e le evidenze disponibili. Restano aperti casi UI non coperti e anomalie osservate, baseline prestazioni, prove SQL native dei candidati e implementazione delle fasi successive. Nessun nuovo OS completo, tracking live, autonomia aziendale a sei modalità o parità bot Meta/Locale viene dichiarato già funzionante da questa consegna.


### Correzioni dopo revisione indipendente e ricognizione

Il gate B28 dipende esplicitamente dalla chiusura del P0 B02: prova nativa rossa→correzione→verde con casi negativi, oppure non riproducibilità sulla versione corrente motivata. Il gate non può ignorare un P0 aperto. B30 registra l’errore osservato nella lettura coda Locale come diagnosi UI separata dal pilot OS: non autorizza nuovi invii o automazioni Locale. Il confronto rate/fatture della commessa mostra un avviso da distinguere tra dato incoerente ed errore di lettura, senza modificare rate cliente. La checklist numerata dei 14 scenari MP12 è in VERIFICHE.md.

## Aggiornamento locale — incremento06, 4 dicembre2026

Esteso il dominio esistente con prontezza unica autorizzata per Regia,
Programmazione e Mappa; riuso preflight assenze/mezzi e piano materiali,
nessuna nuova migrazione o planner. B19/B21/B22/B24/B25 avanzano ma rimangono
parziali: sicurezza/prerequisiti, scheda Commessa, layer ulteriori e lifecycle
automazioni restano aperti. Prove e limiti in [INCREMENTO_06.md](INCREMENTO_06.md);
evidenze finali in `work/operations-os360/increment06-validation.json`.
Nessun push/deploy o attivazione di automazioni.

## Aggiornamento locale — incremento07, 5 dicembre2026

Semplificata Programmazione con testata stabile e separazione dagli incarichi
continuativi; preservati deep link, planner/RPC e selezione multipagina. B23
avanza con prontezza comune lazy e progressiva nella sola Panoramica Commessa,
giorno esplicito e collegamenti alla medesima giornata. Nessun nuovo motore o
DDL; corretto il recupero di cache non attuali nel percorso degli incarichi.
[INCREMENTO_07.md](INCREMENTO_07.md) documenta implementazione, prove e limiti.
Prossime dipendenze: fonti sicurezza/prerequisiti e varianti, lifecycle
automazioni, timeline/chiusura Commessa e collaudi integrati/performance.
Nessun push/deploy o attivazione di automazioni.


### Incremento 08 — workspace di Programmazione

[INCREMENTO_08.md](INCREMENTO_08.md) estende il planner esistente: risorse a
sinistra, scelta e creazione dei cantieri/interventi a destra, controlli compatti,
Giornata e Settimana uniformi. Include le correzioni di autorità del reader
settimanale e della ricerca, più la gestione degli stati legacy NULL emersa
nella prova browser reale. B24/B28/B29 avanzano localmente; il piano OS completo
resta parziale e nessun rilascio è autorizzato da questo incremento.


### Incremento 09 — armonia grafica

[INCREMENTO_09.md](INCREMENTO_09.md): superfici, filtri e badge uniformi nel
workspace esistente. Intervento visivo locale verificato con90 test mirati,
tipi, lint, build completa e browser; nessun avanzamento implicito dei moduli
OS ancora aperti.


### Incremento 10 — semplificazione del flusso

[INCREMENTO_10.md](INCREMENTO_10.md): ingresso unico per aggiungere lavoro,
Persone/Mezzi separati, dettagli progressivi e Settimana alleggerita. Tre
sotto-agenti tra autori/revisore,1877 test e build completa locali; prova nativa
di aggiunta/assegnazione/ripristino. Nessun rilascio o completamento implicito
dei moduli OS residui.


### Incremento 11 — elenco operativo e riepilogo condivisibile

[INCREMENTO_11.md](INCREMENTO_11.md): meno cornici/spazi, righe con note e
lavorazioni, snapshot nativo per copiare/scaricare/stampare/preparare testo.
Reader fasi con autorità attuale e paginazione. Test1918, controlli mirati finali,
build completa e prova reale del TXT locali. Nessun invio o rilascio; moduli OS
residui e validazioni esterne restano aperti.


### Incremento 12 — densità e contenuti subito leggibili

[INCREMENTO_12.md](INCREMENTO_12.md): testata/barra unica più compatte e righe
su tre colonne, note intere e nomi lunghi a capo. Revisione indipendente,
99 test mirati distinti, typecheck mirato, lint e build completa PASS.
Quattro interventi sintetici visibili senza scorrere in Demo Azienda 2 locale;
altezza delle due righe originali −32,6% a parità di viewport. Nessun rilascio
né completamento implicito dei moduli OS residui.


### Incremento 13 — Settimana compatta con persone e mezzi

[INCREMENTO_13.md](INCREMENTO_13.md): raggruppamenti Persona/Cantiere alleggeriti,
mezzi nominati dai reader già presenti e celle allineate in alto. Revisione
indipendente, 86 test mirati distinti, typecheck mirato, lint e build completa
PASS; browser nativo su Demo Azienda 2. Nessun rilascio o completamento implicito
del piano OS residuo. Proposte future: dettaglio laterale, ricerca e conflitti.


### Incremento 14 — dettaglio rapido nella Settimana

[INCREMENTO_14.md](INCREMENTO_14.md): pannello laterale non modale per note,
lavorazioni, persone e mezzi; espansione inline oltre i primi tre interventi.
Selezione derivata dai reader verificati, reset di autorità e focus corretto.
Revisione indipendente, 142 test mirati distinti, typecheck mirato, lint e build
completa PASS; prova reale su Demo Azienda 2 locale. Nessun rilascio o
completamento implicito del piano OS residuo.


### Incremento 15 — catalogo di aggiunta

[INCREMENTO_15.md](INCREMENTO_15.md): Cantieri e Altre attività distinti,
risultati piatti e descrizione attività separata dalla ricerca. 40 test mirati,
tipi, lint e build completa PASS; prova del modulo reale senza salvataggio.
Restano proposte: assegnazione rapida in aggiunta, filtri/paginazione ricerca,
rinnovo del dettaglio senza chiusura. Nessun rilascio o completamento OS implicito.


### Incremento 16 — scelta prima dell'aggiunta

[INCREMENTO_16.md](INCREMENTO_16.md): preparazione locale di orari, persone e
mezzi prima della conferma nei quattro ingressi del catalogo. Riutilizzati
reader, confronti temporali e writer nativi; reset di ambito, risposta tardiva
e focus corretti con revisione indipendente. 111 test mirati distinti, tipi,
lint e build completa PASS. Inserimento reale dimostrativo verificato prima e
dopo conferma e riavvio del backend. Nessun rilascio, pubblicazione o invio;
piano OS residuo e azioni batch restano ambiti distinti.

### Incremento 17 — Ricerca cantieri

Filtri aperti/tutti e recenti, paginazione server 12+sentinella, ricerca cliente nella stessa query e stato del selettore conservato tornando da Prepara. Revisione indipendente, 192 test distinti, 7 verifiche native SDK/RLS, typecheck UI mirato e build completa passati; prova browser su Demo Azienda 2 locale. Dettagli INCREMENTO_17.md. B24/B28/B29 avanzano localmente, OS360 complessivo resta parziale. Nessun push/deploy.

### Incremento 18 — Automazioni Meta e approvatori selettivi

Estesi builder/policy/ricevute native: directory flow-scoped e selezione nominativa fino a20 amministratori, cache e mutazioni protette dal cambio autorità, view-as consultabile, decisioni singole canoniche e scadenza aggiornata. Corretto controllo RLS sulla fonte per decisione/claim/verifica anche dopo revoca. Due candidati SQL fuori migrations, soltanto DB nativo isolato. Evidenze e limiti in INCREMENTO_18.md e increment18-validation.json. B08 e B28 avanzano; B26 resta aperto per lifecycle/catalogo, multilivello e provider non certificati da questa fase. Nessun push/deploy.

Chiusura incremento18: pagina semplificata dopo prova utente (quando parte/cosa fa/conferme), titoli reali e distinzione attività interna/messaggio. Finale130testmiratiPASS, tipi/lintsenzaerrori, build248/248 e browser con taskcreata una volta/rifiutoindipendente. Corretto anche ruolo JWT nella RPC separata del finish, regressione e review native PASS. Catalogo operativo completo e multilivello restano prossimi ambiti, non certificati da questa consegna.

### Incremento 19 — Catalogo e approvazioni in ordine

Galleria esistente con27casi descritti/3presetOFF; schema e interfaccia per2–3approvatori distinti, ricevute/audit native, verifica di tutte le sessioni/ACL e riscontri server di compatibilità. Fonte reale fasecompletata provata fino alla proposta (OFFsenzaeffetti, seconda fase inapprovazione); concorrenzaRESTverificata con1voto/0task. 2106test/96file e reviewindipendente verdi. Esiti build/browser in INCREMENTO_19.md e increment19-validation.json. B08/B26 avanzano; notifiche agli approvatori/quorum/soglie/catalogolifecycle completo rimangono aperti, OS360 complessivo parziale. Nessun push/deploy o invio.
