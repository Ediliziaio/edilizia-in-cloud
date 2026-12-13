> Aggiornamento incremento07, 5 dicembre: le valutazioni sottostanti descrivono
> l'audit iniziale. Regia, Programmazione, Mappa e ora la Panoramica Commessa
> riusano la prontezza comune. Programmazione distingue giornata e incarichi
> continuativi con navigazione stabile; corrette cache/autorità del relativo
> elenco. Sicurezza/prerequisiti e piano OS intero rimangono parziali.
> Stato corrente: [INCREMENTO_07.md](INCREMENTO_07.md) e [INCREMENTO_06.md](INCREMENTO_06.md).

# Verifica di copertura Operations OS 360° — 4 dicembre 2026

## Aggiornamento incremento05

La verifica precedente descriveva lo stato prima di questo incremento. Ora la
homepage `/azienda` ha un redesign reale con priorità, agenda a timeline e fonti
verificate; non è più soltanto la tab Regia di Attività. B18 ha un adapter nativo
read-only e il riepilogo MaterialiOperazione con prove20/12/8, contesa e replay.
Vedere `INCREMENTO_05.md` per codice, test e limiti. Prontezza condivisa, risorse,
logistica completa e integrazioni Mappa/Programmazione restano aperte: queste
modifiche non completano MP08/09 né l'intero OS360.

## Risultato della fotografia precedente

**Il piano integrale dei tredici master prompt non è completato.** Sono stati implementati incrementi reali soprattutto su permessi/backend locale, conferme Meta, voce e sincronizzazione Campo, paginazione Attività. Le integrazioni di dominio e il nuovo quadro operativo comune a Programmazione, Commessa, Regia e Mappa rimangono in larga parte da sviluppare. Una build verde e test positivi dei singoli incrementi non chiudono questi requisiti.

Questo spiega perché la Demo Azienda 2 può sembrare simile a prima: molte modifiche sono infrastrutturali o riguardano percorsi specifici; **non è stato realizzato un ridisegno complessivo delle pagine principali** né la prontezza condivisa prevista dai master06–11. La Demo locale è una nuova azienda sintetica, non una copia dei lavori/clienti dell'azienda online.

Questa verifica è documentale e di tracciabilità del codice, non una nuova campagna E2E. Baseline Git `141274c3a` più working tree locale conservato. Nessun push/deploy, invio, servizio a pagamento o modifica di dati clienti.

## Fonti e criterio

Riletti README e master00–12 del pacchetto allegato; confrontati piano, backlog, incrementi01–03, rapporti backend/approvazioni/Campo e revisione indipendente correnti. Verificati nuovamente tutti i17 SHA256 in `inventario.json`: invariati; il consolidato contiene integralmente tutti i13 prompt. Gli allegati sono requisiti; i rapporti sono evidenze con limiti, non autorizzazioni al rilascio.

Legenda delle colonne: **esistente** = fonte nativa presente, non riscritta; **nuovo verificato** = incremento con prova riportata e perimetro esplicito; **parziale/mancante** = requisito non chiuso da quelle prove. “Non verificato” non implica automaticamente “assente”. Non attribuiamo percentuali arbitrarie al progetto.

## Copertura per master

