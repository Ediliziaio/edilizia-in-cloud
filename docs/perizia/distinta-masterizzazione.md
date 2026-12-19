# Distinta del disco da masterizzare

Due DVD-R identici: uno va alla SIAE e non torna, uno resta a te. Su ognuno tre
file, niente cartelle, niente altro.

## 1. Cosa va sul disco

| File | Che cos'è | Dimensione |
|---|---|---|
| `edilizia-in-cloud-<versione>-<commit>.tar.gz` | il codice sorgente completo, **solo file versionati** | ~512 MB |
| `MANIFEST-SHA256.txt` | una riga per ogni file dell'archivio, col suo SHA-256 | ~3,2 MB |
| `DEPOSITO.md` | la scheda: versione, commit, i due hash, come si verifica | ~2 kB |

Il pacchetto non si assembla a mano:

```bash
bash scripts/deposito/prepara-deposito.sh
```

Escono in `deposito/`. L'archivio lo fa `git archive`, quindi **per costruzione**
non contiene `node_modules`, `dist`, file `.env`, segreti, né i fogli di lavoro
che stanno nella cartella ma non nel repository. È la differenza fra «ho zippato
la cartella» e «ho depositato il codice».

## 2. Prova fatta l'08/12/2026 — numeri provvisori

Eseguito sul commit `d7cc6467c` (la punta del ramo `conferimento/riallineamento-titolarita`):

| | |
|---|---|
| File versionati | **27.673** |
| Archivio | `edilizia-in-cloud-2026.1.0-d7cc6467c.tar.gz` — **512 MB** |
| SHA-256 dell'archivio | `359518087354312daac4a89bcf7d5515a1676e361f584f0ad124d4bd68d4ac33` |
| SHA-256 del manifesto | `711464709731d7d17d08379f52414225ec0689fae7a5d37d4edf6c23b084af5e` |
| Documenti di accompagnamento | **tutti e nove presenti** (LICENSE compreso) |
| Segreti trovati fra i file versionati | nessuno |

**Questi hash non sono quelli del deposito.** Servono a tre cose: dimostrare che
la procedura funziona, dire che il disco ci sta (512 MB su un DVD-R da 4,7 GB
sono comodi; su un CD-R da 700 MB ci starebbero, ma senza margine, e i 512 MB
sono quasi tutti immagini di riferimento dei render, che crescono), e far vedere
che i nove documenti che la scheda dichiara esistono davvero nel commit.

Gli hash definitivi escono dal pacchetto prodotto **da `main`, sul commit del
tag di consegna**, e sono quelli che vanno sul modulo, nella PEC, nel documento
01 e nel documento 02 del fascicolo.

## 3. L'ordine, e perché non si cambia

1. **Le due PR unite** ([#317](https://github.com/Ediliziaio/edilizia-in-cloud/pull/317), poi [#324](https://github.com/Ediliziaio/edilizia-in-cloud/pull/324)). Prima di questo, `main` non ha né `LICENSE`, né la distinta delle licenze di terzi, né la storia degli autori — e dichiara come proprietaria del software una società che non c'entra. Un deposito così consegna il codice senza le carte che rispondono alle domande del perito, e con dentro la dichiarazione sbagliata.
2. **Repository privato.** Oggi è pubblico: chiunque lo ha potuto clonare.
3. **Pacchetto da `main`:** `bash scripts/deposito/prepara-deposito.sh`.
4. **Tag di consegna**, sul commit da cui è uscito il pacchetto. Il comando esatto, col commit già dentro, lo stampa `DEPOSITO.md`.
5. **PEC con gli hash** (testo pronto in `deposito-siae.md`, § 8): dieci minuti, costo zero, e la data certa è tua da subito mentre la pratica SIAE cammina.
6. **Masterizzazione** dei due dischi.
7. **Busta e raccomandata** (vedi `mod-349-compilato.md`, § 6).

La regola sotto tutto questo: **quello che masterizzi, quello che il perito
esamina e quello che l'atto di conferimento descrive devono essere lo stesso
commit e gli stessi hash.** Se il disco parte prima delle modifiche, la prova di
data riguarda una versione diversa da quella conferita, e il deposito non serve
a niente.

## 4. Cosa scrivere sul disco, col pennarello

Sul lato stampato, a pennarello indelebile, prima di chiudere la busta:

```
EDILIZIA IN CLOUD — versione 2026.1.0
Codice sorgente — deposito Registro pubblico speciale programmi per elaboratore
Andriciuc Florin Ovidiu
<firma>
```

La firma del richiedente sul supporto è richiesta: un disco senza titolo e senza
firma fa partire una richiesta di integrazione, e l'integrazione corre contro i
60 giorni di decadenza.

## 5. Come si verifica il disco, fra due anni

Tutto quello che serve è sul disco stesso, dentro `DEPOSITO.md`. In sintesi:

```bash
shasum -a 256 edilizia-in-cloud-<versione>-<commit>.tar.gz
# deve dare l'hash scritto nella scheda
```

e per rifare il manifesto dall'archivio e confrontarlo:

```bash
tar xzf edilizia-in-cloud-<versione>-<commit>.tar.gz
cd edilizia-in-cloud-<versione>-<commit>
find . -type f -print0 | sort -z | xargs -0 shasum -a 256 | sed 's|  \./|  |' | shasum -a 256
# deve dare l'hash del manifesto scritto nella scheda
```

Il manifesto file per file serve a questo: da quel disco si dimostra che il
contenuto è quello e che non è stato toccato, anche sul singolo file, senza
doversi fidare di un hash unico su mezzo giga.

## 6. Checklist di masterizzazione

| | Fatto |
|---|---|
| PR #317 e #324 unite su `main` | ☐ |
| Repository reso privato | ☐ |
| Pacchetto prodotto da `main` (tre file in `deposito/`) | ☐ |
| Tag di consegna creato e pubblicato | ☐ |
| PEC con gli hash spedita | ☐ |
| Hash definitivi copiati nei documenti 01 e 02 del fascicolo e sul Mod. 349 | ☐ |
| **DVD-R** (non RW), copia 1 — per la SIAE | ☐ |
| **DVD-R** (non RW), copia 2 — la tieni tu | ☐ |
| Titolo e firma col pennarello su entrambi | ☐ |
| Verifica dei due hash **dopo** la masterizzazione, leggendo dal disco | ☐ |

L'ultima riga non è pedanteria: una masterizzazione può uscire male e il disco
sembra a posto. Si legge dal disco e si confrontano i due hash, prima di
chiudere la busta.
