# La lista del commercialista, punto per punto

Che cosa ha chiesto, che cosa esiste già, che cosa manca e **chi lo fa**.
Aggiornato al 07/12/2026. Gli allegati tecnici sono in `docs/perizia/`.

**Una regola per questo fascicolo:** finché il repository è pubblico, qui dentro
vanno solo i dati che possono stare in pubblico. Ricavi, nomi di clienti e
importi incassati restano fuori, in un file consegnato a mano. Vale anche per il
futuro: se il repository diventa privato (Blocco E del piano) la regola si
allenta, ma non prima.

## Prima di tutto: non è un brevetto

Il software, in Italia e in Europa, **non si brevetta** — l'art. 52 della
Convenzione sul brevetto europeo esclude i programmi per elaboratore «in quanto
tali», e il gestionale rientra in pieno in quell'esclusione. Si tutela col
**diritto d'autore**, che nasce da sé al momento della creazione: la
registrazione nel Registro pubblico speciale per i programmi per elaboratore
tenuto dalla SIAE **non crea** il diritto, dà una **prova pubblica con data
certa** di chi era l'autore e di cosa c'era dentro a quella data. È esattamente
quello che serve a un conferimento: non il brevetto, la prova.

Il commercialista lo sa e per questo chiede «registrazione SIAE o deposito con
data certa». La differenza fra le due strade:

| | SIAE, Registro pubblico speciale | Deposito con data certa via PEC |
|---|---|---|
| Che cos'è | registrazione pubblica, consultabile da terzi | autocertificazione: ti mandi il pacchetto con l'hash e la marca temporale della PEC fa la data |
| Tempi | settimane | lo stesso giorno |
| Costo | tariffa SIAE, da verificare sul sito | quasi nulla |
| In perizia | è la prova che il perito preferisce, perché è un registro terzo | regge, ma è una tua dichiarazione datata |

La pagina ufficiale da cui prendere modulistica, formati accettati e tariffe
aggiornate è il **Pubblico Registro Software** della SIAE
(`siae.it` → Cosa facciamo → Altri servizi): le tariffe e i formati cambiano, e
qui non li riporto per non scrivere un numero sbagliato.

**La cosa da fare bene, qualunque strada scegli:** ciò che depositi deve essere
*esattamente* la versione della perizia, identificata dallo stesso commit e
dagli stessi hash. Il pacchetto si costruisce con un comando
(`bash scripts/deposito/prepara-deposito.sh`): archivio, manifesto SHA-256 di
tutti i 27.501 file, e scheda con l'hash dell'archivio. Depositare «una copia
della cartella» e poi perizia una versione diversa è l'errore che rende inutile
il deposito.

---

## Punto 1 — Titolarità e diritti

| Richiesta | Stato | Chi |
|---|---|---|
| Prova della paternità (SIAE o PEC) | **da fare**: il pacchetto è pronto, la scelta della strada è tua | tu, col commercialista |
| Contratti con sviluppatori esterni | **non serve**: verificato, nessun autore terzo | — |
| Elenco componenti di terzi e licenze | ✅ **fatto** | fatto |
| Dichiarazione: libero da pegni, licenze esclusive, contenziosi | **bozza pronta** | tu firmi, il legale controlla |
| Titolarità dell'output degli strumenti AI | ✅ **fatto**: clausole verificate e piani commerciali accertati, `docs/perizia/titolarita-output-strumenti-ai.md` | restano i tre PDF delle condizioni e le fatture dei due abbonamenti |
| Il nome sui documenti: **Andriciuc Florin Ovidiu** | ✅ **nessuna discrepanza**: il cognome della cronologia Git è quello del documento; negli strumenti manca solo il secondo nome, dichiarato al punto 5 della bozza A | sul Mod. 349 va la forma completa |
| L'opera è della persona, non di un'azienda (art. 12-bis) | **dichiarazione pronta** (bozza A, punto 6): identità canonica portata sull'email personale | serve la liberatoria di Over the Mol, se è una società |
| Un solo autore nella cronologia Git | ✅ **fatto** il 07/12/2026: file `.mailmap`, 18 identità → 5, 9.950 revisioni sotto il tuo nome | fatto |
| Marchi e domini collegati | **da completare** | solo tu |

**Quello che è già pronto.** L'elenco dei componenti di terzi è completo e
verificato: `THIRD_PARTY_NOTICES.md` in forma leggibile, `docs/sbom.json` in
formato CycloneDX 1.5 (standard, un perito lo riconosce), 1.239 componenti npm
più 46 non npm. La risposta alla domanda che il commercialista ha messo fra
parentesi — «alcune, come la GPL, possono limitare la cedibilità» — è
**misurata e negativa: nessun componente obbliga ad aprire il codice**, e
quindi nulla limita la cedibilità. I quattro casi che citano la GPL la offrono
in alternativa a una licenza permissiva. L'unico obbligo vero è una libreria
LGPL per le foto degli iPhone, usata come modulo separato, che è la forma che la
licenza prevede.

