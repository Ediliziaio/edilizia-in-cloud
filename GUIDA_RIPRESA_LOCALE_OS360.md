# GUIDA PER RIPRENDERE — Edilizia in Cloud / Operations OS360

Aggiornata il 7 dicembre 2026. Questa è la guida di passaggio per un'altra chat o un altro sviluppatore. Non è necessario ricostruire il lavoro leggendo tutta la conversazione.

## 1. Dove si trova tutto

**Apri come progetto questa cartella, non una nuova copia da GitHub:**

`/Users/agenteai/Documents/Codex/2026-12-01/rip/work/edilizia-in-cloud`

Branch rilevato: `codex/operations-os360-audit-20261203`.
Commit base rilevato: `141274c3ab6e553865f5a8ae851c67faa25d4aa1`.
Questo è il main incorporato nell'ultimo lavoro, NON una verifica dell'ultimo main remoto di oggi.

Al controllo del 7 dicembre ci sono 55 file tracciati modificati e migliaia di file non tracciati, inclusi documentazione, test, strumenti e artefatti. **Il lavoro non è tutto in un commit. Una clonazione del repository remoto NON basta a recuperarlo.** Non fare reset, clean, checkout forzati o aggiornamenti main prima di preservarlo e confrontare le modifiche di altri terminali.

Inventario del passaggio, senza credenziali:

- `work/operations-os360/passaggio-2026-12-07/stato.json`
- `work/operations-os360/passaggio-2026-12-07/git-status.txt`
- `work/operations-os360/passaggio-2026-12-07/file-tracciati-modificati.txt`
- `work/operations-os360/passaggio-2026-12-07/file-non-tracciati.txt`

L'inventario non è un backup e non contiene il contenuto dei file.

## 2. Come vedere subito il risultato

Sul medesimo Mac, dal Terminale:

```sh
cd /Users/agenteai/Documents/Codex/2026-12-01/rip/work/edilizia-in-cloud
node dev/operations-os360-local/start.mjs
```

Poi apri **http://127.0.0.1:8086/azienda**.

Al controllo del 7 dicembre il servizio risponde: backend nativo attivo, pronto, chiamate esterne disabilitate. Non è stato necessario riavviarlo per preparare questa guida. Il launcher può riavviare il laboratorio già predisposto; non è un installer universale per una macchina vuota.

**La pagina https://app.ediliziaincloud.com/login è online: non è questa demo locale.** Per le modifiche di questo piano usa l'indirizzo 127.0.0.1:8086. La demo rappresenta Demo Azienda 2 con dati sintetici, separati dai dati reali dell'azienda.

Nella barra blu in basso scegli il profilo e le sezioni. Parti da **Amministratore**. Per Campo usa **Capocantiere** o **Operaio**. I profili sono utenti di collaudo con vere sessioni locali; non credenziali di clienti.

| Cosa vuoi vedere | Dove andare |
| --- | --- |
| Regia, agenda e priorità | Barra blu → Regia; `/azienda` |
| Attività e ricerca/paginazione server | Barra blu → Attività; `/azienda/attivita?tab=regia` |
| Giornata / Settimana / cantieri / risorse | Barra blu → Programmazione; `/azienda/ordini?tab=programmazione&giorno=2026-12-04&vista_programmazione=cantieri` |
| Mappa e prontezza | Barra blu → Mappa; stessa Programmazione con `vista_programmazione=mappa` |
| Catalogo operativo | `/azienda/automazioni` → pulsante **Template** → Automazioni per il lavoro quotidiano |
| Esempio due approvazioni | Barra blu → Approvazioni → **Impostazioni** |
| App Campo / fine giornata / invii e bozze | Barra blu → App Campo; `/campo`, scegli profilo adeguato |
| Materiali e prontezza della commessa | Apri una commessa dimostrativa dalla Programmazione |

I dati di Programmazione sono stati preparati su date fisse, soprattutto **4 dicembre 2026** (anche 2 e 10 dicembre). Se apri Oggi e vedi poco, seleziona il 4 dicembre: non è una dimostrazione di assenza delle modifiche.

Esempio multilivello verificato:
`http://127.0.0.1:8086/azienda/marketing/automazioni/d2000000-0000-4000-b000-000000021001`

In Impostazioni mostra **2/2 conferme ricevute → Attività creata**. Le conferme sono già state effettuate con due utenti distinti: non aspettarti una proposta ancora da approvare.

