# Deposito alla SIAE — procedura, dati da dichiarare, trappole

Letto dal sito SIAE il **07/12/2026**, pagina «Pubblico Registro Software»
(`siae.it` → Cosa facciamo → Altri servizi). Importi, moduli e indirizzo sono
quelli pubblicati in quella data: **prima di spedire vanno riverificati**, perché
cambiano senza avviso. Il registro è tenuto dalla SIAE ai sensi dell'art. 6 del
D.Lgs. 518/1992 e dell'art. 7 del DPCM 244/94.

## 0. Prima di tutto: il requisito che potrebbe fermare tutto, e che abbiamo

La SIAE registra programmi **«già pubblicati»**. Non è un dettaglio: un software
mai uscito dal computer dell'autore non si registra. Edilizia in Cloud è
pubblicato, e la data si dimostra con i dati del sistema di produzione:

| Evento | Data | Come si prova |
|---|---|---|
| Sistema di produzione in funzione, con le aziende dell'autore (l'amministrazione della piattaforma e quella dimostrativa) | **26/03/2026** | `select min(created_at) from companies` |
| **Prima azienda terza che usa il software** | **24/04/2026** | prima azienda cliente creata, con 498 utenti |
| Prima cessione a titolo oneroso (prima fattura pagata) | **15/07/2026** | prima fattura di abbonamento incassata |
| Sito pubblico in linea su `ediliziaincloud.com` | ⟨data: la sai tu, o si ricava dal registrar⟩ | — |