**Sistemato il 07/12/2026: la cronologia dice un autore solo.** La cronologia Git
conteneva **diciotto identità di autore, non due**: quattro sono strumenti, quattordici
sei tu (due email vere più dodici che Git si è inventato dal nome delle macchine
quando `user.email` non era impostato, fra cui «Florin Ai», che sembra un'altra
persona e non lo è). Un perito lancia `git shortlog -sne` e le vede tutte.

Adesso ne vede **cinque**, e 9.950 revisioni sotto un nome solo: il repository ha
un file `.mailmap` alla radice che dichiara la corrispondenza. **Non riscrive la
storia** — i commit restano intatti, hash e date compresi — e la controprova
resta a un comando di distanza, perché una storia riscritta il giorno prima del
deposito non proverebbe più niente. Gli strumenti restano distinti di proposito.
La dichiarazione deve comunque elencare tutte e quattordici le identità:
l'elenco, coi commit di ognuna e il prima/dopo, è in
`docs/provenienza-del-codice.md`.

**Bozze pronte** in `docs/perizia/dichiarazione-titolarita.md`: paternità e
titolarità (A), uso degli strumenti AI (B), assenza di vincoli (C), componenti
di terzi (D), marchi e domini (E). Sono bozze col contenuto tecnico già giusto;
la forma giuridica la mette il legale.

**Le domande a cui solo tu puoi rispondere**, e servono prima della perizia:

1. Il **marchio** «Edilizia in Cloud» è registrato, depositato o solo usato di
   fatto? Se è registrato è un bene a sé e si conferisce a parte.
2. I **domini** (`ediliziaincloud.com` con una decina di sottodomini,
   `ediliziaincloud.it`, `edilizia.io`) sono intestati a te? Passano alla
   società? Il conferimento del software **non li porta con sé** se non sono
   nominati nell'atto.
3. Gli **account sviluppatore** Apple e Google, e i ventidue servizi esterni:
   intestati a chi, pagati da chi? Si aggiunge l'account GitHub `venditaedile`,
   registrato su `f.andriciuc@overthemol.com`, con cui sono stati fatti 3.493
   commit.
3-bis. **La visura storica della società cessata** il cui indirizzo di posta
   compare in 3.493 revisioni. Serve la data di cessazione e il tuo ruolo:
   se la società era già cessata al 6 febbraio 2026 la visura da sola chiude la
   questione; se è cessata dopo, serve anche una liberatoria (o, se non c'è più
   nessuno che possa firmarla, la visura di cancellazione fa lo stesso lavoro).
   Perché conta: l'art. 12-bis della legge sul diritto d'autore assegna al
   datore di lavoro i diritti sul software scritto dal dipendente nelle proprie
   mansioni, ed è l'unica obiezione strutturale possibile alla titolarità. Il
   censimento tecnico di dove quell'indirizzo è attaccato, e il piano per
   staccarlo, sono in `docs/distacco-overthemol.md`.
3-ter. ✅ **Risposto il 07/12/2026: le fatture le emette il titolare in proprio**,
   persona fisica con partita IVA forfettaria; Domus Group non ha mai fatturato il
   servizio. Non c'è nessuna società in mezzo fra l'autore e il mercato. Resta da
   firmare la dichiarazione di Domus Group, in bozza in
   `docs/perizia/dichiarazione-domus-group.md`, e la clausola che attribuiva il
   software alla società è stata corretta lo stesso giorno (art. 19.1-bis dei
   Termini). La domanda era questa:
   I Termini di servizio
   (art. 1.1), la pagina Prezzi e le email di sollecito dicono tutti che il
   servizio è fornito e fatturato da **Domus Group S.r.l.**, che nelle pagine
   legali è anche titolare del trattamento. Il titolare dice di non aver mai
   fatturato con Domus: le due cose non possono essere entrambe vere, e la
   risposta decide se quei riferimenti si correggono o si confermano. In ogni
   caso serve una **dichiarazione di Domus Group** che non ha commissionato,
   acquistato né finanziato lo sviluppo e non ne ha acquisito diritti: una
   società che risulta fornire il software è, nella forma, la stessa obiezione
   dell'art. 12-bis. Il censimento è in `docs/riferimenti-domus-group.md`.
4. Ci sono **finanziamenti pubblici, contributi o crediti d'imposta** sul
   software? Cambiano il quadro e vanno dichiarati.
5. I tre clienti con **piano negoziato** hanno un contratto firmato? Se sì sono
   allegati che valgono, perché provano il prezzo di mercato.