Bozza creata e lasciata spenta dal catalogo:
`http://127.0.0.1:8086/azienda/marketing/automazioni/c2a06358-8095-4040-8a13-a3f9309ce94a`

## 3. Che cosa è stato fatto

La fonte precisa per ogni consegna è `docs/operations-os360/2026-12-03/INCREMENTO_01.md` fino a `INCREMENTO_19.md`. Ogni documento distingue implementazione, test e limiti. Questa tabella serve per orientarsi, non dichiara completato tutto OS360.

| Incrementi | Lavoro e punti principali nel codice |
| --- | --- |
| 01–04 | Fondamenta OS360, Meta e conferme multiple, backend nativo, permessi, sync/fine giornata Campo. `src/lib/campo/`, `src/components/campo/`, `shared/campo/`, `supabase/functions/_shared/`, `dev/operations-os360-local/` |
| 05–07 | Regia, copertura materiali, risorse/prontezza condivisa, Commessa e Mappa. `src/hooks/useRegiaOperativa.ts`, `src/lib/regia/`, `src/lib/operations/`, `src/components/operations/`, `src/components/orders/ProntezzaCommessa.tsx`, `src/hooks/useProntezzaOperativa.ts` |
| 08–13 | Programmazione Giornata e Settimana più compatte, persone/mezzi/cantieri, note, lavorazioni e riepilogo giornata copiabile/scaricabile. `src/components/programmazione/`, `src/lib/programmazione/riepilogoGiornata.ts` |
| 14 | Dettaglio rapido laterale Settimana con risorse/note/lavorazioni. `DettaglioInterventoSettimana.tsx` |
| 15–17 | Aggiungi alla giornata più chiaro, preparazione orari/persone/mezzi prima dell'inserimento, filtri aperti/recenti e ricerca paginata. `PreparaIntervento.tsx`, `DialoghiProgrammazione.tsx`, `NuovaCommessaVeloce.tsx`, `NuovoInterventoLibero.tsx` |
| 18 | Impostazioni automazioni comprensibili, approvazioni selettive nominative, autorità e fonte RLS ricontrollate. `WorkflowImpostazioni.tsx`, `OperationsPolicyEditor.tsx`, `OperationsApprovalsPanel.tsx`, `src/hooks/useOperationsApprovers.ts` |
| 19 | Catalogo operativo e approvazioni sequenziali 2–3 persone. `src/lib/automations/operationsCatalog.ts`, `src/components/automazioni/OperationsCatalogSection.tsx`, `src/components/flow-builder/tabs/OperationsApprovalLevels.tsx` |

Cartelle condivise da controllare per capire il percorso completo delle automazioni:

- UI: `src/components/flow-builder/tabs/` e `src/components/automazioni/`.
- Contratto/policy: `supabase/functions/_shared/operationsAutomationPolicy.ts`.
- Adapter approvazioni: `supabase/functions/_shared/operationsApprovals.ts`.
- Esecuzione reale: `supabase/functions/process-automation/index.ts`.
- Canale Meta: `supabase/functions/whatsapp-send/index.ts` e `whatsapp-ai-processor/`.
- Test: `src/test/logic/`, `src/test/ui/`, `scripts/operations-os360/`.

Ci sono anche lavori precedenti su WhatsApp Locale, doppio canale e BeMade nella stessa checkout (es. `work/commercial-access/`, `work/company-openwa-*`, `work/completion-*`). Non confonderne gli esiti storici con il nuovo collaudo OS360: questa guida non ne ricertifica oggi lo stato online. La demo OS360 isolata è Demo Azienda 2, non la prova online di Solaria o BeMade.

## 4. Automazioni spiegate in modo semplice

**Evento → condizioni → azione → eventuali conferme → risultato.**

Esempio provato: completi una fase → viene proposta un'attività interna → conferma l'ufficio → conferma il secondo amministratore → viene creata una sola attività.

- Catalogo = modelli da cui partire; non sono automazioni già attive.
- Nuovi modelli = bozze disattivate. Configurare persone, azioni, condizioni e modalità prima dell'eventuale attivazione autorizzata.
- Disegno/Builder = contiene le azioni effettive del flusso.
- Azioni consentite = autorizza un tipo di azione; spuntarlo non aggiunge un passaggio al disegno.
- Automatico = esegue le azioni ammesse senza il percorso di approvazione umana.
- Approvazione = aspetta le conferme previste. Con 2–3 passaggi nominativi, in ordine, l'effetto parte solo dopo l'ultimo sì. Un no blocca.
- Creare un'attività interna non invia un messaggio WhatsApp.
- Per le nuove automazioni OS360 WhatsApp è **Meta / Business API**, escluso WhatsApp Locale.

