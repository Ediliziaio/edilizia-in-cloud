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

## Cosa stiamo conferendo (numeri da mettere in perizia)

| | |
|---|---|
| Commit | 16.298, dal 18/02/2026 |
| File versionati | 25.754 |
| Frontend | 11.855 file sotto `src/` |
| Backend | 8.033 file sotto `supabase/` (edge function Deno + migrazioni SQL) |
| Documentazione tecnica | 564 file in `docs/`, più `README.md`, `ARCHITECTURE.md`, `CLAUDE.md` |
| Collaudo automatico | 4 workflow GitHub Actions, suite `test:critical` con ~40 gruppi |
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
   autore terzo.** GitHub mostra cinque contributori, ma i commit umani sono
   tutti della stessa persona, riconosciuta su due account diversi perché i
   commit portano due email: `venditaedile` (3.492 commit) è l'account legato a
   `f.andriciuc@overthemol.com` e `Ediliziaio` (348) quello legato a
   `info@edilizia.io`. Gli altri tre sono strumenti:
   `lovable-dev[bot]` (6.345, fino al 15/03/2026), `claude` (252), `codex` (98).
   Quindi non serve nessuna cessione di diritti: serve una dichiarazione che i
   due account e le due email appartengono allo stesso autore — il fatto che
   `venditaedile` sia un account nato per un altro progetto non cambia nulla
   sulla titolarità, ma va spiegato, perché il perito vede due nomi.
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

Resta per il Blocco F: aggiungere all'SBOM le dipendenze non npm (Deno delle
edge, Gradle e CocoaPods dei progetti nativi, font) e chiudere le quattro
licenze non dichiarate nei manifesti.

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
2. **Runner proprio.** Un self-hosted runner (il Mac mini di sviluppo, o una
   macchina dedicata) non consuma minuti GitHub nemmeno su repository privati:
   si paga la macchina e la corrente. Richiede di registrare il runner, mettere
   `runs-on: self-hosted` nei workflow e accettare che il CI dipenda da una
   macchina accesa. **È la strada che rende il privato praticamente gratuito**, e
   ha senso anche per la velocità, dato che la cache resta locale.
3. **Ridurre il CI.** 2.130 esecuzioni in un mese sono circa 70 al giorno: molte
   sono push ravvicinati sullo stesso ramo. Con la cancellazione automatica
   delle esecuzioni superate e i gruppi pesanti solo sulla PR (non a ogni push),
   il conto scende molto — ma si perde la rete di sicurezza su ogni push.

La scelta è di chi paga. Finché non è fatta, **il repository resta pubblico** e
questa è l'unica voce aperta del Blocco E.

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

Solo quando i blocchi precedenti sono chiusi:

1. Un tag immutabile sul commit scelto, con lo SHA registrato.
2. Manifest di tutti i file con hash SHA-256, più l'hash dell'archivio.
3. Archivio del codice **senza** `node_modules`, `dist`, `.env`, e senza dati
   personali: attenzione ai due `.xlsx` di appuntamenti nella radice della
   cartella di lavoro — non sono versionati, ma ci sono, e non devono finire
   nell'archivio.
4. Inventario licenze e report delle dipendenze esterne (dal Blocco D).
5. La procedura di installazione autonoma, già provata.
6. La versione dichiarata deve coincidere con quella della perizia: si fissa una
   volta e non si tocca più fino al deposito.

---

## Ordine e tempi

| Blocco | Stato al 07/12/2026 | Che cosa manca |
|---|---|---|
| A — titolarità | **aperto** | è carta, non codice: dichiarazione dei due account, licenza proprietaria, elenco dei moduli da confermare col consulente |
| B — pulizia GitHub | **quasi chiuso** | fatti rami, tag, scheda, revoca Lovable. Restano i 99 rami da decidere e le 4 PR vecchie |
| C — indipendenza | ✅ **chiuso** | — |
| D — documentazione | ✅ **chiuso** | all'SBOM vanno aggiunte le dipendenze non npm (Blocco F) |
| E — privato e trasferimento | **fermo su una decisione** | quale delle tre strade per i minuti Actions; poi organizzazione e trasferimento |
| F — release depositata | **da fare** | dipende da A ed E |

A è l'unico blocco che non dipende da nessuno e non è ancora partito: è anche
quello che decide i tempi, perché il deposito non si fa senza la titolarità
scritta. E è l'unico momento tecnicamente delicato, perché toccare l'URL del
repository significa rifare Cloudflare e Supabase.

Fuori dal piano, da rimandare a dopo il conferimento: la rimozione di dipendenze
npm, import e codice morto. Su 11.855 file in `src/` e 8.033 in `supabase/`, con
pagine lazy-loaded, plugin Vite propri, `patches/` e bundle precompilati,
l'analisi statica sbaglia — e per depositare il software non serve.
