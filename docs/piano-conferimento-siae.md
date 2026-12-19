# Piano per la registrazione SIAE e il conferimento in Edilizia in Cloud S.r.l.

Scritto il 07/12/2026. Il censimento tecnico del repository sta in
`docs/piano-pulizia-github.md`; questo documento è l'ordine dei lavori, con
quello che decide il titolare, quello che si può fare senza rischio e le prove
che ogni blocco produce per il perito.

**Principio che vale per tutto il piano:** si registra e si conferisce il
software *così come funziona oggi*. Niente riscritture, niente rimozione di
codice «inutilizzato», niente aggiornamenti massivi di dipendenze. Il valore
dell'asset è un gestionale in produzione con clienti; un repository più snello
non vale un euro di più e ogni riga toccata è un rischio di regressione.

---

## Perimetro: che cosa è l'asset, e che cosa non lo è

L'asset è **un solo repository**: `Ediliziaio/edilizia-in-cloud`. L'account
GitHub `Ediliziaio` ne ospita 41, ma gli altri 40 sono altri progetti — i siti
di brand (`aedix`, `vendita-edile`, `renova-solution`, `numeri-in-edilizia`), le
testate editoriali (`il-giornale-edile`, `corriere-edile`, `rassegna-edile`,
`edilizia24ore`, e altre), gli strumenti a sé (`pratica-rapida`,
`talent-profile`, `cantiere-facile`). **Non entrano nel conferimento del
gestionale** e non vanno né analizzati né toccati da questo piano.

Perimetro chiuso il 07/12/2026 dal titolare: `eic-copy` e `copy-brain` sono
marketing e restano **fuori**. L'asset conferito è il solo repository
`edilizia-in-cloud`, con la sua storia, le sue migrazioni, le sue edge function
e i progetti mobile che contiene.

> **La lista dei documenti chiesti dal commercialista** è presa punto per punto
> in `docs/perizia-documenti-richiesti.md`, con gli allegati misurati in
> `docs/perizia/`. Questo piano resta il lavoro sul repository; quello è il
> fascicolo per la perizia.

## Cosa stiamo conferendo (numeri da mettere in perizia)

| | |
|---|---|
Rimisurati il 07/12/2026 su `origin/main` al commit `161d058c1`: i numeri della
prima stesura venivano dalla copia locale, che era indietro, ed erano tutti più
bassi del vero.

| | |
|---|---|
| Commit | **16.647**, dal 06/02/2026 |
| File versionati | **27.497** |
| Frontend | **12.763** file sotto `src/` |
| Backend | **8.455** file sotto `supabase/` (edge function Deno + migrazioni SQL) |
| Documentazione tecnica | **721** file in `docs/`, più `README.md`, `ARCHITECTURE.md`, `CLAUDE.md` |
| Collaudo automatico | **7** workflow GitHub Actions (27 job), suite `test:critical` con ~40 gruppi |
| App mobile | progetti Capacitor iOS e Android versionati |
| Integrazioni esterne | ~40 variabili d'ambiente in `.env.example`: Supabase, Stripe, Resend/Elastic/SendGrid/Brevo/Mailgun, Meta, WhatsApp Cloud API, Google Calendar, ElevenLabs, GoCardless, HERE, OpenRouter |
| Portali distinti | azienda, SuperAdmin, campo, tecnico, cliente, partner, venditore |

### Righe di codice, misurate il 07/12/2026

È il numero che i periti usano per la stima a costo di riproduzione, e va dato
al netto di ciò che non è lavoro d'autore — altrimenti è gonfiato e si vede.

| Area | File | Righe |
|---|---:|---:|
| `src/` (frontend, tutto) | 11.855 | 2.979.152 |
| di cui dizionari delle 10 lingue | 10 | −578.560 |
| di cui `types.ts` generato dal database | 1 | −177.372 |
| di cui test automatici (`src/test/`) | 4.450 | 526.994 |
| `supabase/functions/` (523 edge function Deno) | 1.437 | 317.915 |
| `supabase/migrations/` (6.562 migrazioni SQL) | 6.552 | 564.909 |
| `shared/` | 252 | 52.501 |
| `scripts/` | 481 | 69.502 |