6. ✅ **Risposto il 07/12/2026**: Claude e Codex sono stati usati con
   abbonamenti **commerciali per imprese** (piano massimo di Claude Code, piano
   business di Codex). Si applicano i contratti d'impresa, i più favorevoli.
   Resta da recuperare una cosa sola: le **fatture dei due abbonamenti**, che
   datano i piani e provano quali condizioni erano in vigore.

---

## Punto 2 — Documentazione tecnica

| Richiesta | Stato | Dove |
|---|---|---|
| Descrizione funzionale e architettura | ✅ **fatto** | `docs/perizia/descrizione-funzionale-e-architettura.md` (per il perito), `ARCHITECTURE.md` (516 righe) e `README.md` (per chi ci lavora) |
| Versione attuale e stato di sviluppo | ✅ **fatto** | `2026.1.0`; stato misurato in `docs/perizia/sforzo-di-sviluppo.md` |
| Roadmap | **manca** | la scrivi tu: 12–24 mesi, poche righe per modulo |
| Codice sorgente o attestazione che esiste ed è completo | ✅ **fatto e dimostrabile** | archivio + manifesto SHA-256 + `INSTALLATION.md` provato |
| Manuali, test, ambienti di installazione | ✅ **in gran parte** | `INSTALLATION.md`, `DEPLOYMENT.md`, `SECURITY.md`, 548.139 righe di test in 4.926 file (misurate su `origin/main` al commit `161d058c1`) |

Questo punto è **il più forte del fascicolo**, e vale la pena dirlo al
commercialista: non c'è solo il codice, c'è la prova che si installa da zero.
`INSTALLATION.md` non è una procedura scritta a memoria: è stata **eseguita** il
07/12/2026 in una copia pulita del repository, con i tempi misurati (1.239
pacchetti in 4,4 secondi, build completata in 1 minuto e 6 secondi, 12.235
moduli). Per un perito «il sorgente è completo» passa dall'essere una
dichiarazione all'essere un fatto verificabile: clona, installa, compila.

Quello che manca è solo la **roadmap**, e la deve scrivere chi decide il
prodotto. Non serve un documento lungo: per ogni modulo, cosa c'è oggi e cosa è
previsto entro 12 e 24 mesi. Serve al perito per il metodo reddituale, e a te
per dire che il bene conferito ha una vita davanti.

Un manuale utente in senso stretto non c'è (la documentazione è tecnica, 791
file in `docs/`): per la perizia non è un problema, basta dirlo.

---

## Punto 3 — Costi sostenuti (metodo del costo di riproduzione)

| Richiesta | Stato | Chi |
|---|---|---|
| Ore o giornate di lavoro, con il costo orario | **base misurata pronta**; la tariffa la decidete voi | `docs/perizia/sforzo-di-sviluppo.md` |
| Fatture di fornitori, consulenze, hardware, licenze, cloud | **da raccogliere** | solo tu |

**La parte misurata.** Dalla cronologia Git, verificabile riga per riga:
16.647 revisioni, **278 giornate di lavoro** su 305 giorni di calendario (il 91%
dei giorni), dal 6 febbraio al 7 dicembre 2026; somma delle finestre di lavoro
giornaliere **3.460 ore**, media 12,4 ore per giornata attiva, 220 giornate con
finestra oltre le otto ore. Dimensione: 4,44 milioni di righe lorde, **3,06
milioni** scorporando test, dizionari delle traduzioni e il file generato dal
database — lo scorporo è scritto, perché un perito attento lo chiederebbe e
meglio arrivarci prima.

**Che cos'è e cosa non è quel 3.460.** È l'arco fra il primo e l'ultimo commit
di ogni giornata: comprende le pause, e non comprende il lavoro prima del primo
commit. Non è un registro presenze e non va presentato come tale. È però una
misura verificabile, ed è molto più solida di una stima a memoria.

**Le fatture da scaricare, una per fornitore.** Serve a te una cartella, e
questo è l'elenco di dove guardare — sono i servizi che il software usa o ha
usato, ricavati da `docs/integrazioni-esterne.md`:

- **Strumenti di sviluppo**: Lovable (abbonamento di febbraio–marzo 2026),
  OpenAI/Codex, Anthropic/Claude, GitHub.
- **Infrastruttura**: Supabase (database e backend), Cloudflare (hosting e CDN).
- **AI a consumo**: OpenRouter, ElevenLabs.
- **Posta**: Resend, Elastic Email, SendGrid, Brevo, Mailgun — anche se oggi ne
  usi uno solo, le fatture passate sono costo.
- **Pagamenti e fisco**: Stripe (commissioni), provider SDI per la fatturazione
  elettronica.
- **Altro**: Telnyx (telefonia), HERE (mappe), PostHog e Sentry, account
  sviluppatore Apple e Google, registrar dei domini.