| Master e stato complessivo | Esistente da riusare | Nuovo verificato / evidenze | Parziale, mancante o non verificato | Dipendenze e rischi |
|---|---|---|---|---|
| **00 — Audit: sostanziale, aggiornamento continuo aperto** | `CLAUDE.md`, schema/types, CI/replay, documenti Programmazione; inventario e ricognizione autenticata dei moduli ufficiali. | `PIANO_ESECUTIVO.md`, ADR e grafo dipendenze; `inventario.json`; tre audit; questa riconciliazione. Riallineamento locale a main e replay integrale6726 migrazioni,74 foundation Storage,81 controlli endpoint cron, zero patch differite. | Inventario autorità non esaustivo di ogni endpoint/tabella; manca baseline prestazionale completa p50/p95 di tutte le viste. Stato online di OS360 non certificato, né richiesto da questa autorizzazione locale. | Non considerare i vecchi report fase00 una descrizione del runtime attuale. Le funzioni nuove devono restare collegate alle fonti native. |
| **01 — Permessi/governance: parziale** | `usePermissions`, `useUserPermissions`, `accessiEffettivi`, `modificaSegueVisibilita`, `OrderDataPermissions`, ACL commerciali/RLS e guard Campo. | Backend nativo Auth/PostgREST/Storage; `test-native-permissions.mjs`:80 controlli HTTP reali,9 identità, due tenant, ambiti team/personali, sola lettura/blocco, colonne economiche negate, metadata non autorevoli, membership/sessione revocata con JWT invariato. Candidato `os360-request-guard.sql` rifiuta header azienda non autorizzato anziché ricadere sull'azienda home. Readiness negativo2/2. | MP01 chiede anche spiegazione completa dei diritti effettivi, differenza prima/dopo/simulazione, template/custom role senza escalation e copertura di export/ricerca/notifiche/AI/cache/Realtime su tutte le risorse. Non risultano completati in questo incremento. Le80 prove non certificano tutto il prodotto. | B01/B03 ancora parziali. Realtime non avviato; dati sensibili GPS/HR/documenti richiedono matrice estesa. Hook è candidato locale, non una correzione già pubblicata. |
| **02 — Automazioni aziendali: parziale** | Builder, `automation_queue`, `automation_execution_log`, trigger, worker e primitive commerciali; non un nuovo motore. | `operationsAutomationPolicy.ts`, `operationsApprovals.ts`, editor/panel nel builder; sei modalità con gate/capability server. Ricevute private persistenti, snapshot/hash, CAS, sessione/ACL correnti. Test nativi e worker/UI documentati in `20261204-approvals-next.md`. Companion visibility/verification applicati atomici il04/12 con hash congelati dopo rilievi indipendenti. | Conferme iniziali limitate a task con assegnatario esplicito e testo Meta letterale al contatto sorgente. Variabili/template e altre azioni non hanno anteprima eseguibile certificata. Mancano catalogo completo eventi/lifecycle dei domini, gerarchia/eccezioni commessa/ufficio, efficacia/preset completi, osservabilità costi/esiti e prove fairness/fanout/riconciliazione universale. | B06/B07/B08/B26/B27. Revisione deve rieseguire verdi dei companion: applicazione SQL non è prova comportamentale. Nessuna nuova regola va attivata automaticamente. |
| **03 — WhatsApp operativo: parziale** | Processor/registry/tool, resolver cantieri, sessioni, conferme congelate, canali Meta e Locale distinti già presenti. | `confirmationBatch.ts`, `sessionState.ts`, action identity in `crea_attivita_ufficio.ts`: più proposte, selezione singola, CAS/revisione, retry per azione. Conferme worker Meta con mittente e testo congelati. Test dedicati citati in incremento03 e rapporti meta/governance. | Non certificato audio misto con tutte le8 operazioni nei domini, più pratiche/risorse ambigue e ripresa integrale dopo successi parziali. Mancano misure costo/latency/chiarimenti reali. Consegna Meta esterna e ricezione conversazionale reale non provate in questo laboratorio. | Vincolo utente prevalente: **nuovo bot/automazioni OS solo Meta/Business API; WhatsApp Locale escluso**. Le integrazioni Locale legacy non sono la prova di completamento OS. |
| **04 — Rapportini/App Campo: parziale avanzato** | CampoHome, rapportini/giornale/rendiconti, parser, queue IndexedDB, foto/materiali/spese/sicurezza e procedure native. | DTO voce conserva fatti validati e mostra evidenze; `campo-server-sync.sql`/`useFineGiornataServer` condividono risposta per tenant/giorno/commessa/squadra reale, conflitto/replay espliciti. `campo-voice-receipts.sql`, UUID+blob durevoli, claim/ricevuta singola bozza.17 prove SQL native,102 test mirati nel rapporto Campo; E2E con vera sessione/upload Storage/callback originale/ricevuta e replay della stessa bozza. Correzione durabilità IndexedDB verificata dai test mirati. | Il parser locale **non trascrive realmente**: provider/pagamento fissi dichiarati. Non certificati tutti i casi squadra8+6 su tre cantieri, riconciliazione HR, rettifica dopo approvazione/rendiconto firmato, convergenza WhatsApp/App, aggiornamento acquisti/consegne e tutti i quattro blocchi come azioni autonome complete. | B12–B15. Un esito parse salvato è bozza, non rapporto approvato/SAL/movimento materiale. Avvisi sicurezza nativi riusati; atomica revoca rispetto a ogni effetto successivo non dimostrata. |
| **05 — Activity OS: parziale** | `UnifiedTasks`, dettaglio, stati custom, uffici/checklist/dipendenze/viste, task personali/team e fonti originarie. | `serverPage.ts` e `attivita-elenco-pagina.sql`: elenco server massimo50 ID, conteggi autorizzati, nessun download integrale per la Regia Attività; UI paginazione e vista corrente esplicita. Picker dipendenze server, invalidazioni/fence errori; test sintetici50k e HTTP ACL sul replay completo. | Non completati routing per competenza/carico/sostituti/SLA, lifecycle richieste/attese/escalation e chiusura fonte, capacità in ore, catalogo semantico completo, assistente massivo con preflight. Calendario/statistiche/CSV qui possono riferirsi alla pagina corrente: non sono aggregati completi per periodo. | B16/B17 parzialmente chiusi dal replay, B18/B26 aperti. Ricerca e paginazione non equivalgono a workflow operativo completo; verificare cicli/concorrenza delle dipendenze e dataset grandi nativi. |
| **06 — Programmazione: esistente, integrazione OS mancante** | `src/components/programmazione`, `src/lib/programmazione`, `useCruscottoProgrammazione`, `useProgrammazioneGiornata`: incarichi, ruoli, ricorrenze, versioni, preflight, viste e notifiche già esistenti. | Il replay conferma applicabilità della storia; questo incremento non ha introdotto un nuovo planner e preserva quello nativo. | Nessuna evidenza che siano implementati tutti gli adapter richieste persone/mezzi/materiali/assenze/prerequisiti e la prontezza condivisa. Non completati scenario assenza dopo pubblicazione→sostituzione proposta→conferma→notifica, misure1000cantieri/6000incarichi e nuove prove concorrenti di integrazione. | B19/B21/B24. Distinguere incarico, programma, pubblicato, presenza, ore, costo. Non mostrare un programma modificato implicitamente per risolvere una richiesta. |
| **07 — Singola commessa: esistente, nuova panoramica OS mancante** | `OrderDetail.tsx`, `detailNavigation.ts`, cinque macroaree, attività/materiali/costi/rapportini/SAL/sicurezza, lazy loading già presenti. | Riutilizzo delle fonti preservato; non risultano patch di questo incremento a OrderDetail/detailNavigation che consegnino la nuova panoramica integrata. | Riepilogo compatto con prossima lavorazione/squadra/prontezza/blocchi/consegne attese e timeline coerente multi-modulo non consegnato. Compatibilità definitiva link legacy `section-attivita`, checklist chiusura e verifica varianti/extra non chiuse. | B20/B21/B23. Non ricavare indicatori da dati economici negati; fase/avanzamento/SAL/contratto restano distinti. |
| **08 — Acquisti/magazzino/logistica: esistente, integrazione OS mancante** | Migrazione `20290801083000_ciclo_materiali_integrato.sql`, movimenti/riserve/uscita v2, acquisti/ODA/DDT/ricezioni/residui nativi. | Nessun nuovo magazzino parallelo. Le dichiarazioni Fine giornata non producono falsi ordini o consumi. | Non chiuso B18: richiesta→fase/intervento→copertura, percorso20 richiesti/12 disponibili/8 acquisto, concorrenza sullo stock, split/unità/resi/ricezione parziale e loro automazioni/escalation. Nessun E2E completo documentato nella nuova fixture. | Precede prontezza/Regia/Mappa. Non equiparare dichiarato, ordinato, ricevuto, consegnato e consumato. |
| **09 — Regia operativa: esistente, nuova regia OS mancante** | `useRegiaOperativa.ts`, `useAzioniRegia.ts`, agenda14giorni, ticket/ODA/approvazioni/lavori già presenti. | Paginazione migliorata nella **Regia della pagina Attività**, non equivalente al rifacimento della homepage `/azienda`. | Nessun nuovo contratto/calcolo condiviso prontezza sei stati con copertura fonti, hard blocker, timestamp e motivo autorizzato. Widget configurabili completi, briefing deterministici per ruolo e stati errore/negato/ignoto distinti da zero restano da integrare e collaudare. | B21/B22. Non confondere tab Regia Attività con MP09. Senza B18/B19/B20 non costruire “tutto pronto” da fonti incomplete. |
| **10 — Mappa operativa360: esistente, nuovi layer OS mancanti** | `VistaMappa`, `MappaOperativa`, `CartografiaOperativa`, `PosizioneOperativa`, `useStradeGiri`, `shared/mappa-operativa/calcoli.ts`. | Nessuna nuova cartografia parallela o tracking personale introdotto. | Non consegnati tutti i nuovi layer condivisi cantieri/richieste/consegne/blocchi nelle cinque viste, pin-lista e task senza luogo integrati; mancano nuove prove1000pin, cache/revoca/GPS/privacy/provider e performance. | B21/B25. Timbratura GPS storica non equivale a posizione attuale. Provider/cartografia esterna non dimostrati dal runtime locale isolato. |
| **11 — HR/mezzi/sicurezza/varianti: esistente, integrazione OS parziale/mancante** | HR/assenze/ore, `usePianoMezziCantiere`, SicurezzaCommessa, manutenzioni e `ordini_variazione`; ramo legacy `varianti_cliente` da censire. | Campi informativi sicurezza/qualità conservati nel DTO voce, esito alert più esplicito, automazioni nuove non inventano consenso o costo. | Adapter comuni risorse→piano→prontezza, mezzo guasto su due cantieri, storno/rettifica ore senza duplicare costi, workflow extra completo e censimento legacy non chiusi. Non verificati end-to-end collaudi firmati/near miss e visibilità salute/HR su ogni ingresso. | B19/B20/B21. Richiesta persona non crea ore; testo cliente non è consenso contrattuale; alert AI non certifica conformità. |
| **12 — Collaudo/performance/rilascio: parziale** | Suite CI/applicative/native, replay migrazioni e build completa esistenti. | Build completa precedente incremento03 PASS177,76s e1415test documentati; nuova fase: replay6726,80HTTP,17Campo e prove approvazioni/callback native. Revisione indipendente ha riprodotto4difetti reali (preview fonte, alias anteprima, downgrade policy, durabilità audio), non una semplice lettura. | Tutti14scenari integrati S01–S14 e benchmark completi prima/dopo non chiusi. Build/test finali della patch corrente devono essere registrati dal coordinatore dopo freeze; un vecchio verde non vale per i companion appena applicati. Realtime e provider esterni non collaudati. | Gate B28/B29 aperto per **OS intero**, anche se incrementi mirati diventano verdi. Nessun rilascio autorizzato. Online non è verificato da questa analisi locale. |

