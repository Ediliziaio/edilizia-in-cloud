# Programmazione operativa e incarichi continuativi — lavoro locale

## Ambito e stato

Richiesta del 2 dicembre 2026: sviluppare sul gestionale esistente, soltanto in locale. Nessun commit, push, deploy, anteprima Cloudflare, modifica al database delle aziende o invio reale tramite provider. Base `9fb8d3d79984661198b3c35aad35d44087f7eb13`, branch locale `codex/programmazione-multipla-locale-20261202` nel worktree `programmazione-multipla-20261202`.

I report finali del collaudo, i risultati automatici, le schermate e il manifesto delle modifiche sono in `/Users/andriciuc/outputs/programmazione-multipla-20261202`. Il controllo completo TypeScript e il bundle locale hanno il proprio esito nei log finali: non confondere i primi tentativi falliti con il risultato successivo. La distribuzione rimane esclusa anche se i controlli locali sono positivi.

## Audit e dipendenze

L'ingresso reale rimane `OrdersList` → scheda Programmazione → `ProgrammazioneGiornata`. Non viene creata una nuova applicazione di pianificazione. Le viste del giorno, persone, mappa e calendario esistevano; la programmazione era già salvata con `programmazione_salva` e resa visibile agli operatori tramite `programmazione_pubblica`.

Le relazioni preesistenti hanno scopi diversi:

| Fonte | Scopo preservato | Conseguenza |
|---|---|---|
| `order_campo_assignments` | Accesso di un account alla commessa, originato da fonti diverse | Non si sovrascrivono accessi manuali per registrare un nuovo incarico |
| `order_employees` | Assegnazioni di lavorazione con ore e costi | Non si usa per generare una responsabilità organizzativa senza lavoro fisico |
| `squadre_commesse` e `squadre_componenti` | Squadre e composizione già operative | Restano fonti native; nessuna duplicazione dei rapportini storici |
| `programmazione_giornate` e relativi interventi/persone/mezzi | Presenza operativa giornaliera | Una persona può lavorare su più interventi con orari distinti |
| `hr_profili` / `employees` / account | Identità organizzativa, economica e accesso | Una persona senza account può ricevere un incarico senza credenziali fittizie |

Il nuovo registro `programmazione_incarichi_cantiere` rappresenta ciò che queste relazioni non esprimono senza effetti collaterali: persona HR anche senza account, oppure squadra, con ruolo, periodo, fine a conclusione, versione e storico. Non contiene ore, tariffe o costi. Il read model unifica anche le fonti precedenti con origine distinta.

Percorso del dato: selezione nella pagina → anteprima della RPC → conferma della versione verificata → transazione con audit → query e cache aggiornate → lettura operativa degli incarichi validi nell'app Campo. Separatamente, la preparazione giornaliera crea una bozza nel flusso esistente; soltanto la pubblicazione prevista dal gestionale avvisa gli operatori della giornata.

## Funzionalità implementate

- Vista “Tutti i cantieri”: ricerca, stato, persona, criticità, indicatori cliccabili, paginazione e selezione di tutti i risultati filtrati fino a 200 cantieri per operazione. I filtri e la vista sono conservati nell'URL.
- Pannello unico “Assegna personale”: persone e squadre, ruoli operativi, date rapide, assegnazione fino a chiusura o senza scadenza, riepilogo prima di confermare. Selezione multi-pagina effettiva, non limitata ai primi 50 record.
- Assegnazione, revoca selettiva, cambio ruolo e sostituzione. Anteprima legata ai dati e alla composizione reale delle squadre; conflitto `PT409` se i dati sono cambiati. Una revoca di questo registro non elimina accessi provenienti da lavorazioni o squadre preesistenti.
- Preparazione di più cantieri nella giornata corrente, senza inventare fasce orarie o creare ore effettive. Le assenze note bloccano la preparazione; gli orari si completano nel calendario esistente.
- Notifica interna facoltativa, disattivata inizialmente: un riepilogo per account nell'intero lotto, senza duplicazioni al retry. Nessun invio WhatsApp o email in questa operazione.
- Comandi rapidi deterministici: “Assegna Nome Cognome ai cantieri selezionati/a tutti i cantieri aperti come Ruolo”. Nomi omonimi o parziali e ruoli non riconosciuti non producono azioni. Il comando apre il pannello, non salva.
- Nuova fonte nel modello di lettura Campo. Accesso operativo controllato dal server sulle date, sulla revoca e sulla composizione corrente della squadra, senza assegnare ruoli aziendali o permessi economici.
- Ruolo effettivo e operazioni reali di coordinamento: il responsabile può leggere il personale e preparare il rapportino nel perimetro consentito; il caposquadra rimane limitato alla propria squadra reale. I componenti non diventano tutti responsabili.
- Settimana con spostamento della singola persona, anteprima, controlli delle giornate di destinazione, annullamento versionato e visualizzazione esplicita di cinque o sette giorni. Nessuna programmazione automatica dei giorni vuoti.
- Salvataggio multiplo in una sola transazione, versioni attese e identificativo della richiesta per i retry. Se una giornata fallisce, il lotto non viene applicato parzialmente.
- Recupero delle bozze non sincronizzate dopo cambio giorno o ricaricamento. Un salvataggio fallito impedisce di pubblicare una versione precedente fingendo che sia quella appena preparata.
- Resolver dei cantieri WhatsApp collegato alla stessa fonte tramite lettura riservata al servizio, usando l'identità già verificata. Più cantieri compatibili rimangono una scelta esplicita, anche per i DDT. Un guasto interno non viene interpretato come elenco vuoto.