**Totale lordo** ≈ 3,98 milioni di righe. **Al netto** di dizionari e tipi
generati: **≈ 3,23 milioni**, di cui ~527.000 di collaudo automatico — che è
lavoro d'autore e va contato, ma dichiarato a parte.
Dipendenze dichiarate: 117 di produzione e 34 di sviluppo, che a valle diventano
1.131 pacchetti distinti in 1.239 copie installate.

---

## Blocco A — Titolarità e catena dei diritti (prima di tutto, non è lavoro tecnico)

Nessuna pulizia serve se la catena dei diritti non è scritta. Quattro domande a
cui serve una risposta documentale, non tecnica:

1. **Chi è l'autore ai fini del deposito.** Verificato il 07/12/2026: **nessun
   autore terzo.** Ma non sono due identità: `git shortlog -sne origin/main` ne
   mostra **diciotto**, e la dichiarazione deve coprirle tutte. Quattro sono
   strumenti (`gpt-engineer-app[bot]` 6.345 più `Lovable` 1, fino al 15/03/2026;
   `Claude` 252; `Codex` 98); le altre **quattordici, 9.951 commit, sono la
   stessa persona**: le due email vere (`f.andriciuc@overthemol.com`,
   `info@edilizia.io`) e dodici generate da Git dall'hostname delle macchine di
   lavoro quando `user.email` non era impostato
   (`agenteai@Mac-mini-di-Florin.local`, `florinandriciuc@Mac.fritz.box`…). Fra
   queste c'è `Florin Ai`, che **non è un'altra persona né un'AI**: è il nome
   della configurazione Git sulle macchine da cui l'autore lavora con gli
   assistenti, e va spiegato perché suggerisce il contrario. L'elenco completo,
   con i commit di ognuna, è in `docs/provenienza-del-codice.md`: è quello da
   allegare. Nessuna cessione di diritti serve; serve quella dichiarazione.
2. **Il contributo degli strumenti AI.** Lovable, Codex e Claude sono strumenti,
   e in Italia il diritto d'autore resta in capo alla persona che li ha diretti:
   va detto con chiarezza nella relazione, non nascosto. La storia Git lo prova
   e va lasciata intatta.
3. **Proprietario del repository.** Oggi è l'account personale `Ediliziaio`
   (utente, non organizzazione). Il conferimento richiede un'organizzazione
   GitHub intestata alla S.r.l. e il trasferimento del repository.
4. **Licenza.** Nessun file `LICENSE`, e il repository è pubblico: chi lo apre
   oggi può legittimamente forkarlo. Serve una licenza proprietaria con
   `NOTICE`, con testo confermato da chi cura la pratica.

Esito del blocco: un documento di titolarità che il perito possa allegare.
Da concordare con il consulente che cura SIAE e conferimento — l'elenco esatto
dei moduli e dei supporti richiesti dal Registro pubblico speciale per i
programmi per elaboratore va confermato con loro, non dedotto.

---

## Blocco B — Pulizia della superficie GitHub (zero rischio sul codice)

Niente di questo blocco tocca una riga del software.

1. ✅ **Fatto il 07/12/2026** — Lovable scollegata, e **la connessione era
   doppia**: l'installazione (id 110830365, con scrittura su codice,
   amministrazione e workflow di tutti i 41 repository) **e** l'autorizzazione
   OAuth, che sopravvive alla disinstallazione e risultava usata nelle due
   settimane precedenti. Revocate entrambe, verificate entrambe le liste.
   Webhook e deploy key erano già a zero: di Lovable non resta nessun accesso.
2. ✅ **Fatto il 07/12/2026** — **cancellati 214 rami su 328**: 147 già dentro `origin/main`, 67 con ogni
   commit già presente in main per patch-id (effetto dei rilasci a squash).
   Verifica obbligatoria ramo per ramo con `git cherry origin/main <ramo>`:
   zero righe `+` o non si cancella. I `backup-*` sono solo locali e non
   c'entrano.