## Cosa vedere davvero nella Demo locale

Usare il frontend ufficiale sul **127.0.0.1:8086** collegato al nuovo backend sintetico, non l'app online e non vecchi processi8080. Percorsi da distinguere:

1. `/azienda/attivita?tab=regia`: paginazione, ricerca e conteggi server, dettaglio e task sintetici.
2. `/azienda/marketing/automazioni/d2000000-0000-4000-b000-000000007001`: impostazioni policy OS nel builder. La demo iniziale è bozza e non prova l'esecuzione di tutti gli eventi di dominio.
3. Flusso sintetico `d2000000-0000-4000-b000-000000007101` “OS360 · Conferma attività”: panel conferme, stato e anteprima autorizzata; il coordinatore verifica l'ultima patch nel browser.
4. CampoHome come **capocantiere sintetico assegnato**: Fine giornata e risposte materiali condivise. Il ruolo admin non rappresenta automaticamente l'esperienza operaio/caposquadra.
5. Campo voce: salvataggio originale, recupero, stato ricevuta e bozza; **scenario fisso locale, audio non trascritto**. Non giudicare la qualità linguistica/AI da questa fixture.

Le homepage Regia, Mappa, Programmazione e singola Commessa conservano in gran parte l'aspetto e le funzioni preesistenti. Il redesign integrato richiesto è ancora lavoro futuro, non una funzione semplicemente nascosta nell'azienda.