## Database e sicurezza

Due migrazioni preparate e testate esclusivamente nel database isolato:

1. `20290803100000_programmazione_incarichi_continuativi.sql`: registro operativo, indici, vincoli e RLS; lettura paginata, operazioni atomiche, origine degli incarichi, ruoli Campo e notifica interna opzionale.
2. `20290804110000_programmazione_giorni_atomici.sql`: verifica delle giornate e salvataggio batch idempotente/versionato, riutilizzando il salvataggio giornaliero nativo.

Le operazioni controllano azienda effettiva, utente interno/non bloccato, permesso di modifica, vincolo di sola lettura e visibilità dei cantieri. I soggetti di un lotto devono appartenere alla stessa azienda. Le selezioni miste falliscono senza scritture parziali; le righe economiche non vengono modificate. Le assegnazioni dirette da client non sono aperte con privilegi generici sulle tabelle. Gli endpoint del worker non sono eseguibili da `anon` o utenti ordinari.

I nuovi ruoli sono operativi: non concedono automaticamente accesso a fatturato, margini, anagrafiche riservate o contabilità. I DTO operativi dei nuovi endpoint non contengono tali importi. Lo storico e i dati originari di rapportini e ore restano separati dalle nuove assegnazioni.

## Verifiche e limiti

Le suite esercitano SQL applicativo reale in PGlite isolato con dati sintetici e helper autorizzativi configurabili, componenti React reali in jsdom, logica di recupero e resolver del worker. La prova browser usa il componente effettivo e le stesse RPC SQL del nuovo registro attraverso un adattatore locale; identità, azienda e dati sono di test. Non è un accesso alla completa app autenticata di Demo Azienda 2 né una prova in produzione.

Il browser ha verificato selezione di 52 cantieri su due pagine, anteprima senza scritture, 52 incarichi a un responsabile con una notifica, persistenza dopo reload, assegnazione di una persona senza account, filtro per persona e revoca selettiva di 52 incarichi lasciando gli altri intatti. Righe economiche e interventi giornalieri generati: zero. Il test esegue scritture soltanto nella memoria del database isolato.

Il report del coordinatore contiene tre tabelle finali: copertura dei flussi, problemi/correzioni e performance. I diversi retest si sovrappongono: non sommare i conteggi come test distinti. I tempi del browser locale e del database isolato non sono latenze di produzione.

Questa sezione descriveva la consegna della prima fase. Le estensioni allora rimaste — ruoli personalizzati, comandi ampliati, promemoria e preferenze, riepiloghi di utilizzo/capacità, settimana per cantiere, intervalli personalizzati e anomalie documentate — sono state implementate nella fase successiva del2 dicembre2026. Per lo stato finale, i limiti e i test aggiornati vedere [Completamento del master](programmazione-completamento-master-20261202.md). Le evidenze definitive sono in `/Users/andriciuc/outputs/programmazione-completamento-20261202/`. Non equivale a una certificazione di produzione o al completamento indistinto di ogni possibile regola multicanale; gli strumenti nativi già presenti restano distinti dalle nuove implementazioni.

Prima di un eventuale rilascio futuro: ricostruire l'intero schema in PostgreSQL isolato, verificare le policy preesistenti con le nuove funzioni, collaudare il percorso completo nell'app autenticata e le integrazioni esterne in un ambiente autorizzato. Non eseguire le fixture in un database aziendale. Non pubblicare automaticamente questi file.

## Coordinamento e ripristino

Ownership separata: coordinatore per vista centrale/hook/integrazione e UI; agente dati per SQL incarichi/Campo; agente flussi per settimana/salvataggi/WhatsApp; nuovo revisore indipendente per risultato integrato. Sono stati usati sotto-agenti Codex effettivi; i nomi Haiku/Sonnet/Opus suggeriti dal documento non erano modelli disponibili nel meccanismo di delega adottato. Costi e token per agente non sono esposti, quindi non vengono stimati come consumi misurati.

Non serve un rollback di produzione: non è stata modificata. Il lavoro rimane in un worktree isolato; le altre sessioni e i dati aziendali restano intatti. In un futuro rilascio mantenere storico e incarichi; non ripristinare alla cieca funzioni autorizzative legacy né eliminare il registro con operazioni distruttive. Un eventuale ripristino dovrà preservare gli altri accessi e impedire che il client mostri conferme senza il servizio compatibile.
