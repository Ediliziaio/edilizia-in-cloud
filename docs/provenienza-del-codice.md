# Provenienza del codice

Documento per il perito e per la pratica di registrazione. Non nasconde nulla:
l'obiettivo è dimostrare **l'indipendenza tecnologica di oggi**, non riscrivere
la storia dello sviluppo. La storia Git è intatta, con autori e date originali,
e ogni affermazione qui sotto è verificabile con un comando.

## La storia in numeri

Misurato il 07/12/2026 su `origin/main` al commit `161d058c1` — non sulla copia
locale, che era indietro e dava numeri più bassi.

| | |
|---|---|
| Primo commit vero | **6 febbraio 2026** |
| Commit | **16.647** |
| File versionati | **27.497** |
| Tag di versione | `v1.1.0` … `v1.9.0` (5–6 aprile 2026) |

Una sola riga della storia porta la data **1 gennaio 2025**: è il commit
iniziale generato dal modello di partenza (autore `Lovable`), con una data
convenzionale, non una data di sviluppo. Da `0107a318a` in poi le date sono
quelle vere.

## Chi ha scritto il codice

GitHub mostra cinque contributori, ma la storia Git ne contiene **diciotto
identità**: quattro sono strumenti, **quattordici sono la stessa persona,
Andrejchuk Florin**. Non sono due account con due email: sono due email «vere» più dodici
generate dalle macchine su cui ha lavorato (`agenteai@Mac-mini-di-Florin.local`,
`florinandriciuc@MacBook-Air-di-Florin.local` e simili), che Git si è inventato
dall'hostname quando `user.email` non era impostato.

| | Commit | Che cos'è |
|---|---:|---|
| `gpt-engineer-app[bot]` + `Lovable` | 6.346 | strumento (vedi sotto) |
| le 14 identità di Andrejchuk Florin | **9.950** | l'autore |
| `Claude` | 252 | strumento |
| `Codex` | 98 | strumento |

Le quattordici, per nome ed email, con i rispettivi commit:

| Identità | Commit |
|---|---:|
| `Florin Andriciuc <f.andriciuc@overthemol.com>` | 3.492 |
| `Florin Ai <agenteai@Mac-mini-di-Florin.local>` | 3.222 |
| `Florin Andriciuc <florinandriciuc@Mac-mini-di-Florin-2.local>` | 1.394 |
| `Florin Andriciuc <florinandriciuc@MacBook-Air-di-Florin.local>` | 922 |
| `Ediliziaio <info@edilizia.io>` | 348 |
| `Florin Andriciuc <florinandriciuc@mac-mini-di-florin-21.home>` | 186 |
| `Florin Andriciuc <florinandriciuc@Mac.home>` | 165 |
| `Florin Ai <agenteai@mac-mini-di-florin2.home>` | 98 |
| `Florin Andriciuc <florinandriciuc@mac-mini-di-florin-2.home>` | 77 |
| `Florin Andriciuc <florinandriciuc@d1f8d86b-…-879efa18edc1.home>` | 22 |
| `Florin Andriciuc <florinandriciuc@Mac.fritz.box>` | 18 |
| `Florin Ai <agenteai@mini-di-florin.home>` | 4 |
| `Florin Andriciuc <florinandriciuc@minidiflorin2.home>` | 1 |
| `x <f.andriciuc@overthemol.com>` | 1 |

Non esistono contributori terzi: nessuna di queste identità è di un'altra
persona, e quindi non ci sono diritti di terzi da acquisire. **Ma la
dichiarazione da allegare al deposito deve elencarle tutte e quattordici**, non
due: un perito che fa `git shortlog -sne` trova diciotto righe, e se la
dichiarazione ne nomina due resta una domanda senza risposta. L'elenco qui sopra
è esattamente quello che serve, e si rigenera con un comando:

```bash
git shortlog -sne origin/main
```

`Florin Ai` non è un'altra persona né un'intelligenza a sé: è il nome che l'autore
ha dato alla propria configurazione Git sulle macchine da cui lavora con gli
assistenti. Va detto, perché il nome da solo suggerisce il contrario.

## Una sola identità d'autore: il file `.mailmap`

Dal 07/12/2026 il repository ha un file [`.mailmap`](../.mailmap) alla radice che
**dichiara nel codice** quello che il paragrafo qui sopra spiega a parole: le
quattordici identità sono una persona sola. Git lo legge da sé, e i comandi che
un perito lancia mostrano l'identità canonica.

| | Prima | Dopo |
|---|---:|---:|
| Righe di `git shortlog -sne` | 18 | **5** |
| Commit attribuiti all'autore | sparsi su 14 righe | **9.950 su una riga** |

