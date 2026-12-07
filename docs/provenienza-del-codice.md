# Provenienza del codice

Documento per il perito e per la pratica di registrazione. Non nasconde nulla:
l'obiettivo è dimostrare **l'indipendenza tecnologica di oggi**, non riscrivere
la storia dello sviluppo. La storia Git è intatta, con autori e date originali,
e ogni affermazione qui sotto è verificabile con un comando.

## La storia in numeri

| | |
|---|---|
| Primo commit | 18 febbraio 2026 |
| Commit al 07/12/2026 | 16.298 |
| File versionati | 25.754 |
| Tag di versione | `v1.1.0` … `v1.9.0` (5–6 aprile 2026) |

## Chi ha scritto il codice

GitHub mostra cinque contributori. **I contributori umani sono una sola persona,
Florin Andriciuc**, riconosciuta su due account perché i commit portano due
indirizzi email diversi:

| Contributore | Commit | Che cos'è |
|---|---:|---|
| `lovable-dev[bot]` | 6.345 | strumento (vedi sotto) |
| `venditaedile` | 3.492 | l'autore, account legato a `f.andriciuc@overthemol.com` |
| `Ediliziaio` | 348 | l'autore, account legato a `info@edilizia.io` |
| `claude` | 252 | strumento |
| `codex` | 98 | strumento |

Non esistono contributori terzi, quindi non esistono diritti di terzi da
acquisire. Serve soltanto la dichiarazione che i due account appartengono alla
stessa persona.

## Strumenti usati, e quando

Lo sviluppo si è sempre svolto con assistenti di generazione del codice, diretti
dall'autore. In Italia l'opera resta dell'autore che ha concepito, diretto e
verificato il risultato; gli strumenti non acquisiscono diritti.

| Strumento | Periodo | Stato oggi |
|---|---|---|
| **Lovable** (`lovable-dev[bot]`, già `gpt-engineer-app`) | 18/02/2026 → **15/03/2026** (ultimo commit del bot) | **dismesso.** Nessuna dipendenza, nessun plugin, nessun servizio. App GitHub disinstallata e autorizzazione OAuth revocata il 07/12/2026 |
| **OpenAI Codex** (`codex`) | da aprile 2026 | in uso |
| **Claude Code** (`claude`) | da settembre 2026 | in uso |

Il progetto è nato dal template Lovable `vite_react_shadcn_ts`: il nome era
ancora quello nel `package.json` fino al 07/12/2026, quando è diventato
`edilizia-in-cloud@2026.1.0`. Dei 16.298 commit, **meno del 40% è del bot
Lovable, e nessuno dopo marzo 2026**: i nove mesi successivi — il controllo di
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
git log --all --author='lovable' -1 --format='%ad' --date=short  # ultimo commit del bot
git grep -ril lovable                                           # cosa resta, e dove
```

L'indipendenza operativa è dimostrata in `INSTALLATION.md`: clone in una
cartella vuota, installazione a lockfile bloccato, build completata, senza
nessun servizio di Lovable.
