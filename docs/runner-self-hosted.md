# Runner self-hosted: cosa serve davvero

Misurato il 07/12/2026. Serve a una cosa sola: rendere **gratuito** il
passaggio del repository a privato. Oggi i minuti di GitHub Actions sono
illimitati perché il repository è pubblico; su un repository privato lo stesso
CI costa circa **1.400 $ al mese** (misura in `docs/piano-conferimento-siae.md`,
Blocco E). Un runner proprio non consuma minuti GitHub nemmeno sui privati.

La domanda non è «si può installare un runner» — si può sempre — ma **se questo
CI ci gira**. Le due risposte stanno qui sotto, e sono entrambe vincolanti.

## 1. Il CI è legato a Linux e a Docker: niente runner su macOS

Non è una preferenza di stile: sono i job a pretenderlo.

| Cosa | Dove |
|---|---|
| job Linux | 27 su 7 workflow (18 in `ci.yml`) |
| container di servizio `postgres:17-alpine` | `ci.yml:427-429` |
| job dentro un container | `ci.yml:556-557` (`mcr.microsoft.com/playwright:v1.60.0-noble`) |
| `docker run` / `docker exec` / `docker build` | `ci.yml:175-187`, `ci.yml:348-353`, `ci.yml:1636+`, `master-db-verifica.yml:25-37`, `planimetria-motore.yml:60-69` |
| `sudo apt-get install libxml2-utils` | `ci.yml:385` |
| `psql` sull'host del job | `ci.yml:472-473` |
| `python3` + `unittest` | `ci.yml:494-496`, `master-db-verifica.yml:47-49` |

I **container di servizio e i job dentro un container funzionano solo su runner
Linux**: GitHub non li esegue su macOS. Quindi il Mac non può essere il runner
«così com'è»: il runner va messo **dentro una VM Linux** sul Mac, dove Docker
gira nativo. Node, Bun, Deno e la CLI Supabase li installano le action
(`setup-node`, `setup-bun`, `setup-deno`, `supabase/setup-cli`), quindi alla VM
servono soltanto: Docker, `git`, `curl`, `python3`, `postgresql-client`,
`libxml2-utils`, `unzip` e un `sudo` senza password.

## 2. Il trabocchetto dell'architettura: Blender è solo x86_64

`services/planimetria-motore/Dockerfile:20` scarica
`blender-4.5.3-linux-x64.tar.xz`. **Blender non pubblica build Linux arm64.** Su
una VM arm64 (quella naturale su Apple Silicon) quell'immagine non si costruisce:
il binario non è eseguibile.

Le vie d'uscita, in ordine di preferenza:

1. **Lasciare `planimetria-motore.yml` su GitHub-hosted.** Gira solo quando
   cambiano i file del motore planimetrie: su un repository privato costa
   pochissimo, e non si tocca nulla.
2. **Rosetta.** La VM resta arm64 e il kernel traduce i binari x86_64
   (`limactl start --vm-type=vz --rosetta`): si costruisce l'immagine con
   `--platform linux/amd64`. Funziona, ma il render Cycles tradotto è molto più
   lento del nativo, e va misurato prima di fidarsi.
3. Un PC Linux x86_64 dedicato: nessun trabocchetto, ma è una macchina in più.

Tutto il resto del CI gira nativo su arm64: `postgres` e l'immagine Playwright
hanno entrambe la variante arm64.

## 2bis. Quanto si risparmia davvero, e su quali job

Misurato sul giro di `ci.yml` su `main` del 07/12/2026 (run 47775463931), coi
minuti arrotondati per job come fattura GitHub: **121 minuti fatturabili per un
solo giro**. I più grossi: critical tests / worksite 18, TypeScript check 14,
lint 12, economics 10, core 10, tesoreria 9, commercial privacy / PG17 9,
frontend build 7, CAD container 6.

Di quei 27 job, **22 passano al runner e 5 restano su GitHub**, e i cinque
restano per un motivo scritto:

| Job | Perché resta su GitHub |
|---|---|
| `edge-pdf-packages` (parità byte dei PDF) | confronta byte per byte: cambiare architettura della macchina è esattamente la variabile che non si vuole muovere |
| `frontend-build` | la build pretende più di 8 GB di RAM (vedi `INSTALLATION.md`); la macchina GitHub ne ha 16, la VM 12 |
| `deploy-frontend` | pubblica: resta sulla macchina di GitHub, non su una in casa |
| `planimetria-motore` (2 job) | Blender x86_64, vedi il punto 2 |

Restano circa **100 dei 121 minuti** spostabili, cioè l'ordine dell'80% del
conto. Non il 100%: dirlo intero sarebbe falso.

## 3. Il trabocchetto dell'etichetta: `ubuntu-latest` non si può riusare

I nomi delle macchine GitHub-hosted sono riservati: a un runner proprio **non si
può dare l'etichetta `ubuntu-latest`**. Riscrivere a mano 22 `runs-on` oggi e
rimetterli indietro domani è il modo di sbagliare; meglio un interruttore solo:

```yaml
runs-on: ${{ vars.EIC_RUNNER || 'ubuntu-latest' }}
```

Finché la variabile di repository `EIC_RUNNER` non esiste, tutto resta come
adesso — l'espressione ricade sul valore di prima, job per job (`ubuntu-latest`
dove era `ubuntu-latest`, `ubuntu-24.04` dove era fissato). Il giorno del
passaggio a privato basta:

```bash
gh variable set EIC_RUNNER --body eic-linux --repo Ediliziaio/edilizia-in-cloud
```

e il CI cambia macchina **senza un commit**. Per tornare indietro:
`gh variable delete EIC_RUNNER`. I cinque job della tabella al punto 2bis
restano fissati e non guardano la variabile.

## 4. Il vincolo di sicurezza: prima privato, poi il runner

GitHub lo scrive esplicitamente: **un runner self-hosted non va usato su un
repository pubblico.** Chiunque può aprire una pull request da un fork, e il
codice di quella PR verrebbe eseguito sulla macchina di casa, con accesso al
disco, alla rete locale e a tutto ciò che quella macchina raggiunge.

Quindi l'ordine è obbligato e non è negoziabile:

1. si prepara la VM e si collauda il CI (questo documento);
2. **il repository diventa privato**;
3. solo allora si registra il runner e si imposta `EIC_RUNNER`.

Il runner si installa adesso, si registra dopo. La registrazione è l'ultimo
gesto, non il primo.

## 5. La macchina, e com'è fatta la VM

Misurata il 07/12/2026: Apple M5 Pro, 18 core, 24 GB di RAM, 387 GB liberi. Alla
VM si danno 8 core, 12 GB e 120 GB di disco: restano 10 core e 12 GB per
lavorare mentre il CI gira.

La VM è **Ubuntu 24.04**, la stessa immagine che il CI usa oggi, non l'ultima
Ubuntu. La prima prova del 07/12 è nata 26.04 e portava PostgreSQL client 18 e
Python 3.14 invece di 16 e 3.12: un runner che dà risultati diversi da GitHub
non serve a niente, e i job che girano `python3 -m unittest` e `psql` sono
quattro. Rifatta allineata.

La prepara `scripts/runner/prepara-runner.sh` (Lima + Docker + i pacchetti che
l'immagine GitHub dà per scontati), e la registra — **dopo** il passaggio a
privato — `scripts/runner/registra-runner.sh`, che si rifiuta di partire se il
repository è ancora pubblico. La build del frontend da sola pretende più di 8 GB
(vedi `INSTALLATION.md`), quindi 12 GB alla VM sono il minimo, non la comodità.

Resta vero un limite fisico: **se il Mac è spento, il CI non parte.** Un runner
in casa vuol dire che le pull request aspettano la macchina accesa. È il prezzo
di non pagare i minuti, e va saputo prima, non dopo.