3. **Decidere i 99 rami con contenuto davvero fuori da main** (dei non
   cancellati, altri 13 hanno una PR aperta), 24 fermi da più di 30 giorni. I grossi: `codex/permessi-completi-20261203` (114 commit fuori),
   `claude/iva-liquidazione-completa-20261130` (29),
   `integrazione-acquisti-30-11` (20),
   `codex/arcore-commercial-financial-compat-20261202` (17).
4. **Cancellare i 139 tag `verify-*`**, scarti dei collaudi automatici,
   conservando i 12 veri (`v1.1.0`–`v1.9.0`, `pre-p2-sprint`,
   `pre-admin-restructure`, `gare-demo-2-collaudo-macos-20261124`).
5. **Le 4 PR vecchie** (#37 del 10/09, #86 del 28/10, #87 del 02/11, #149 del
   19/11; le altre otto sono di questi giorni). Controllate il 07/12/2026 e
   **non chiuse**: ognuna ha 1 o 2 commit che non sono in `main`, quindi il
   contenuto non è dimostrabilmente già rilasciato e chiuderle butterebbe
   lavoro. L'unica obsoleta per costruzione è la #37, che voleva portare tutte
   le edge AI su OpenRouter mentre oggi `claudeProxy` chiama Claude diretto di
   proposito. Le altre tre sono una decisione di contenuto, non di igiene.
6. ✅ **Fatto il 07/12/2026** — scheda del repository compilata (descrizione,
   sito, dieci argomenti) e Projects disattivato.

---

## Blocco C — Indipendenza tecnologica ✅ fatto il 07/12/2026

Residui di Lovable nel software: erano quattro, non due, e **uno solo era di
produzione**.

1. ✅ `src/pages/Prezzi.tsx:260` dichiarava a Google, nel JSON-LD del prodotto,
   un'immagine servita da un bucket R2 di preview Lovable: non un'immagine
   decorativa, l'immagine del prodotto nei risultati di ricerca. Ora punta a
   `og/eic-prezzi.png`, nostra e già su Cloudflare. **Il piano diceva anche
   `Home.tsx`: su `origin/main` quel riferimento era già stato tolto**, era la
   cartella di lavoro a essere indietro su quel file.
2. ✅ `docs/SETUP.md` dichiarava «Progetto Lovable Cloud attivo» **e** mandava il
   webhook ElevenLabs al project ref Supabase dismesso `guqgszwelffntrgtsycm`
   invece di `rsbrguhkodgnqfomrevo`: due informazioni false in un documento che
   il perito legge. Corretti anche i segreti, che oggi passano dal Vault.
3. ✅ `package.json` si chiamava `vite_react_shadcn_ts`, versione `0.0.0`, cioè
   il nome del template di partenza. Ora `edilizia-in-cloud@2026.1.0`, coerente
   col `softwareVersion` dei dati strutturati, con il nome allineato anche in
   `bun.lock` — senza quello `bun install --frozen-lockfile` si fermerebbe su
   nove job del CI.
4. ✅ Un commento in `PublicChatbotSettings.tsx` diceva «Lovable deploy»: è
   Cloudflare Pages.

Da **non** toccare, perché sono provenienza o servono ancora: i due commenti che
documentano il preflight CORS dell'epoca delle anteprime, la regex di
`20280915300000_traffico_sito_solo_sito.sql` che esclude i domini di anteprima
dal conteggio del traffico, i ~40 prompt storici in `archive/` e `docs/`.

**Prova di indipendenza** — ed è questa che vale, non l'assenza della parola
«Lovable». Eseguita, non descritta: clone in una cartella vuota,
`bun install --frozen-lockfile` (1.239 copie in 4,4 s), build completata
(12.235 moduli, 1 m 06 s, `dist/` di 534 MB e 6.596 file). Tutto in
`INSTALLATION.md`.

Trovato provandola, e corretto nel documento: **il requisito di memoria reale
non è 8 GB.** Il guardiano della build (`scripts/build-memory/bundle.mjs`) ferma
tutto a 8.192 MiB — lo stesso tetto del builder di Cloudflare, messo lì perché
un problema di memoria si veda in locale e non a rilascio fatto — e la build
locale lo ha superato (8.372 MiB), fermandosi da sé. Con
`BUILD_MAX_RSS_MB=14336` va a termine senza fatica.