```
$ git shortlog -sne 161d058c1
  9950  Florin Andrejchuk <flo.andriciuc@gmail.com>
  6345  gpt-engineer-app[bot] <159125892+gpt-engineer-app[bot]@users.noreply.github.com>
   252  Claude <noreply@anthropic.com>
    98  Codex <codex@openai.com>
     1  Lovable <noreply@lovable.dev>
```

**Non è una riscrittura della storia, ed è importante che non lo sia.** I commit
restano intatti: stessi hash, stesse date, stessi autori originali nei dati. Il
`.mailmap` è il meccanismo che Git prevede per questo (`gitmailmap(5)`): una
tabella di corrispondenza che `git log`, `git shortlog`, `git blame` e
`git check-mailmap` applicano in lettura. Le identità originali si vedono ancora,
e la controprova è un comando:

```bash
git log --format='%an <%ae>' origin/main | sort | uniq -c   # grezzo: 18 identità
git shortlog -sne origin/main                               # mappato: 5 righe
```

(`%an` è il dato grezzo, `%aN` quello mappato: la differenza è la lettera
maiuscola.)

La scelta opposta — riscrivere la storia con `git filter-repo` per cambiare gli
autori — è stata **scartata di proposito**, e il motivo va in perizia: cambierebbe
l'hash di tutti i 16.000 commit, distruggendo l'unica cosa che prova la
costruzione progressiva nel tempo. Una storia riscritta il giorno prima del
deposito è una storia che un perito non può più usare come prova. Il `.mailmap`
ottiene il risultato — una sola identità d'autore — senza toccare la prova.

**Gli strumenti restano distinti di proposito.** Lovable, Codex e Claude non sono
mappati su una persona: sono strumenti diretti dall'autore, dichiarati con
periodi e numeri nella bozza B di
[`perizia/dichiarazione-titolarita.md`](perizia/dichiarazione-titolarita.md).
Nasconderli dentro il nome dell'autore sarebbe l'unica mossa capace di creare un
problema vero: un perito che li trovasse dopo — e li troverebbe, perché la
cronologia è pubblica e il nome del bot è il contributore più numeroso dopo
l'autore — avrebbe ragione a diffidare di tutto il resto.

## Il nome dell'autore: «Andrejchuk» e «Andriciuc» sono la stessa persona

Questo va scritto una volta e per iscritto, perché è la prima cosa che un perito
confronta: il nome sul modulo di deposito, quello sul documento d'identità e
quello che compare nel repository devono combaciare.

- **Il nome del documento d'identità, e quindi quello che va sul Mod. 349 e
  nell'atto di conferimento, è «Andrejchuk Florin».** È il nome canonico del
  file `.mailmap` e delle dichiarazioni.
- Nel repository, negli indirizzi di posta (`f.andriciuc@overthemol.com`,
  `florinandriciuc@…`), nelle firme degli articoli del blog, nel profilo GitHub
  e negli account sviluppatore Apple e Google compare la variante
  **«Andriciuc»**: è una traslitterazione dello stesso cognome, usata di fatto.

Nessuna delle due è un soggetto diverso, e **non vanno riscritti all'indietro né
il blog né gli account**: quelli sono registrati così e cambiarli ora creerebbe
la discrepanza invece di risolverla. La discrepanza si risolve dichiarandola.

| Dove | Nome usato | Che fare |
|---|---|---|
| Mod. 349, dichiarazioni, atto di conferimento | **Andrejchuk Florin** | come sul documento, lettera per lettera |
| `.mailmap` e cronologia Git letta | Florin Andrejchuk | ✅ fatto |
| Email, profilo GitHub, firme del blog | Florin Andriciuc | si lascia, e si dichiara l'equivalenza |
| Account sviluppatore Apple e Google | Andriciuc | **da verificare**: quando passano alla società conta il nome registrato lì |

La clausola di equivalenza sta nella bozza A di
[`perizia/dichiarazione-titolarita.md`](perizia/dichiarazione-titolarita.md).

## L'indirizzo dell'autore: perché il canonico è quello personale

Dal 07/12/2026 l'identità canonica del `.mailmap` è
**`flo.andriciuc@gmail.com`**, l'indirizzo personale dell'autore, e non
`f.andriciuc@overthemol.com`, che è su un dominio aziendale. Il cambio è di una
riga, ma la ragione va in perizia.