Catalogo attuale: 27 casi descritti, **3 preset configurabili** (fase completata, cantiere oltre fine prevista, attività scaduta). Gli altri 24 sono segnalati come non disponibili. La prova completa evento→due conferme→effetto riguarda la fase completata; non estendere questa certificazione a tutti i casi periodici o ai provider esterni.

## 5. Documenti da leggere per continuare

Ordine consigliato:

1. Questa guida.
2. `docs/operations-os360/2026-12-03/PIANO_ESECUTIVO.md` — piano integrato e dipendenze.
3. `docs/operations-os360/2026-12-03/backlog.csv` — stato delle attività; molte restano PARZIALI.
4. `docs/operations-os360/2026-12-03/VERIFICA_COPERTURA_2026-12-04.md` — fotografia storica della copertura, da integrare con gli incrementi successivi.
5. `INCREMENTO_18.md` e `INCREMENTO_19.md` — ultime modifiche; poi gli altri incrementi per il modulo interessato.
6. `dev/operations-os360-local/README.md` — laboratorio attuale. `scripts/operations-os360/README.md` descrive anche fixture storiche, non sostituisce il launcher attuale.
7. `work/operations-os360/increment19-validation.json` — rapporto finale aggregato.

Master prompt originali: `/Users/agenteai/Downloads/Edilizia_in_Cloud_Operations_OS_360 (1)/`. Partire dal README e dal Master 00 e leggere integralmente gli allegati prima di nuove fasi che li riguardano. Sono stati analizzati come un unico progetto; riusare i moduli esistenti, evitando sistemi duplicati.

## 6. Database e cosa conservare

La demo usa frontend ufficiale + PostgreSQL 17 / GoTrue / PostgREST / Storage locali, con rete Docker isolata, dati sintetici e chiamate esterne bloccate. Non è collegata al DB clienti. Il database storico è stato costruito dalle 6.726 migrazioni della baseline e poi esteso con candidati OS locali.

- Context Docker: **colima**.
- Container DB del laboratorio: **eic-history-942f9055b9**.
- Altri servizi nativi: `eic-os360-native-auth`, `eic-os360-native-rest`, `eic-os360-native-storage`.
- Non eliminare container/volumi Colima e non usare prune/reset per liberare spazio.
- Non riattivare vecchi stack `supabase_*` per questa demo.
- `work/operations-os360/native/` conserva stato runtime, log e riferimenti del laboratorio.
- `work/operations-os360/native/runtime-private.json` contiene segreti locali: conservarlo privatamente, non incollarlo in chat e non pubblicarlo.
- SQL candidati: `docs/operations-os360/2026-12-03/sql-candidates/`. Sono fuori dalle migrazioni canoniche e non pronti implicitamente al rilascio. Ordine e dipendenze nei documenti degli incrementi; non applicarli alla cieca o sul cloud.

**Se continui da un'altra chat sullo stesso Mac:** apri la stessa cartella; codice e database restano qui.

**Se passi a un altro computer:** serve salvare il contenuto effettivo della checkout, inclusi file non tracciati, e fare un backup coerente di DB/Storage/configurazioni del laboratorio oppure ricostruirlo con una procedura verificata. La sola cartella Git non trasporta il database Docker. Questa consegna NON ha creato un dump DB o un archivio completo e NON garantisce avvio con una semplice copia.

`node_modules` è un link a `work/completion-build/frozen-deps/node_modules` nella checkout: i link assoluti andranno controllati su un altro computer. Non eseguire npm ci alla cieca prima di capire le dipendenze congelate e i limiti di spazio.

## 7. Test e build: cosa è davvero verificato

Ultimo collaudo applicativo del 5 dicembre, non rieseguito per creare questa guida:

- 2.106 test / 96 file superati.
- Revisione indipendente, prove native su permessi/RLS, ordine, revoche e concorrenza.
- Prova browser con due identità distinte: 1/2 senza effetto, poi 2/2 e una sola attività.
- Bozza catalogo OFF e verifica builder: zero errori.
- Build completa riuscita: 248/248 rotte prerenderizzate, verifica 249 HTML.
- Controlli TypeScript mirati e worker Deno superati; NON dichiarato typecheck globale del repository senza errori.
- Lint componenti: zero errori, 8 warning preesistenti. Due avvisi SEO preesistenti nella build.

