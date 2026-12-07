# Di chi è il codice generato con gli strumenti AI

Allegato al punto 1 della lista del commercialista («titolarità e diritti»).
Serve a rispondere, con una fonte e non con un'opinione, alla domanda che il
perito farà appena vede la cronologia Git: *se il codice l'ha scritto un
assistente, di chi è?*

Verificato il 07/12/2026 leggendo le condizioni d'uso in vigore. Le pagine
cambiano: **ogni clausola qui sotto va archiviata in PDF** nella versione in
vigore alla data in cui lo strumento è stato usato (ogni fornitore pubblica lo
storico delle versioni), e il PDF va allegato alla perizia. Un link non è un
allegato.

## La risposta breve

**Tutti e tre i fornitori assegnano espressamente all'utente la titolarità
dell'output**, e nessuno rivendica diritti sul risultato. Non è un'inferenza:
è scritto nei contratti, in clausole che si chiamano «assignment».

| Strumento | Dove sta la clausola | Che cosa dice | Data della versione letta |
|---|---|---|---|
| **Lovable** (gpt-engineer-app) | *Ownership → Your Rights*, e definizione di *Customer Data* | l'utente è proprietario dei propri «Customer Data» — definiti come comprensivi delle applicazioni create con la piattaforma — e dell'output AI generato per lui | «Last Updated: August 28, 2026» |
| **OpenAI Codex** | *OpenAI Services Agreement*, § 4.1 *Customer Content* | il cliente conserva i diritti sull'input e **possiede tutto l'output**; OpenAI gli cede i propri eventuali diritti | «Updated: December 1, 2025», in vigore dal 01/01/2026 |
| **Anthropic Claude** | *Commercial Terms of Service*, § B *Customer Content* | il cliente conserva i diritti sull'input e possiede l'output; Anthropic gli cede i propri eventuali diritti e **non addestra i modelli sui contenuti del cliente** | «Effective Jun 17, 2025» |

Le clausole di cessione valgono «nella misura consentita dalla legge
applicabile» e, nei contratti Anthropic, subordinatamente al rispetto delle
condizioni. Le eccezioni comuni a tutti e tre sono le stesse e non ci
riguardano: non si acquisiscono diritti sul modello o sulla piattaforma, né su
output identici generati per altri utenti.

Fonti esatte:

- `https://lovable.dev/terms`
- `https://openai.com/policies/business-terms`
- `https://www.anthropic.com/legal/commercial-terms`

## Le due cose che il perito deve sapere, e che non sono un problema

### 1. Lovable ha una licenza non esclusiva, e sopravvive alla chiusura

Nella sezione *Your Content and Data → Rights in Customer Data*, Lovable si
riserva sui «Customer Data» una licenza mondiale, **perpetua** e gratuita di
usare, copiare, modificare e trattare, **compreso lo sviluppo e
l'addestramento di modelli**; la sezione *Survival* dichiara che le clausole su
proprietà intellettuale e diritti sui dati restano in vigore dopo la chiusura
dell'account. L'opt-out dall'addestramento si può chiedere, ma vale solo per il
futuro.

**Perché non intacca il conferimento.** Quella licenza è *non esclusiva* e
riguarda i dati trasmessi alla piattaforma fino al **15 marzo 2026**, data
dell'ultimo commit del bot. Non è un pegno, non è una licenza esclusiva, non
limita in alcun modo la facoltà dell'autore di cedere il software alla società:
la cedibilità sarebbe compromessa da una licenza *esclusiva* o da un vincolo
reale, che qui non ci sono. Va però **nominata** nella dichiarazione di assenza
di vincoli, non taciuta: una dichiarazione che dice «nessuna licenza a terzi» e
poi si scopre una licenza perpetua è un problema; una che dice «una licenza non
esclusiva a Lovable sui dati trasmessi fino al 15/03/2026, che non limita la
cedibilità» è una posizione solida.

### 2. Claude: conta con quale piano è stato usato

Le **Consumer Terms** di Anthropic (il piano personale di claude.ai) contengono
una clausola di **uso non commerciale** (§ 11) e subordinano la cessione
dell'output al rispetto delle condizioni. Le **Commercial Terms** — quelle dei
piani per imprese e dell'API, sotto cui ricade l'uso professionale — non hanno
quel limite, assegnano l'output al cliente e aggiungono che Anthropic non
addestra i modelli sui contenuti del cliente.

**Da verificare, ed è una delle poche cose che solo tu sai:** i 252 commit
dello strumento Claude e le sessioni di lavoro sono stati fatti con un piano
commerciale o con un account personale? Se il piano è commerciale, la posizione
è piena e si cita § B delle Commercial Terms. Se fosse un account personale,
la titolarità dell'output non cade — ma la clausola d'uso non sarebbe stata
rispettata, e in perizia è meglio sistemarlo prima (passando a un piano
commerciale e dichiarando da quando) che spiegarlo dopo.

Lo stesso discorso vale per OpenAI Codex: il contratto che assegna l'output è
quello business/API, non i termini per i consumatori.

## Che cosa va in perizia

1. Questo allegato, con i tre PDF delle condizioni archiviati.
2. La bozza B di [`dichiarazione-titolarita.md`](dichiarazione-titolarita.md),
   che dichiara gli strumenti con periodi e numeri.
3. Nella bozza C, la licenza non esclusiva di Lovable nominata per quello che è.
4. La risposta sulla domanda del piano Claude e del piano OpenAI.

Il punto di fondo, che conviene scrivere in perizia a lettere chiare: **in
Italia l'opera è dell'autore che l'ha concepita, diretta e verificata.** Gli
strumenti non sono coautori e non hanno diritti; i contratti dei fornitori lo
confermano per iscritto cedendo espressamente ogni loro eventuale diritto. Le
16.647 revisioni datate su nove mesi, con un autore solo, sono la prova che la
concezione e la direzione sono state di una persona.