**Il motivo.** L'articolo 12-bis della legge 633/1941 assegna al datore di
lavoro i diritti economici sul software creato dal dipendente nell'esecuzione
delle proprie mansioni. Un perito che vede 3.493 revisioni firmate da un
indirizzo `@` di un'azienda si fa, legittimamente, la domanda: *questo software
è nato dentro quell'azienda?* Se la risposta resta implicita, il dubbio resta
nella relazione. Qui la risposta è no, e si dichiara: l'indirizzo era soltanto
l'indirizzo di posta con cui era configurato il programma Git e con cui è
registrato l'account GitHub `venditaedile`, non il contesto in cui l'opera è
stata creata. La clausola è il punto 6 della bozza A.

**Perché proprio quello personale.** Non è una scelta di comodo: è l'indirizzo
che **nel prodotto stesso identifica il titolare della piattaforma**. Le
migrazioni che definiscono il super amministratore lo nominano per esteso
(`20260418000003_revoke_bogus_super_admin_roles`,
`20260916000041_restore_flo_super_admin`), ed è il destinatario degli avvisi di
errore di sistema. Il titolare del software e il titolare dell'installazione di
produzione risultano così la stessa identità, verificabile in due posti
indipendenti.

**Che cosa il `.mailmap` non cambia, e va saputo.** I 3.493 commit conservano
nei dati grezzi l'indirizzo aziendale: il `.mailmap` agisce in lettura, non
riscrive. Quello che chiude la questione è la dichiarazione, non il file. Restano
inoltre legati a quell'indirizzo:

- l'**account GitHub `venditaedile`**, con cui sono stati fatti quei commit: va
  deciso cosa farne quando il repository passerà all'organizzazione della
  società (Blocco E del piano);
- la riga `Founder: Florin Andriciuc (overthemol.com)` nelle istruzioni di
  `supabase/functions/silvio-admin-chat/index.ts`, che è testo di prompt e si
  aggiorna quando si vuole.

(Negli altri due punti in cui `overthemol.com` compare nel codice —
`dominiGratuiti.test.ts` e `outreachBounce.test.ts` — è solo un dominio di
esempio dentro un test.)

## Strumenti usati, e quando

Lo sviluppo si è sempre svolto con assistenti di generazione del codice, diretti
dall'autore. In Italia l'opera resta dell'autore che ha concepito, diretto e
verificato il risultato; gli strumenti non acquisiscono diritti.

| Strumento | Periodo | Stato oggi |
|---|---|---|
| **Lovable** (`gpt-engineer-app[bot]`, poi `lovable-dev[bot]`) | 06/02/2026 → **15/03/2026** (ultimo commit del bot) | **dismesso.** Nessuna dipendenza, nessun plugin, nessun servizio. App GitHub disinstallata e autorizzazione OAuth revocata il 07/12/2026 |
| **OpenAI Codex** (`codex`) | da aprile 2026 | in uso |
| **Claude Code** (`claude`) | da settembre 2026 | in uso |

Il progetto è nato dal template Lovable `vite_react_shadcn_ts`: il nome era
ancora quello nel `package.json` fino al 07/12/2026, quando è diventato
`edilizia-in-cloud@2026.1.0`. Dei 16.647 commit, **6.346 sono del bot
Lovable (il 38%), e nessuno dopo il 15 marzo 2026**: i nove mesi successivi — il controllo di
gestione, la fatturazione elettronica, i computi, le planimetrie, il campo, gli
agenti AI, le 523 edge function — sono stati scritti senza quello strumento.

## Che cosa resta di Lovable nel repository, e perché

Nulla di funzionale. Restano, di proposito:

- **i prompt storici** in `archive/` e `docs/` (~40 file `lovable_prompt_*.txt`):
  sono la documentazione di come sono state concepite alcune parti, e hanno
  valore probatorio;
- **due commenti** nel codice che spiegano un problema di CORS dell'epoca delle
  anteprime, utili a chi legge quel codice;
- **una regex** in `20280915300000_traffico_sito_solo_sito.sql` che esclude i
  domini di anteprima dal conteggio del traffico: serve ancora.

Rimossi il 07/12/2026: l'immagine di prodotto servita da un CDN di anteprima
Lovable e dichiarata a Google nei dati strutturati, il nome del template nel
`package.json`, e due informazioni false in `docs/SETUP.md`.

## Come si verifica tutto questo

```bash
git log --reverse --format='%h %ad %an' --date=short | head -1   # primo commit
git rev-list --count HEAD                                       # numero di commit
git shortlog -sne --all                                         # autori ed email
git log origin/main --author='gpt-engineer' --format='%ad' --date=short | sort | tail -1  # ultimo del bot
git grep -ril lovable                                           # cosa resta, e dove
```

L'indipendenza operativa è dimostrata in `INSTALLATION.md`: clone in una
cartella vuota, installazione a lockfile bloccato, build completata, senza
nessun servizio di Lovable.