---

## Blocco D — Documentazione per il perito ✅ fatto il 07/12/2026

`README.md` e `ARCHITECTURE.md` esistevano già. Scritti:

- `INSTALLATION.md` — l'installazione **eseguita davvero**: 1.239 pacchetti in
  4,4 s, 12.235 moduli, build in 1 m 06 s, `dist/` di 534 MB. È la prova di
  indipendenza operativa.
- `DEPLOYMENT.md` — Cloudflare Pages, il job delle edge function con la trappola
  di `shared/`, le migrazioni, Capacitor, il ritorno indietro.
- `SECURITY.md` — segreti nel Vault, RLS, permessi per colonna, funzioni chiuse
  ad `anon`, i sette guardiani, backup e ripristino.
- `THIRD_PARTY_NOTICES.md` + `docs/sbom.json` — generati da
  `scripts/genera-sbom.mjs` leggendo `node_modules`: 1.239 componenti, nessuna
  licenza virale obbligatoria, nove casi guardati uno per uno.
- `docs/integrazioni-esterne.md` — ventidue servizi, due indispensabili.
- `docs/provenienza-del-codice.md` — strumenti, date, autori, cosa resta di
  Lovable e perché, con i comandi per verificare ogni affermazione.

Fatto poi nel Blocco F: le dipendenze non npm aggiunte all'SBOM (46 componenti:
moduli remoti Deno, Gradle, Swift PM, font, vendor) e le quattro licenze non
dichiarate chiuse, una per una.

---

## Blocco E — Visibilità e trasferimento

### Misurato il 07/12/2026: rendere privato il repository costa circa 1.400 $ al mese

Su un repository **pubblico** GitHub Actions è gratis e illimitato. Su uno
**privato** si paga a minuto, con 2.000 minuti al mese inclusi nel piano Free.
Il CI di questo progetto consuma molto più di così:

| Misura | Valore |
|---|---:|
| Minuti di job per esecuzione completa del CI (media su 15 esecuzioni) | **87** |
| Esecuzioni di `ci.yml` negli ultimi 30 giorni | **2.130** |
| Minuti al mese | **~185.000** |
| Inclusi nel piano Free | 2.000 |
| Eccedenza a 0,008 $/minuto (Linux) | **~1.460 $/mese** |

Una singola esecuzione completa sono 21 job e 103 minuti: nove installazioni a
lockfile bloccato, i gruppi di test critici, la ricostruzione offline del
database. È un CI che vale quel che costa — è il motivo per cui i guasti si
vedono prima della produzione — ma a repository privato quel costo diventa
visibile in fattura.

**Quindi «rendere privato» non è un interruttore: è una scelta fra tre.**

1. **Pagare.** ~1.400–1.500 $/mese di eccedenza Actions, da mettere a bilancio.
   Nessun lavoro tecnico.
2. **Runner proprio — preparato il 07/12/2026, vedi `docs/runner-self-hosted.md`.**
   Un runner self-hosted non consuma minuti GitHub nemmeno sui repository
   privati: si paga la macchina e la corrente. Preparato e provato: VM Ubuntu
   24.04 con Docker sul Mac (8 core, 12 GB), `scripts/runner/prepara-runner.sh`,
   e l'interruttore nei workflow già in posa — `runs-on: ${{ vars.EIC_RUNNER || … }}`
   su 22 job dei 27, così il passaggio è una variabile di repository e non un
   commit. Misurato sul giro del 07/12: 121 minuti fatturabili per esecuzione,
   di cui circa 100 spostabili; restano su GitHub cinque job per un motivo
   scritto (parità byte dei PDF, build che pretende più di 8 GB, deploy, e i due
   job Blender, che esiste solo per x86_64). Due condizioni non negoziabili: il
   runner si registra **solo dopo** che il repository è privato — su uno pubblico
   chiunque può far girare codice sulla macchina di casa aprendo una PR da un
   fork — e se il Mac è spento il CI non parte.