- **Hardware**: i Mac usati per lo sviluppo (la cronologia Git ne mostra almeno
  quattro: due Mac mini, un MacBook Air, un Mac), più monitor e accessori.
- **Consulenze**: commercialista, legale, eventuali grafici o copywriter.

Ordine pratico: una cartella per fornitore, dentro le fatture del 2026 in PDF, e
un foglio con una riga per fornitore e il totale annuo. Il perito somma quello.

---

## Punto 4 — Dati economici e di mercato

| Richiesta | Stato | Chi |
|---|---|---|
| Business plan e previsione ricavi | **manca** | tu |
| Contratti firmati, listino, pipeline | **listino e stato degli abbonamenti misurati**, in un file **fuori dal repository** (vedi nota); contratti e pipeline li hai tu | — |
| Analisi della concorrenza | **materiale già prodotto** | da impaginare |
| Royalty rate di settore | lo porta il perito | — |

**Questi numeri non stanno qui dentro, e per un motivo.** Il listino completo,
il numero di aziende per piano, lo stato reale degli abbonamenti pagati e
l'incassato dall'inizio sono misurati e pronti, ma **in un file tenuto fuori dal
repository**: questo repository è pubblico, e tre dei piani portano nel nome
quello del cliente per cui sono stati fatti. Ricavi e nomi di clienti non si
pubblicano. Il file sta nella cartella di lavoro della sessione e va passato
direttamente al commercialista.

Quello che si può dire qui senza pubblicare niente: il listino regge (undici
piani attivi, con una fascia alta e pacchetti più piccoli), le aziende sul
sistema sono alcune decine, **ma la quota di abbonamenti davvero pagati è
piccola** e l'incassato dall'inizio della fatturazione SaaS è dell'ordine di
qualche centinaio di euro. Il resto sono piani assegnati a mano: prove, omaggi,
uso interno.

Non è un difetto del software: è lo stato commerciale di un prodotto appena
uscito. Ma ha una conseguenza sul metodo, e conviene dirla subito al
commercialista: **il metodo reddituale e il royalty relief partono dai ricavi, e
su cifre così non reggono**. Il metodo solido per questo conferimento è **il
costo di riproduzione**, e per quello i numeri sono tutti pronti e forti. Il
business plan serve comunque — il perito lo chiede — ma come prospettiva, non
come base del valore.

Se ci sono incassi **fuori Stripe** (bonifici, fatture emesse a mano ai clienti
con piani negoziati), quelli li sai solo tu e vanno aggiunti: il perito
confronterà con la contabilità, e la differenza è la prima domanda che farà.

---

## Punto 5 — Documenti societari

Nulla di tecnico: dati anagrafici, codice fiscale, visura. Li prepara il
commercialista. Due cose che però riguardano il repository e si scoprono tardi:

1. **Il repository è intestato a un account personale**, non a un'organizzazione
   della società. Al conferimento va trasferito, e il trasferimento rompe i
   collegamenti con Cloudflare e Supabase, che vanno rifatti: la procedura
   ordinata è nel Blocco E di `docs/piano-conferimento-siae.md`.
2. **Il repository è pubblico.** Non è un ostacolo giuridico — il diritto
   d'autore non si perde pubblicando — ma un perito lo nota e il conferente
   normalmente non vuole il sorgente del bene conferito leggibile da chiunque.
   Renderlo privato ha un costo misurato (i minuti di integrazione continua) e
   tre strade possibili, una delle quali è già pronta: stesso documento,
   Blocco E, più `docs/runner-self-hosted.md`.

---

## L'ordine in cui farei le cose

1. **Rispondi alle cinque domande del punto 1** (marchio, domini, account,
   contributi, contratti): bloccano la dichiarazione di titolarità e non
   dipendono da nessuno.
2. **Firma le dichiarazioni** (bozze pronte), fatte controllare dal legale.
3. **Scegli la strada della prova**: SIAE o PEC. Se vuoi la SIAE, parti subito,
   perché ha tempi suoi; il deposito PEC lo puoi fare oggi come ponte.
4. **Fissa la versione** d'accordo col perito e **costruisci il pacchetto**
   (un comando); il tag Git si mette su quel commit e non si tocca più.
5. **Raccogli le fatture** dei fornitori: è la parte più noiosa e la più pagante,
   perché entra diretta nel valore col metodo del costo.
6. **Scrivi roadmap e business plan**: due documenti brevi, ma li puoi scrivere
   solo tu.
7. **Decidi su pubblico/privato e sul trasferimento** del repository: va fatto
   prima della consegna finale, perché cambia gli URL dentro i documenti.

I passi 1, 5 e 6 sono i soli che nessuno può fare al posto tuo. Tutto il resto è
pronto o si fa con un comando.