## Limiti tecnici del laboratorio

- Auth, PostgreSQL, PostgREST e Storage sono ora reali; vecchi riferimenti ad “Auth fixture/noStorage” sono storici e superati per il nuovo runtime nativo.
- Provider voce e pagamento restano fissi e dichiarati; nessun costo AI né trascrizione reale.
- Meta non invia all'esterno nel collaudo; nessuna prova di consegna/reply reale può essere dedotta dalle ricevute locali.
- Realtime non avviato: aggiornamenti via reload/invalidation e sync non dimostrano sottoscrizioni/revoca canali.
- Il replay completo prova le migrazioni e i contratti eseguiti. Non rende automaticamente ogni modulo popolato/usabile nella fixture ridotta.
- Candidate SQL fuori da `supabase/migrations`: non risultano pubblicate. I due nuovi companion approvazioni sono stati applicati atomicamente alla sola fixture, SHA256 corrispondenti al freeze; test/revisione successivi vanno registrati separatamente.

## Documenti storici da riconciliare

`INCREMENTO_02.md`, `INCREMENTO_03.md`, `inventario.json` e `backlog.csv` conservano fotografie di fasi precedenti. In particolare B04/B13/B14 e le note su replay/Storage/Auth non descrivono più da sole il runtime nativo; `dev/operations-os360-local/README.md` contiene ancora comandi del vecchio laboratorio6547. Non usare queste vecchie frasi per ignorare i progressi nuovi, né trasformarle in una dichiarazione che tutto il piano sia finito. I rapporti `work/operations-os360/20261204-{backend-permissions-next,approvals-next,campo-sync-next,native-independent-review}.md` dettagliano i nuovi risultati e i limiti.