Evidenze: `work/operations-os360/increment19-final-application-tests.log`, `increment19-final-build.log`, `increment19-final-build-metrics.json`, `increment19-validation.json`, `increment19-independent-review.md`. Gli esiti attestano il codice verificato allora; dopo nuove modifiche vanno rifatti i controlli pertinenti.

Per riusare ESATTAMENTE l'elenco della suite finale (dalla radice):

```sh
node --input-type=module -e 'import {readFileSync} from "node:fs"; import {spawnSync} from "node:child_process"; const files=JSON.parse(readFileSync("work/operations-os360/increment19-test-files.json","utf8")); if(!Array.isArray(files)||!files.every(x=>typeof x==="string")) throw new Error("Controllare il formato elenco test"); const p=spawnSync("./node_modules/.bin/vitest",["run","--maxWorkers=1",...files],{stdio:"inherit"}); process.exit(p.status??1);'
```

Altri controlli documentati:

```sh
node scripts/operations-os360/verify-application.mjs
node --test dev/operations-os360-local/launcher.test.mjs dev/operations-os360-local/native-readiness.test.mjs
npm run build
```

Il runner verify-application usa il proprio elenco storico: non sostituisce automaticamente la lista finale Incremento19. Per test nativi leggere prima il relativo script: alcuni creano fixture o assumono ricevute ancora pending. Non rilanciare seed/verifiche pending sull'esempio già approvato aspettandosi lo stato iniziale. La build completa richiede spazio/RAM; conservare i guard originali e non fermare servizi di altri lavori senza coordinarsi.

## 8. Cosa manca e come proseguire

OS360 non è completo. Riprendere dal backlog, ricontrollando cosa hanno modificato altri terminali nel frattempo.

Priorità prossime sul modulo automazioni:

1. Notifiche interne al successivo approvatore, configurabili e senza duplicazioni; al momento si consulta il pannello aggiornato.
2. Gestione delle attese/escalation e SLA, con permessi e audit.
3. Completare gli altri casi del catalogo solo dopo verifica degli eventi sorgente reali e dei rischi di cicli.
4. Estendere le prove end-to-end ai controlli periodici; eventuali invii Meta reali richiedono autorizzazione esplicita e destinatario di test.
5. Quorum/gruppi/deleghe/soglie economiche sono funzionalità ulteriori, non presenti nel multilivello nominativo 2–3.
6. Preparazione rilascio separata: migrazioni canoniche ordinate, compatibilità, rollback, controllo main aggiornato e autorizzazione. Niente pubblicazione implicita.

Trasversali: sicurezza reale, isolamento tenant, integrità, performance e continuità fra Campo, Attività, Programmazione, Mappa, Commesse, Materiali e Automazioni. Non dedurre dalla demo che provider AI/Meta, mappe esterne o Realtime siano tutti certificati: i limiti sono dichiarati nei documenti.

## 9. Testo da incollare nella nuova chat

> Riprendi Edilizia in Cloud nella checkout locale `/Users/agenteai/Documents/Codex/2026-12-01/rip/work/edilizia-in-cloud`. Prima leggi `GUIDA_RIPRESA_LOCALE_OS360.md`, poi piano, backlog e INCREMENTO_18/19 in `docs/operations-os360/2026-12-03/`. Il lavoro locale è dirty e comprende molti file non tracciati: preserva tutto, confronta eventuali cambiamenti di altri terminali, non fare reset/clean o riallineamenti distruttivi. Baseline rilevata 141274c3ab6e553865f5a8ae851c67faa25d4aa1, branch codex/operations-os360-audit-20261203; non assumere sia il main remoto attuale. Demo ufficiale frontend su 127.0.0.1:8086 con backend nativo sintetico isolato; avvio `node dev/operations-os360-local/start.mjs`. Per vedere Programmazione seleziona 4 dicembre 2026 e Demo Azienda 2. Ultima consegna: catalogo27/3presetOFF e approvazioni sequenziali2–3, prova reale due approvatori→un'attività; test2106/96 e build248prerender/249HTML passati il5dicembre. Non considerare OS360 completo. Nuove automazioni solo Meta/Business API, NON WhatsApp Locale. Lavora soltanto in locale: nessun push, deploy, dato cliente di prova o attivazione online. Usa sotto-agenti per implementazioni e revisione indipendente. Prima proponi la prossima fase concreta dal backlog e poi procedi con test progressivi, preservando il laboratorio e senza reinizializzare le prove già approvate.
