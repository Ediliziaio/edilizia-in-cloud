# Revisione indipendente incremento B14 — 3 dicembre 2026

Revisore distinto dagli autori. Il rapporto dell’incremento 01 resta immutato. Perimetro di questo documento: fine giornata locale e piccolo aggiornamento successivo del menu CSV delle Attività. Nessun accesso cloud, dato cliente, invio, provider a pagamento, push/deploy o DDL/DML remoto da questo revisore; nessun nuovo test PostgreSQL eseguito in questo incremento.

## Verdetto sull’incremento locale

**Correzione locale B14 e successivo piccolo aggiornamento CSV accettabili dopo le correzioni riesaminate. Nessun P0/P1 aperto rilevato nel perimetro dei file e dei casi verificati.** B14 resta parziale rispetto allo stato condiviso server richiesto dal piano; questo verdetto non certifica l’intero OS né la produzione.

## Perimetro

Letti baseline e diff di FineGiornataCaposquadra/fineGiornata e i relativi test, codice dei lettori di giornata/timbrature e riferimenti alle policy sulle commesse. La conferma dei materiali è ora distinta per azienda effettiva, persona responsabile, giorno e commessa; gli stati locali non vengono presentati come consegna, acquisto o chiusura amministrativa server. I link riusano rapportino, ticket materiale e timbratura nativi. Nessuna nuova automazione o SQL.

Il controllo aggiuntivo orders/id limita le righe della RPC prive di company_id ai cantieri verificabili nel tenant corrente. Un diniego o fonte incompleta non deve diventare completamento. Questo preflight non è prova di tutti i permessi reali dei ruoli Campo: il percorso positivo di operai con soli incarichi/RPC, senza visione amministrativa commesse, resta da verificare nativamente prima di considerare B14 completo.

## Riscontri della revisione

| ID | Gravità / origine | Riscontro | Stato |
|---|---|---|---|
| B14-R1 | P1, coordinatore e revisore | Una copertura parziale di ordini ammessi scartava il resto e poteva mostrare controlli completati. Il DTO non distingue record estranei al tenant da record della stessa azienda non autorizzati. | Corretto con coperturaCompleta, dicitura verifica parziale e motivazione generica; mostra soltanto righe ammesse, senza titoli o quantità delle fonti non disponibili. Riesaminato codice e caso di test. |
| B14-R2 | P1, revisore indipendente | Una verifica mai caricata offline ha fetchStatus=paused, data undefined e isLoading=false in TanStack Query. La prima versione la assumeva vuota e mostrava controlli completati. | Riprodotto indipendentemente con test rosso; corretto con guard sull’assenza di verifica.data e messaggio torna online. Caso canonico aggiunto. |
| B14-R3 | P1, revisore indipendente | La medesima assunzione restava sulle timbrature: con riepilogo rapportini in cache e dayTime.data undefined/paused, summary out è il default e non prova l’uscita. Con materiali dichiarati il riepilogo poteva ancora mostrare completamento. | Riprodotto indipendentemente: un test passato per R2 e uno fallito per R3 prima della patch. Corretto con timbratureIgnote e stato attesa connessione anche per la fonte timbrature; nessun uso del solo pronto. Riesaminato codice e caso canonico con rapportini/materiali già verificati e timbrature ignote; Apri timbratura resta accessibile. |

Il test temporaneo indipendente src/test/ui/os360IndependentFineGiornata.test.tsx è stato eseguito rosso prima e verde dopo le correzioni, quindi rimosso dopo conservazione dei casi canonici degli autori. Il revisore non modifica il prodotto.

## CSV e prestazioni della lista

Il coordinatore ha disabilitato il comando CSV nella giornata personale e durante loading/error: il dataset team non è letto in quella vista e quindi non si propone un’esportazione falsamente vuota. Riesaminato l’attributo disabled e il successivo uso di isPending (alias UI isLoading), necessario perché una query sospesa offline non ha isLoading=true. Il caso canonico della prima lettura offline ora impedisce il falso vuoto e il CSV. `unifiedTasksLocal.test.tsx`: **7 test PASS** nel giro indipendente finale, comprendenti menu CSV, primo caricamento offline e dataset sintetico di 50.000 righe.

Il caso 50k prova 50 righe DOM e 201 chiamate al caricatore simulato: conferma anche che il full scan di trasporto è ancora presente. Non è benchmark nativo né paginazione server completata, e non va presentato come p95 di produzione.

## Stato delle verifiche

Giro indipendente con i due casi temporanei: **5 file / 35 test PASS**, exit 0. Ultimo giro canonico dopo la loro rimozione:

```sh
npx vitest run src/test/ui/campoFineGiornata.test.tsx src/test/logic/campoFineGiornata.test.ts src/test/logic/campoSpeseSegnalazioni.test.ts src/test/ui/unifiedTasksLocal.test.tsx --maxWorkers=1
```

**4 file / 33 test PASS**, exit 0. Sono verifiche sintetiche/helper e UI jsdom con API/storage sostituiti, non collaudo browser→API→policy native. I due giri si sovrappongono e non vanno sommati ai totali del coordinatore. `git diff --check` passato al controllo del revisore.

Nessuna build completa o typecheck globale eseguiti da questo revisore: il coordinatore registra separatamente gli esiti sulla versione finale.

## Limiti mantenuti

La dichiarazione resta sul telefono e per contesto; non è lo stato durevole e condiviso fra dispositivi richiesto dal piano completo. Non sono implementati qui ricevuta server, presa in carico/consegna, quattro stati server, riconciliazione richieste materiali o deduplica fra canali. Il vecchio flag globale non viene attribuito automaticamente a un nuovo contesto. Rimangono verifiche native dei permessi positivi/negativi e offline su browser/telefono reale. Il verdetto riguarda questa correzione locale, non chiusura di tutto B14 o dell’intero OS.