## Ordine residuo consigliato, senza duplicazioni

1. Chiudere revisione/test/build del candidato corrente e aggiornare istruzioni della Demo; mostrare separatamente i cinque percorsi realmente cambiati.
2. B06/B18/B19/B20: completare catalogo producer/lifecycle e adapter nativi materiali, persone/mezzi, sicurezza/extra. Prima percorso verticale sintetico20/12/8 e assenza/mezzo guasto; riutilizzare stock, ODA, HR e piano esistenti.
3. B21: un solo contratto prontezza autorizzato, deterministico, con fonti/errore/ignoto, senza inferenze da dati vietati.
4. B22–B25: integrare tale contratto nelle UI esistenti Regia, Commessa, Programmazione, Mappa; è qui che si produce il miglioramento visivo/operativo trasversale oggi mancante.
5. B26/B27: automazioni configurabili dei lifecycle reali, fairness/quiet hours/limiti/riconciliazione, nuove regole OFF o simulazione.
6. B28/B29:14scenari integrati, benchmark con profilo esplicito, browser/mobile/Realtime e build della versione finale. Provider reali e pubblicazione richiedono un'autorizzazione distinta.

Nessuna nuova implementazione è stata introdotta durante questa verifica documentale; unica DDL autorizzata separatamente: i due companion approvazioni congelati sul laboratorio isolato.


## Aggiornamento grafico del 5 dicembre — incremento 08

La Programmazione è ora organizzata con risorse a sinistra e interventi a
destra; controlli ridotti a una riga espandibile e Settimana con titoli leggibili.
Ricerca cantieri e reader Settimana hanno autorità esplicita e gestione di
revoche/errori. Prova reale aggiunta/assegnazione/salvataggio/ripristino effettuata
solo sul database sintetico Demo2. Dettagli e limiti in [INCREMENTO_08.md](INCREMENTO_08.md).
Questo aggiornamento supera le sole osservazioni grafiche sopra; i residui del
piano complessivo e le fonti operative ancora ignote rimangono aperti.
