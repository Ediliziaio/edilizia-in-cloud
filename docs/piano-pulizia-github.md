# Piano di pulizia del repository GitHub

Rilevazione del 07/12/2026 su `Ediliziaio/edilizia-in-cloud` (16.298 commit,
25.754 file tracciati, 828 MB lato GitHub, 1,4 GB di `.git` in locale).
Preparazione alla registrazione SIAE e al conferimento in Edilizia in Cloud S.r.l.

## 0. Cosa si vede ancora di Lovable, e perché

Il codice è già indipendente: nessuna dipendenza in `package.json`, nessun
plugin in `vite.config.ts`, nessun riferimento nei workflow, `.lovable/` già in
`archive/`. L'ultimo commit del bot è del **15/03/2026**.

Quello che resta visibile su GitHub è **l'attribuzione nella storia**:

| Contributore | Commit | Cosa si vede |
|---|---:|---|
| `lovable-dev[bot]` | 6.345 | primo nella barra «Contributors», con logo Lovable |
| `venditaedile` | 3.492 | titolare, account legato a `f.andriciuc@overthemol.com` — **indirizzo di una società chiusa, da sostituire**: vedi `docs/distacco-overthemol.md` |
| `Ediliziaio` | 348 | titolare, account legato a `info@edilizia.io` |
| `claude` | 252 | strumento |
| `codex` | 98 | strumento |

I due account umani sono la stessa persona, riconosciuta su due email diverse:
nessun autore terzo nel repository.

Quei 6.345 commit si possono togliere **solo riscrivendo la storia** (force push
di 16.298 commit): rompe ogni ramo, ogni PR, ogni riferimento, e sarebbe
esattamente ciò che non va fatto in vista di una perizia — la provenienza del
codice è una prova, non un difetto. **Non si tocca.** Si documenta: la storia
mostra che lo strumento è stato dismesso a marzo 2026 e che da allora lo
sviluppo è autonomo.

## 1. Residui tecnici di Lovable (gli unici due veri)

| Dove | Cosa | Rischio se si lascia |
|---|---|---|
| `src/pages/Home.tsx:135`, `src/pages/Prezzi.tsx:260` | immagine servita da un CDN R2 di preview Lovable (`…lovable.app-…png`) | se il bucket sparisce, due pagine pubbliche perdono l'immagine |
| `docs/SETUP.md:5,27` | dice ancora «Progetto Lovable Cloud attivo» | documentazione falsa, la legge il perito |

Da lasciare (categoria «riferimento storico»): 3 commenti nel codice, la regex
di `20280915300000_traffico_sito_solo_sito.sql` che filtra i domini di preview
dal traffico (serve ancora), e i ~40 prompt in `archive/` e `docs/`.

Da verificare a mano nell'interfaccia GitHub (non leggibile via API con il token
attuale): **Settings → Integrations → la GitHub App di Lovable va disinstallata.**
Webhook e deploy key sono già a zero, quindi dovrebbe essere l'ultimo legame.

## 2. Rami: 327, due terzi cancellabili oggi

| Categoria | Quanti | Sicurezza |
|---|---:|---|
| già dentro `origin/main` (antenato) | 147 | cancellabili, nessuna riga persa |
| non-merged ma ogni commit già in main (patch-id, squash) | 67 | cancellabili, nessuna riga persa |
| con commit davvero fuori da main | 112 | da valutare uno per uno |

**214 rami su 327 si cancellano senza perdere nulla** — fatto il 07/12/2026,
elenco con gli SHA in `registro-pulizia-github-20261207.md`. Restano 99 rami da
decidere (gli altri 13 hanno una PR aperta e non si toccano). I più grossi da decidere:
`codex/permessi-completi-20261203` (114 commit fuori),
`claude/iva-liquidazione-completa-20261130` (29),
`integrazione-acquisti-30-11` (20),
`codex/arcore-commercial-financial-compat-20261202` (17).

Verifica obbligatoria prima di cancellare: `git cherry origin/main <ramo>` deve
dare zero righe che iniziano con `+`. Il criterio «merged» da solo non basta, qui
si rilascia a squash.

I rami di backup (`backup-*`, `backup/*`, `backup-locale-*`) sono **solo locali**:
non stanno su GitHub, e la pulizia del remoto non li tocca.

## 3. Tag: 151, di cui 139 scarti di collaudo

139 sono della famiglia `verify-*`, prodotti dai collaudi automatici, e si
cancellano in blocco. **Gli altri 12 sono veri e si conservano**: `v1.1.0` …
`v1.9.0` (5–6 aprile 2026), `pre-p2-sprint`, `pre-admin-restructure`,
`gare-demo-2-collaudo-macos-20261124`. Sono la storia delle versioni, e per la
perizia valgono: dicono che il progetto ha avuto un versionamento prima che la
cadenza diventasse continua.

Fatto il 07/12/2026: vedi `registro-pulizia-github-20261207.md`.

## 4. Pull request e issue

12 PR aperte, 0 issue. Quattro sono vecchie e con ogni probabilità superate:
`#37` (10/09), `#86` (28/10), `#87` (02/11), `#149` (19/11). Le altre otto sono
di questi giorni. Da chiudere o rilasciare, non da lasciare aperte: una PR ferma
da tre mesi su un repository in conferimento si legge come lavoro abbandonato.

## 5. Scheda del repository, oggi vuota

`description`, `homepage` e `topics` sono `null`/vuoti; `has_projects` e
`has_issues` attivi senza contenuto; **nessun file `LICENSE`**
(`licenseInfo: null`). Da compilare: descrizione, sito, argomenti, e una licenza
proprietaria con `NOTICE` — il testo va confermato prima, non inventato.

## 6. Due questioni che non sono pulizia ma decisioni

- **Il repository è pubblico.** Il sorgente completo del gestionale è leggibile e
  forkabile da chiunque, senza licenza. Nessun segreto in `HEAD` (zero JWT, zero
  chiavi `sk-`; l'unico `.env` mai committato, il 06/02/2026, conteneva solo
  chiavi pubbliche Supabase), quindi non è una fuga di credenziali — ma per la
  perizia è il punto che pesa di più.
- **Il proprietario è un account personale** (`Ediliziaio`, utente, non
  organizzazione). Il conferimento alla S.r.l. passa da un'organizzazione
  intestata alla società e dal trasferimento del repository: cambia l'URL e va
  rifatto il collegamento di Cloudflare Pages e Supabase.

## 7. Ordine dei lavori

1. Disinstallare la GitHub App di Lovable (interfaccia GitHub, 2 minuti).
2. Cancellare i 214 rami sicuri e i 152 tag `verify-*`.
3. Decidere i 112 rami con contenuto fuori: rilasciare o cancellare.
4. Chiudere o rilasciare le 4 PR vecchie.
5. Portare in `public/` le due immagini dal CDN Lovable; correggere `docs/SETUP.md`.
6. Compilare la scheda del repository; aggiungere `LICENSE` e `NOTICE`.
7. Solo dopo: visibilità, titolarità, e la release depositata (tag, SHA,
   manifest con hash, SBOM, archivio senza segreti né dati personali — i due
   `.xlsx` di appuntamenti in radice non sono tracciati ma stanno nella cartella).

Fuori da questo piano, e da rinviare a dopo il conferimento: la rimozione di
dipendenze npm, import, codice morto e componenti demo. Su 11.855 file in `src/`
e 8.033 in `supabase/`, con pagine lazy-loaded, plugin Vite propri, `patches/` e
bundle precompilati, l'analisi statica sbaglia; e per registrare il software non
serve.