**Nel Mod. 349 va dichiarato il 24 aprile 2026**, e la prima stesura di questa
guida sbagliava: diceva 26/03/2026, che è il giorno in cui il sistema di
produzione è stato acceso — ma le due aziende create quel giorno sono **le tue**
(«Platform Admin CRM» e l'azienda dimostrativa), verificato il 07/12/2026 sul
database. Mettere quella data vuol dire dichiarare come «pubblicazione» il
momento in cui il software era disponibile soltanto al suo autore, che è
esattamente ciò che la SIAE non considera pubblicazione.

Il 24 aprile 2026 è il giorno in cui il programma è stato messo a disposizione
di un **soggetto terzo**: è la data difendibile, è successiva di un mese, e non
cambia nulla di sostanziale nella pratica. La prima fattura (15/07/2026) resta
la conferma a titolo oneroso, e la si può citare accanto.

## 1. La decisione da prendere prima di compilare: chi è il richiedente

Il modulo accetta richiedente **persona fisica o giuridica**. Le due strade non
sono equivalenti:

| | Registri tu, persona fisica | Registra la S.r.l. |
|---|---|---|
| Quando si può fare | **adesso** | solo dopo la costituzione |
| Coerenza con la perizia | piena: sei tu l'autore e il conferente | la società dichiara di essere titolare di un bene che non le è ancora stato conferito |
| Dopo il conferimento | serve la **trascrizione dell'atto** (Mod. 346, 117,66 €) per annotare il passaggio dei diritti | niente |
| Costo totale | 126,62 + 117,66 = **244,28 €** | 126,62 € |

**La strada giusta è la prima**, e i 117,66 € in più sono il prezzo della
correttezza: la perizia di conferimento serve a dire che *tu* conferisci alla
società un bene *tuo*. Registrare direttamente a nome della società rovescia
l'ordine e crea una domanda a cui non c'è una buona risposta. In più sblocca
subito: la registrazione non aspetta il notaio.

La trascrizione dell'atto di conferimento (Mod. 346) è esattamente lo strumento
previsto per «gli atti che trasferiscono in tutto o in parte i diritti di
utilizzazione economica di programmi già registrati»: si fa **dopo** l'atto, con
copia dell'atto registrato all'Agenzia delle Entrate.

## 2. Che cosa va nella busta

| | |
|---|---|
| **Mod. 349** | dichiarazione di registrazione, compilata e firmata |
| **Documento d'identità** | in corso di validità, del richiedente **e di ogni autore** (qui sono la stessa persona) |
| **Ricevuta del versamento** | copia del bonifico |
| **Il supporto** | **CD o DVD non riscrivibile** (CD-R / DVD-R, **non** RW) con un esemplare del programma |

Sul supporto, prima di chiudere la busta: **il titolo del programma scritto sul
frontespizio e la firma del richiedente con pennarello indelebile**. Sembra una
formalità da altro secolo, ed è la cosa che fa tornare indietro una pratica.

Se depositasse la società servirebbero anche documenti e codice fiscale del
legale rappresentante e la visura camerale: con la strada del punto 1 non
servono.

## 3. Che cosa masterizzare

La SIAE accetta **«il codice sorgente o l'applicativo, oppure entrambi»**. Per un
conferimento si deposita il **sorgente**: è il bene che si conferisce, ed è ciò
che il perito ha esaminato.

Il pacchetto lo costruisce un comando, e non va assemblato a mano:

```bash
bash scripts/deposito/prepara-deposito.sh
```

Nella cartella `deposito/` escono tre file, e sul disco vanno tutti e tre:

| File | Che cos'è |
|---|---|
| `edilizia-in-cloud-<versione>-<commit>.tar.gz` | il sorgente completo, solo file versionati (~512 MB: ci sta su un DVD-R, al limite su un CD-R da 700 MB) |
| `MANIFEST-SHA256.txt` | una riga per ogni file versionato, con il suo SHA-256 |
| `DEPOSITO.md` | la scheda: versione, commit, hash dell'archivio e del manifesto, come si verifica |

**La regola da non sbagliare:** quello che masterizzi, quello che il perito
esamina e quello che l'atto di conferimento descrive devono essere **lo stesso
commit e gli stessi hash**. Il manifesto serve proprio a questo: fra due anni, da
quel disco, si dimostra file per file che il contenuto è quello e non è stato
toccato. Depositare «una copia della cartella di lavoro» e periziare un'altra
versione rende il deposito inutile — e la cartella di lavoro contiene anche
roba che non deve uscire (file `.env`, `node_modules`, i fogli di appuntamenti
nella radice): `git archive`, che è quello che usa lo script, **non li prende
per costruzione**.

Masterizza due copie identiche: una va alla SIAE e non torna, una la tieni tu.

## 3-bis. Prima di produrre il pacchetto: la PR va unita

Il pacchetto si produce da un commit di `main`, e il 07/12/2026 una prova sul
commit `f5c037335` ha mostrato che **su `main` non c'è ancora nessuno dei
documenti che accompagnano il deposito**: `LICENSE`, `THIRD_PARTY_NOTICES.md`,
`docs/sbom.json`, `docs/provenienza-del-codice.md`, `INSTALLATION.md`,
`SECURITY.md`, `DEPLOYMENT.md`, `docs/integrazioni-esterne.md`. Sono tutti sul
ramo della PR #317, non ancora unita.

Depositare adesso vorrebbe dire consegnare il software **senza** la distinta
delle licenze, senza la storia degli autori e senza la dichiarazione di
titolarità: cioè senza le carte che rispondono alle domande del perito.

Quindi l'ordine è: **PR #317 unita → pacchetto prodotto da `main` → tag**. Lo
script lo controlla da sé e lo scrive nella scheda: se un documento manca lo
elenca fra gli assenti invece di dichiararlo presente.

La prova del 07/12/2026 ha anche misurato il pacchetto: **512 MB**, 27.519 file.
Ci sta su un CD-R da 700 MB, ma **si usa un DVD-R**: più margine, e i 512 MB
sono quasi tutti immagini di riferimento dei render, che crescono.

## 4. I dati da scrivere nel Mod. 349

Precompilati con quello che è misurato; fra ⟨…⟩ quello che devi mettere tu.

| Campo | Valore |
|---|---|
| Richiedente | **Andriciuc Florin Ovidiu**, persona fisica — ⟨dati anagrafici, CF, residenza⟩ |
| Autori effettivi del software | **Andriciuc Florin Ovidiu** (unico autore) |
| Titolo del programma | **Edilizia in Cloud** ⟨decidi se aggiungere la versione: «Edilizia in Cloud 2026.1»⟩ |
| Luogo e data di pubblicazione | ⟨luogo⟩, **24/04/2026** (prima messa a disposizione a un soggetto terzo; vedi § 0) |
| Linguaggio di programmazione | **TypeScript** (frontend React e backend Deno), **SQL / PL-pgSQL** (database PostgreSQL); in misura minore JavaScript, Python, Swift, Java |
| Descrizione identificativa | vedi il testo qui sotto |

Due avvertenze su questi due campi, perché un errore qui costa il deposito.

- **Il nome va scritto esattamente come sta sul documento d'identità:
  «Andriciuc Florin Ovidiu».** La SIAE confronta il modulo col documento
  allegato, e una differenza è un'integrazione da chiedere, coi 60 giorni di
  decadenza del § 7. Attenzione al **secondo nome**: nel repository, nelle
  email, nel profilo GitHub e nelle firme del blog compare «Florin Andriciuc»,
  senza «Ovidiu». Sul modulo va la forma completa del documento. L'equivalenza
  fra le due è dichiarata al punto 5 della bozza A di
  `dichiarazione-titolarita.md`. **Prima di scrivere: carta d'identità alla
  mano, lettera per lettera.**
- **«Unico autore» è una affermazione verificabile, e adesso regge anche alla
  prova tecnica.** La cronologia del repository attribuisce 9.950 revisioni a
  una sola identità, col nome del documento (il file `.mailmap`, vedi
  `../provenienza-del-codice.md`); le identità generate dalle macchine e gli
  strumenti di generazione del codice sono dichiarati nelle bozze A e B di
  `dichiarazione-titolarita.md`. Un perito o un funzionario che guardasse la
  cronologia troverebbe quello che il modulo dichiara.

**Descrizione identificativa, pronta da incollare** (una versione breve, perché
il modulo ha poco spazio):

> Applicazione gestionale in cloud per imprese edili, multi-azienda, accessibile
> da browser e da app mobili iOS e Android. Copre il ciclo completo del lavoro
> edile: acquisizione e gestione dei clienti, computi metrici e preventivi,
> contratti, gestione della commessa di cantiere con fasi, SAL e varianti,
> rapportini di campo in undici lingue, magazzino e DDT, ordini ai fornitori,
> fatturazione elettronica italiana verso lo SdI, contabilità, tesoreria e
> controllo di gestione, personale e sicurezza, più assistenti basati su
> intelligenza artificiale per preventivazione, lettura dei documenti e
> comunicazione coi clienti. Architettura: interfaccia React/TypeScript,
> database PostgreSQL con regole di accesso per riga, 533 funzioni di backend
> serverless in Deno. Alla versione depositata: 27.976 file, 6.847 migrazioni
> del database (circa 610.700 righe di SQL).

I numeri cambiano a ogni commit: **la copia da trascrivere, coi numeri riletti
dal pacchetto, è in `mod-349-compilato.md`, § 4**, che è anche l'unico posto
dove tenerli aggiornati. Se questo documento e quello dicono numeri diversi,
vale quello.

La descrizione lunga, se il perito o il notaio la chiedono, è in
`docs/perizia/descrizione-funzionale-e-architettura.md`.

## 5. Pagamento

| | |
|---|---|
| Importo | **126,62 €** per ciascun programma |
| Modo | bonifico a SIAE, Intesa Sanpaolo — IBAN `IT82T0306905245100000006338`, BIC `BCITITMM` |
| Causale | nome, cognome (o denominazione) e codice fiscale (o partita IVA) del depositante **e titolo del software** |

Un programma solo: non va depositato un modulo per volta. «Edilizia in Cloud» è
un'opera unica, e così va descritta.

## 6. Dove si spedisce

Raccomandata A/R o corriere a:

> SIAE — Direzione Generale, Membership
> Viale della Letteratura 30
> 00144 Roma

La pagina **non indica una PEC** per il deposito e non parla di sportello né di
caricamento online: si spedisce. Conserva la ricevuta della raccomandata, perché
è la prova della data di presentazione.

## 7. Le trappole, in ordine di pericolosità

1. **I 60 giorni.** Se la pratica è incompleta la SIAE contatta l'interessato, ma
   **se non si completa entro 60 giorni dalla presentazione la domanda decade e
   l'importo versato resta trattenuto** come spese di istruttoria. Quindi: busta
   completa la prima volta, e una casella email che guardi.
2. **Il supporto riscrivibile.** CD-R o DVD-R. Un RW è motivo di rifiuto.
3. **Titolo e firma sul disco**, col pennarello. Si dimentica sempre.
4. **Nuove versioni.** La pagina **non dice nulla** su rinnovi o aggiornamenti
   per le versioni successive: il deposito fotografa *quella* versione. Se dopo
   il conferimento serve dare data certa a una versione nuova, o si deposita di
   nuovo (altri 126,62 €) o si usa il deposito con PEC, che costa quasi nulla.
   **Per la perizia conta solo la versione conferita.**
5. **Tempi non dichiarati.** La pagina non indica quanto ci mette la
   registrazione: dice solo che a registrazione avvenuta arriva per email
   un'attestazione con i dati dichiarati, la data e il numero progressivo.
   Quindi **parti presto**: se il conferimento ha una data, la registrazione non
   si comanda.
6. **Pubblicità del registro.** La pagina non dice esplicitamente chi può
   consultarlo: parla di visure, duplicati e ricerche di registrazioni che il
   titolare può chiedere (visura semplice 18,99 €, copia certificata 28,07 €).
   Non dare per scontato che sia tutto segreto né che sia tutto pubblico: se
   conta, chiedi alla SIAE.

## 8. Il ponte, da fare oggi: deposito con data certa via PEC

Finché la pratica SIAE è in viaggio, la data certa te la dai subito: **una PEC
dal tuo indirizzo al tuo indirizzo** (in copia al consulente, se vuoi), con
dentro **gli hash** e non il mezzo giga di archivio. La marca temporale della
PEC fa la data; gli hash fanno il contenuto.

Testo definitivo, coi valori del pacchetto depositato. Da copiare così.

```
Oggetto: Deposito con data certa — Edilizia in Cloud 2026.1.0
```

```
Il sottoscritto Andriciuc Florin Ovidiu, codice fiscale NDRFRN97D10Z129M,
partita IVA 02010390439, dichiara di essere autore del programma per
elaboratore "Edilizia in Cloud", versione 2026.1.0, identificato dal commit Git
0d3b7051bf7d68957c08d69e3070cca32c6168f1 e dalle seguenti impronte
informatiche:

  archivio   edilizia-in-cloud-2026.1.0-0d3b7051b.tar.gz
             27.976 file
             SHA-256 db991ff60700601583eaabb289848746eca1f73f39d791e373eb9abadc3cf5cd

  manifesto  MANIFEST-SHA256.txt (un file per riga, con la sua impronta)
             SHA-256 2d99e47c134970c05cc39238d3c765b9f2b5b0068ee42c186b522d05a7b98768

Il contenuto corrispondente a tali impronte è conservato dal sottoscritto su
supporto ottico non riscrivibile, in duplice copia, e costituisce l'opera di
cui si chiede la registrazione presso il Registro pubblico speciale per i
programmi per elaboratore.

Andriciuc Florin Ovidiu
```

**Allega `MANIFEST-SHA256.txt`** (3,4 MB: sta in qualunque limite di PEC). Così
il messaggio non porta solo l'impronta complessiva, ma le impronte dei singoli
27.976 file: da quella PEC si dimostra l'integrità anche di **un solo file**,
senza esibire l'archivio.

**Quello che devi conservare non è il messaggio inviato: sono le due ricevute**
che il gestore ti rimanda, la *ricevuta di accettazione* e la *ricevuta di
avvenuta consegna*. Sono loro a portare la marca temporale, e sono loro la
prova. Salvale come file `.eml` fuori dalla casella, insieme al disco.

Non sostituisce la SIAE: è la rete di sicurezza mentre la registrazione
cammina. Se non hai una PEC attiva, l'alternativa equivalente è una **marca
temporale** su un file di testo con lo stesso contenuto, acquistata da un
certificatore accreditato: costa pochi euro e produce lo stesso effetto di data
certa.

## 8-bis. Fatto il 09/12/2026: la versione depositata esiste

| | |
|---|---|
| Versione | **2026.1.0** |
| Commit | `0d3b7051bf7d68957c08d69e3070cca32c6168f1`, etichetta `deposito-2026.1.0` |
| File versionati | **27.976** |
| Archivio | `edilizia-in-cloud-2026.1.0-0d3b7051b.tar.gz` — 513 MB |
| SHA-256 dell'archivio | `db991ff60700601583eaabb289848746eca1f73f39d791e373eb9abadc3cf5cd` |
| SHA-256 del manifesto | `2d99e47c134970c05cc39238d3c765b9f2b5b0068ee42c186b522d05a7b98768` |

Prodotto da `main` dopo l'unione delle due richieste di modifica, con tutti e
nove i documenti di accompagnamento dentro l'archivio e nessun segreto fra i
file versionati. Build e prove su quel commit: `prove-sul-commit-depositato.md`.

**Questi sono i numeri che vanno sul Mod. 349, nella PEC e nelle
dichiarazioni.** Se un documento ne riporta altri, è quel documento a essere
vecchio.

## 8-ter. Fatto il 10/12/2026 alle 17:01: la data certa c'è

PEC spedita e consegnata. Dati di certificazione del gestore (Postel S.p.A.),
dal file `daticert.xml` dentro la ricevuta:

| | |
|---|---|
| Oggetto | Deposito con data certa — Edilizia in Cloud 2026.1.0 |
| Mittente e destinatario | la casella PEC del titolare (invio a sé stesso) |
| Accettazione | **10/12/2026 17:01:01** (zona +0100) |
| Avvenuta consegna | **10/12/2026 17:01:02** (zona +0100) |
| Identificativo | `F4F33FC1.0005F925.60AFC308.01F2ABB8.posta-certificata@postecertifica.it` |
| Tipo di ricevuta | **completa** (contiene il messaggio originale e l'allegato) |
| Errori | nessuno |

Verificato sul contenuto delle ricevute, non sulla parola del gestore:

- nel corpo del messaggio ci sono **entrambe** le impronte (`db991ff6…`
  dell'archivio, `2d99e47c…` del manifesto) e il commit per intero;
- l'allegato `MANIFEST-SHA256.txt` arrivato dentro la ricevuta ha impronta
  `2d99e47c…`, **identica a quella dichiarata nel corpo**: l'allegato è quel
  file, non una versione ritoccata;
- l'allegato contiene **27.976 righe**, una per file versionato.

La ricevuta è di tipo *completa*: porta dentro di sé il messaggio e l'allegato.
Vale da sola, senza bisogno della casella da cui è partita.

**Dove stanno.** `Deposito EIC 2026.1.0/ricevute-pec/` sul Desktop del
titolare, accanto ai tre file del pacchetto, insieme ai due DVD. Non vanno
lasciate solo nella casella PEC: il giorno che quella casella si chiude, il suo
contenuto se ne va.

Da qui in avanti l'opera ha una data opponibile ai terzi, indipendente dai tempi
della SIAE.

## 8-bis. Fatto il 09/12/2026: la versione depositata esiste

| | |
|---|---|
| Versione | **2026.1.0** |
| Commit | `0d3b7051bf7d68957c08d69e3070cca32c6168f1`, etichetta `deposito-2026.1.0` |
| File versionati | **27.976** |
| Archivio | `edilizia-in-cloud-2026.1.0-0d3b7051b.tar.gz` — 513 MB |
| SHA-256 dell'archivio | `db991ff60700601583eaabb289848746eca1f73f39d791e373eb9abadc3cf5cd` |
| SHA-256 del manifesto | `2d99e47c134970c05cc39238d3c765b9f2b5b0068ee42c186b522d05a7b98768` |

Prodotto da `main` dopo l'unione delle due richieste di modifica, con tutti e
nove i documenti di accompagnamento dentro l'archivio e nessun segreto fra i
file versionati. Build e prove su quel commit: `prove-sul-commit-depositato.md`.

**Questi sono i numeri che vanno sul Mod. 349, nella PEC e nelle
dichiarazioni.** Se un documento ne riporta altri, è quel documento a essere
vecchio.

## 9. La lista, in ordine

1. Lancia `bash scripts/deposito/prepara-deposito.sh` → tre file e gli hash.
2. Manda la PEC con gli hash (punto 8). Fatto: hai la data certa da oggi.
3. Fissa **la versione** d'accordo col perito, e metti il tag Git sul commit:
   `git tag -a deposito-<versione> <sha>` — il comando esatto è in `DEPOSITO.md`.
4. Masterizza due DVD-R identici coi tre file. Titolo e firma col pennarello.
5. Compila il Mod. 349 coi dati del punto 4 di questo documento.
6. Bonifico di 126,62 € con la causale giusta, e stampa la ricevuta.
7. Busta: Mod. 349 + documento d'identità + ricevuta + DVD. Raccomandata A/R.
8. Tieni d'occhio l'email per 60 giorni.
9. Dopo il conferimento: Mod. 346 per trascrivere l'atto (117,66 €).

I passi 1, 3 e l'elenco dei dati del passo 5 sono già pronti o si fanno con un
comando. Il resto è busta e pennarello.