3. **Ridurre il CI.** 2.130 esecuzioni in un mese sono circa 70 al giorno: molte
   sono push ravvicinati sullo stesso ramo. Con la cancellazione automatica
   delle esecuzioni superate e i gruppi pesanti solo sulla PR (non a ogni push),
   il conto scende molto — ma si perde la rete di sicurezza su ogni push.

La scelta è di chi paga. Finché non è fatta, **il repository resta pubblico** e
questa è l'unica voce aperta del Blocco E: la strada 2 è pronta da accendere, non
accesa.

Verificato intanto che nulla dipende dall'accesso pubblico: zero fork, zero
osservatori, nessun riferimento a `raw.githubusercontent` di questo repository
nel codice (i soli presenti puntano ai font di Google), GitHub Pages non in uso.
Il passaggio a privato non rompe nessuna funzione dell'applicazione.

### Trasferimento alla S.r.l., quando si fa

Nell'ordine, in una finestra in cui un rilascio mancato non fa danno:

1. Creare l'**organizzazione GitHub intestata alla società** — serve il nome
   esatto dell'ente e un indirizzo di fatturazione; è anche l'occasione per
   scegliere il piano, che determina i minuti Actions inclusi.
2. Trasferire `edilizia-in-cloud` all'organizzazione. GitHub mantiene i
   reindirizzamenti dai vecchi URL, ma **non** le autorizzazioni delle app.
3. Riautorizzare **Cloudflare Pages** sul nuovo proprietario e verificare che un
   push su `main` pubblichi ancora: è il punto che si rompe più facilmente.
4. Rifare il collegamento **Supabase** (controllo delle migrazioni sulle PR).
5. Ricreare il **ruleset** di protezione di `main`: le protezioni non seguono il
   trasferimento in modo affidabile. Senza un controllo obbligatorio, l'unione
   automatica non si accende e le PR passano senza rete.
6. Aggiornare l'URL del repository nei documenti (`README.md`,
   `INSTALLATION.md`, questo piano) e nei remote locali delle macchine di
   sviluppo.

Da sapere: il trasferimento di un repository fra account **non si annulla** con
un clic, e i commit restano attribuiti agli stessi autori. Nessun dato si perde,
ma si rifà la configurazione: per questo sta dopo i blocchi che non toccano
niente.

Nota: nessun segreto in `HEAD` (zero JWT, zero chiavi `sk-`), e l'unico `.env`
mai committato — 06/02/2026, dal bot — conteneva solo chiavi pubbliche Supabase.
Quindi il repository pubblico non ha prodotto una fuga di credenziali. Resta il
fatto che il sorgente è stato leggibile da tutti, e la perizia deve poterlo dire
al passato.

---

## Blocco F — La versione depositata

Fatto il 07/12/2026 tutto ciò che non dipende dalla titolarità (Blocco A) né
dalla visibilità (Blocco E). Il tag e la consegna sono l'ultimo gesto e restano
da dare; il pacchetto si costruisce con un comando, già provato.

### Quello che è chiuso

**La distinta è completa.** `node scripts/genera-sbom.mjs` ora censisce anche
ciò che npm non vede — moduli remoti Deno delle edge function, librerie native
Android e iOS, font, codice di terzi copiato nel repository: **46 componenti non
npm** accanto ai 1.239 npm, tutti in `docs/sbom.json` con l'origine scritta.
Dettaglio e licenze in `THIRD_PARTY_NOTICES.md`.

**Le licenze non dichiarate sono scese da quattro a una**, e quella che resta è
spiegata: `leaflet.heat` è BSD-2-Clause e i due `png-js` sono MIT (lette nei
loro file `LICENSE`); `buffers@0.1.1` non ha licenza da nessuna parte — né
manifesto, né file, né README, e il repository di origine non risponde più — ma
**non viene distribuita**: arriva per tre livelli di transitività da `exceljs` e
il bundle compilato non la contiene (verificato: `exceljs` in 37 pezzi di
`dist/`, `unzipper` e `buffers` in zero).

