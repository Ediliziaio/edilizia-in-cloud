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
dell'output**, e nessuno rivendica diritti sul risultato. Claude e Codex sono
stati usati con abbonamenti **commerciali**, quindi si applicano i contratti
d'impresa, che sono i più favorevoli (§ 2 qui sotto). Non è un'inferenza:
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

### 2. Claude e Codex: verificato, i piani sono commerciali

Le **Consumer Terms** di Anthropic (il piano personale di claude.ai) contengono
una clausola di **uso non commerciale** (§ 11) e subordinano la cessione
dell'output al rispetto delle condizioni. Le **Commercial Terms** — quelle dei
piani per imprese e dell'API, sotto cui ricade l'uso professionale — non hanno
quel limite, assegnano l'output al cliente e aggiungono che Anthropic non
addestra i modelli sui contenuti del cliente.

**Accertato il 07/12/2026: entrambi gli strumenti sono stati usati con
abbonamenti commerciali per imprese** — Claude sul piano massimo di Claude Code,
Codex sul piano business. Quindi:

- si applicano le **Commercial Terms** di Anthropic (§ B *Customer Content*) e
  non le Consumer Terms: nessun limite di uso non commerciale, titolarità
  dell'output al cliente, e in più l'impegno di Anthropic a **non addestrare i
  modelli sui contenuti del cliente**;
- si applica l'**OpenAI Services Agreement** (§ 4.1 *Customer Content*) e non i
  termini per i consumatori: il cliente possiede l'output e OpenAI gli cede i
  propri eventuali diritti.

La posizione è piena e si cita direttamente. **Da conservare come allegato
probatorio:** le fatture o le ricevute dei due abbonamenti, che datano i piani e
dimostrano quali condizioni erano in vigore nel periodo d'uso. Senza quelle, la
dichiarazione resta una dichiarazione; con quelle, è un fatto documentato.

## L'inventario degli strumenti, misurato sulla cronologia

Il documento 06 chiede «l'elenco degli strumenti di sviluppo assistito da AI
usati, con piano e intestatario dell'abbonamento». L'elenco non è una
ricostruzione a memoria: ogni strumento ha firmato le proprie revisioni, e il
conteggio si rifà con un comando.

### Identità che compaiono come autore delle revisioni

| Identità nella cronologia | Che cos'è | Revisioni |
|---|---:|---:|
| `gpt-engineer-app[bot]` | **Lovable**, la piattaforma usata fino al 15/03/2026 | 6.345 |
| `Florin Andriciuc` (dieci indirizzi, vedi sotto) | l'autore, dalle proprie macchine | 6.574 |
| `Florin Ai <agenteai@…>` | l'autore, da una configurazione locale di Git (vedi oltre) | 3.324 |
| `Ediliziaio <info@edilizia.io>` | l'autore, dall'account di servizio del progetto | 353 |
| `Claude <noreply@anthropic.com>` | **Claude Code** di Anthropic | 252 |
| `Codex <codex@openai.com>` | **Codex** di OpenAI | 98 |
| `Lovable <noreply@lovable.dev>` | Lovable, revisione di servizio | 1 |

### Modelli citati come coautori nel corpo dei messaggi

Dove lo strumento ha firmato il contributo con una riga `Co-Authored-By`, il
modello è nominato per nome e versione. Totale: **oltre 10.500 righe** di
questo tipo, distribuite così fra le famiglie:

| Famiglia di modelli | Righe `Co-Authored-By` |
|---|---:|
| Claude Opus (4.6, 4.7, 4.7 1M, 4.8, 4.8 1M, 5, 5.5) | 6.736 |
| Claude Sonnet (4.6, 5, 5.5) | 1.219 |
| Claude Fable (5, 5.1, 5.2) | 626 |
| l'account di servizio del progetto | 2.153 |

**Che cosa prova questa tabella, e che cosa non prova.** Prova che gli
strumenti sono stati dichiarati nel repository mano a mano, con data, modello e
versione: è una documentazione del processo scritta mentre il processo avveniva,
non ricostruita dopo per la perizia. Non prova la titolarità, che viene dai
contratti e dalla legge, e non misura quanto codice venga da ciascuno.

### «Florin Ai» non è un soggetto, ed è la domanda che il perito farà

Nella cronologia compaiono 3.324 revisioni firmate **`Florin Ai`**, con
indirizzi come `agenteai@Mac-mini-di-Florin.local`. Il nome fa pensare a un
sistema automatico distinto dall'autore. Non lo è: è il **nome configurato nel
programma Git** su alcune postazioni dell'autore, nel periodo in cui lavorava
con gli assistenti dal terminale di quelle macchine. L'indirizzo non è una
casella di posta reale: è il nome utente seguito dal nome della macchina, che
Git compone da sé quando `user.email` non è impostato.

Tre fatti verificabili lo confermano:

1. il dominio è **il nome di rete di una macchina dell'autore**
   (`Mac-mini-di-Florin.local`, `mac-mini-di-florin2.home`), non un dominio
   esistente: quelle revisioni non possono venire da nessun altro;
2. gli stessi nomi di macchina compaiono anche negli indirizzi firmati
   `Florin Andriciuc` — **undici nomi di rete diversi su almeno tre macchine**,
   perché il nome cambia col sistema operativo e con la rete;
3. alla radice del repository c'è un file **`.mailmap`** in cui l'autore
   dichiara, nel repository stesso, la corrispondenza fra le quattordici
   identità e la propria: i comandi di consultazione della cronologia
   attribuiscono di conseguenza le revisioni a un'unica persona, **senza che la
   cronologia sia stata modificata**.

Il punto che conta per la titolarità: `Florin Ai` **non va dichiarato come
strumento AI**, perché non lo è — dichiararlo come tale sarebbe un errore nella
direzione opposta, e attribuirebbe a una macchina revisioni scritte da una
persona. Gli strumenti sono quelli nominati per nome nelle due tabelle sopra.

### Come si rifanno questi conteggi

```bash
# identità che compaiono come autore
git log deposito-2026.1.0 --format='%an <%ae>' | sort | uniq -c | sort -rn

# modelli citati come coautori
git log deposito-2026.1.0 --format='%b' | grep -i '^co-authored-by:' \
  | sed 's/[Cc]o-[Aa]uthored-[Bb]y: //' | sort | uniq -c | sort -rn

# la dichiarazione delle identità, nel repository
cat .mailmap
```

## Che cosa va in perizia

1. Questo allegato, con i tre PDF delle condizioni archiviati.
2. La bozza B di [`dichiarazione-titolarita.md`](dichiarazione-titolarita.md),
   che dichiara gli strumenti con periodi e numeri.
3. Nella bozza C, la licenza non esclusiva di Lovable nominata per quello che è.
4. Le fatture dei due abbonamenti commerciali (Claude e Codex), che datano i
   piani: sono la prova di quali condizioni si applicano.

Il punto di fondo, che conviene scrivere in perizia a lettere chiare: **in
Italia l'opera è dell'autore che l'ha concepita, diretta e verificata.** Gli
strumenti non sono coautori e non hanno diritti; i contratti dei fornitori lo
confermano per iscritto cedendo espressamente ogni loro eventuale diritto. Le
16.947 revisioni datate su dieci mesi, con un autore solo, sono la prova che la
concezione e la direzione sono state di una persona.
