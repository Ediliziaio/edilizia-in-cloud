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

**Totale lordo** ≈ 3.98 milioni di righe. **Al netto** di dizionari e tipi
generati: **≈ 3.23 milioni**, di cui ~527.000 di collaudo automatico — che è
lavoro d'autore e va contato, ma dichiarato a parte.
Dipendenze dichiarate: 117 di produzione, 32 di sviluppo.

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

1. **Disinstallare la GitHub App di Lovable** (Settings → Integrations →
   Applications). Webhook e deploy key sono già a zero: questa è l'ultima
   connessione residua. Da fare a mano, non è leggibile via API.
2. ✅ **Fatto il 07/12/2026** — **cancellati 214 rami su 328**: 147 già dentro `origin/main`, 67 con ogni
   commit già presente in main per patch-id (effetto dei rilasci a squash).
   Verifica obbligatoria ramo per ramo con `git cherry origin/main <ramo>`:
   zero righe `+` o non si cancella. I `backup-*` sono solo locali e non
   c'entrano.
3. **Decidere i 112 rami con contenuto davvero fuori da main**, 24 fermi da più
   di 30 giorni. I grossi: `codex/permessi-completi-20261203` (114 commit fuori),
   `claude/iva-liquidazione-completa-20261130` (29),
   `integrazione-acquisti-30-11` (20),
   `codex/arcore-commercial-financial-compat-20261202` (17).
4. **Cancellare i 139 tag `verify-*`**, scarti dei collaudi automatici,
   conservando i 12 veri (`v1.1.0`–`v1.9.0`, `pre-p2-sprint`,
   `pre-admin-restructure`, `gare-demo-2-collaudo-macos-20261124`).
5. **Chiudere o rilasciare le 4 PR vecchie** (#37 del 10/09, #86 del 28/10,
   #87 del 02/11, #149 del 19/11); le altre otto sono di questi giorni.
6. ✅ **Fatto il 07/12/2026** — scheda del repository compilata (descrizione,
   sito, dieci argomenti) e Projects disattivato.

---

## Blocco C — Indipendenza tecnologica, dimostrata e non dichiarata

Due soli residui veri di Lovable nel software, più l'identità del pacchetto.

1. `src/pages/Home.tsx:135` e `src/pages/Prezzi.tsx:260` caricano un'immagine da
   un CDN di preview Lovable (`…lovable.app-…png` su bucket R2): va scaricata in
   `public/` e il percorso sostituito. È l'unica dipendenza di runtime.
2. `docs/SETUP.md` dichiara ancora «Progetto Lovable Cloud attivo»: falso, e lo
   legge il perito. Da riscrivere con la configurazione reale (Supabase +
   Cloudflare Pages).
3. **`package.json` si chiama ancora `vite_react_shadcn_ts`, versione `0.0.0`**:
   è il nome del template di partenza di Lovable. Va messo `edilizia-in-cloud`
   con la versione che si deposita. È la traccia più visibile che resta, e non
   ha alcun effetto tecnico.

Da **non** toccare, perché sono provenienza o servono ancora: i 3 commenti nel
codice, la regex di `20280915300000_traffico_sito_solo_sito.sql` che esclude i
domini di preview dal conteggio del traffico, i ~40 prompt storici in `archive/`
e `docs/`.

**Prova di indipendenza** (è questa che vale, non l'assenza della parola
«Lovable»): clonare il repository in una cartella vuota, installare le
dipendenze, costruire e avviare, con i soli segreti presi da `.env.example`.
Il risultato — comando per comando, con l'esito — diventa `INSTALLATION.md`.
Qui va messo in conto che la build è impegnativa (`vite build` gira con 8 GB di
heap e una fase di prerender): va registrato il requisito, non aggirato.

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

## Blocco E — Visibilità e trasferimento (quando il resto è pronto)

Nell'ordine: repository privato → organizzazione della S.r.l. → trasferimento
del repository → rifare i collegamenti di Cloudflare Pages e Supabase, che
seguono l'URL e vanno riautorizzati. Il trasferimento rompe i riferimenti
esistenti: va fatto in una finestra in cui un deploy mancato non fa danno, e
subito dopo si verifica che un push su `main` pubblichi ancora.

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

| Blocco | Dipende da | Rischio tecnico |
|---|---|---|
| A — titolarità | nulla, parte subito in parallelo | nessuno |
| B — pulizia GitHub | nulla | nessuno sul codice |
| C — indipendenza | B (app disinstallata) | basso, diff di poche righe |
| D — documentazione | C (la prova di build) | nessuno |
| E — privato e trasferimento | A (chi è il proprietario) | medio: si rifanno i deploy |
| F — release depositata | tutti | nessuno |

A e B si possono fare in parallelo: il primo è carta, il secondo è GitHub. C e D
sono un ramo solo, piccolo e verificabile. E è l'unico momento delicato, perché
toccare l'URL del repository significa rifare Cloudflare e Supabase.

Fuori dal piano, da rimandare a dopo il conferimento: la rimozione di dipendenze
npm, import e codice morto. Su 11.855 file in `src/` e 8.033 in `supabase/`, con
pagine lazy-loaded, plugin Vite propri, `patches/` e bundle precompilati,
l'analisi statica sbaglia — e per depositare il software non serve.