**I font sono tutti coperti.** Il censimento pretende la licenza accanto a ogni
font e ha trovato i due Inter scoperti: aggiunto `public/fonts/Inter-OFL.txt`
dal progetto ufficiale. Da ora un font nuovo senza licenza, o un import remoto
nuovo non in tabella, **fanno fallire** la generazione della distinta invece di
finire nel deposito senza licenza.

**Il pacchetto si costruisce da sé:** `bash scripts/deposito/prepara-deposito.sh`
produce archivio, manifesto e scheda. Provato sul commit di questo ramo:

| | |
|---|---|
| File nel manifesto | **27.501**, uno per riga col proprio SHA-256 |
| Archivio | 512 MB (`public/` 398, `src/` 199, `docs/` 100, `supabase/` 84 — sono le immagini e i font, non il codice) |
| Hash | SHA-256 dell'archivio e del manifesto, scritti nella scheda `DEPOSITO.md` |

L'archivio lo fa `git archive`, cioè **contiene solo i file versionati**: niente
`node_modules`, niente `dist`, niente `.env`, e niente di ciò che sta nella
cartella di lavoro senza essere nel repository — compresi i due `.xlsx` di
appuntamenti nella radice, che per costruzione non possono entrarci. Prima di
impacchettare lo script cerca segreti fra i file versionati (JWT, chiavi `sk-`,
chiavi private) e **si ferma** se ne trova; elenca anche i fogli di dati
versionati, che al 07/12 sono tutti materiali pubblici (i modelli scaricabili
del sito e i CSV di revisione delle traduzioni), nessun dato di cliente.

### Quello che manca, e da chi dipende

1. **Il tag immutabile** sul commit scelto: `git tag -a deposito-<versione>`, con
   lo SHA registrato. Si dà quando il contenuto è quello definitivo, cioè dopo A.
2. **La versione dichiarata.** Oggi il `package.json` dice `2026.1.0`, coerente
   con `softwareVersion: "2026.1"` dei dati strutturati. Va **fissata d'accordo
   con la perizia** e non toccata più fino al deposito.
3. **La licenza** (`LICENSE`): manca ancora, e la scrive il Blocco A. La scheda
   del deposito la elenca già fra i documenti allegati.
4. **La consegna** avviene sul repository nello stato finale: se il Blocco E lo
   porta nell'organizzazione della società, il pacchetto si rifà **dopo** il
   trasferimento, perché cambiano gli URL dentro i documenti.

---

## Ordine e tempi

| Blocco | Stato al 07/12/2026 | Che cosa manca |
|---|---|---|
| A — titolarità | **aperto** | è carta, non codice: dichiarazione delle **quattordici identità Git** (l'elenco pronto è in `docs/provenienza-del-codice.md`), licenza proprietaria, elenco dei moduli da confermare col consulente |
| B — pulizia GitHub | **quasi chiuso** | fatti rami, tag, scheda, revoca Lovable. Restano i 99 rami da decidere e le 4 PR vecchie |
| C — indipendenza | ✅ **chiuso** | — |
| D — documentazione | ✅ **chiuso** | dipendenze non npm aggiunte all'SBOM nel Blocco F |
| E — privato e trasferimento | **fermo su una decisione** | quale delle tre strade per i minuti Actions (la 2, il runner proprio, è pronta da accendere); poi organizzazione e trasferimento |
| F — release depositata | **pronto, meno tre cose** | distinta, pacchetto, hash e controlli fatti e provati. Restano il tag, la versione concordata con la perizia e il file `LICENSE`, che arriva da A |

A è l'unico blocco che non dipende da nessuno e non è ancora partito: è anche
quello che decide i tempi, perché il deposito non si fa senza la titolarità
scritta. E è l'unico momento tecnicamente delicato, perché toccare l'URL del
repository significa rifare Cloudflare e Supabase.

Fuori dal piano, da rimandare a dopo il conferimento: la rimozione di dipendenze
npm, import e codice morto. Su 11.855 file in `src/` e 8.033 in `supabase/`, con
pagine lazy-loaded, plugin Vite propri, `patches/` e bundle precompilati,
l'analisi statica sbaglia — e per depositare il software non serve.
