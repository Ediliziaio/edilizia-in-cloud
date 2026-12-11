# Mod. 349 — foglio da trascrivere

Questo non è il modulo: il modulo lo scarichi dal sito SIAE (pagina «Pubblico
Registro Software») e lo compili a mano o a video. Questo foglio ha **il valore
di ogni campo, già deciso**, così la trascrizione è una copiatura e non una
serie di piccole decisioni prese col modulo davanti.

Le etichette qui sotto sono quelle lette dalla pagina SIAE il 07/12/2026 e dal
regolamento (DPCM 244/94, art. 5). **Il modulo vero può raggruppare o chiamare
diversamente un campo:** quando lo apri, confronta, e se un campo non torna
fermati invece di adattare a occhio.

Fra ⟨…⟩ c'è quello che devi mettere tu, e solo perché non deve stare in un
repository.

---

## 1. Richiedente (chi chiede la registrazione)

| Campo | Valore |
|---|---|
| Persona fisica / giuridica | **persona fisica** |
| Cognome e nome | **ANDRICIUC FLORIN OVIDIU** — esattamente come sulla carta d'identità |
| Codice fiscale | **NDRFRN97D10Z129M** |
| Luogo e data di nascita | ⟨trascrivi dalla carta d'identità⟩ |
| Residenza | ⟨trascrivi dalla carta d'identità⟩ |
| Recapito per le comunicazioni | Via 1° Maggio 7F, 20097 San Donato Milanese (MI) |
| Email | info@ediliziaincloud.com |
| Telefono | ⟨se il modulo lo chiede⟩ |
| In qualità di | **autore e titolare dei diritti di utilizzazione economica** |

**Il nome, lettera per lettera, dal documento.** La SIAE confronta il modulo con
il documento allegato: una differenza diventa una richiesta di integrazione, e
l'integrazione corre contro i 60 giorni che fanno decadere la domanda. Nel
repository, nelle email e sul blog compare «Florin Andriciuc» senza «Ovidiu»:
sul modulo va la forma completa del documento. L'equivalenza fra le due forme è
dichiarata al punto 5 della bozza A di `dichiarazione-titolarita.md`.

## 2. Autori del programma

| Campo | Valore |
|---|---|
| Autore | **Andriciuc Florin Ovidiu** — unico autore |
| Altri autori | **nessuno** |
| Documento d'identità allegato per ogni autore | sì: è lo stesso del richiedente |

«Unico autore» regge alla prova tecnica, e questo conta più di come suona: la
cronologia del repository attribuisce 9.950 revisioni a una sola identità col
nome del documento (lo fa il file `.mailmap`, vedi
`../provenienza-del-codice.md`). Le identità generate dalle macchine e gli
strumenti di generazione assistita del codice sono dichiarati nelle bozze A e B
di `dichiarazione-titolarita.md`: non si omettono, si spiegano.

## 3. Il programma

| Campo | Valore |
|---|---|
| Titolo | **Edilizia in Cloud** |
| Versione | **2026.1.0** |
| Tipo di opera | programma per elaboratore |
| Linguaggi di programmazione | **TypeScript** (interfaccia React e funzioni server Deno), **SQL / PL-pgSQL** (database PostgreSQL); in misura minore JavaScript, Python, Swift, Java |
| Sistema / ambiente | applicazione web in cloud, multi-azienda; app mobili iOS e Android |
| Luogo di pubblicazione | ⟨Italia, oppure il comune se il modulo lo chiede⟩ |
| **Data di pubblicazione** | **24/04/2026** |
| Cosa si deposita | **codice sorgente** completo, su DVD-R |

**Sulla data di pubblicazione non improvvisare.** La SIAE registra programmi
«già pubblicati». Il 24/04/2026 è il giorno in cui il programma è stato messo a
disposizione della prima azienda **terza**. Il 26/03/2026, che è quando il
sistema di produzione è stato acceso, **non va bene**: le due aziende create
quel giorno sono tue, e un software disponibile soltanto al suo autore non è
pubblicato. La prima fattura incassata (15/07/2026) è la conferma a titolo
oneroso e la si può citare accanto. Il ragionamento completo è in
`deposito-siae.md`, § 0.

## 4. Descrizione identificativa — pronta da incollare

Il modulo ha poco spazio: questa versione è tagliata per starci.

> Applicazione gestionale in cloud per imprese edili, multi-azienda,
> accessibile da browser e da app mobili iOS e Android. Copre il ciclo completo
> del lavoro edile: acquisizione e gestione dei clienti, computi metrici e
> preventivi, contratti, gestione della commessa di cantiere con fasi, SAL e
> varianti, rapportini di campo in undici lingue, magazzino e DDT, ordini ai
> fornitori, fatturazione elettronica italiana verso lo SdI, contabilità,
> tesoreria e controllo di gestione, personale e sicurezza, più assistenti
> basati su intelligenza artificiale per preventivazione, lettura dei documenti
> e comunicazione coi clienti. Architettura: interfaccia React/TypeScript,
> database PostgreSQL con regole di accesso per riga, 535 funzioni di backend
> serverless in Deno. Alla versione depositata: 27.673 file, 6.821 migrazioni
> del database (circa 607.600 righe di SQL).

I numeri sono misurati sul pacchetto, e **cambiano a ogni commit**: prima di
trascriverli, rileggili da `DEPOSITO.md`, che è il file generato insieme
all'archivio che masterizzi. Se il modulo e il disco dicono numeri diversi, è
il modulo a essere sbagliato.

La descrizione lunga, se il perito o il notaio la chiedono, è in
`descrizione-funzionale-e-architettura.md`.

## 5. Dichiarazioni e firma

| Campo | Valore |
|---|---|
| Titolarità dei diritti | dichiari di essere autore e titolare dei diritti di utilizzazione economica |
| Assenza di vincoli | nessun pegno, nessuna licenza esclusiva concessa a terzi, nessun contenzioso in corso (bozza firmabile nel documento 01 del fascicolo) |
| Firma | **in originale**, di tuo pugno |
| Luogo e data | ⟨luogo⟩, ⟨data della spedizione⟩ |

## 6. Nella busta

| | Fatto |
|---|---|
| Mod. 349 compilato e **firmato** | ☐ |
| Fotocopia del documento d'identità in corso di validità | ☐ |
| Ricevuta del bonifico di **126,62 €** | ☐ |
| **DVD-R** (non riscrivibile) col pacchetto — vedi `distinta-masterizzazione.md` | ☐ |

Spedizione con **raccomandata A/R** (conserva la ricevuta: è la prova della data
di presentazione) a:

> SIAE — Direzione Generale, Membership
> Viale della Letteratura 30
> 00144 Roma

Bonifico: SIAE, Intesa Sanpaolo, IBAN `IT82T0306905245100000006338`, BIC
`BCITITMM`. Causale: **cognome, nome e codice fiscale del depositante + titolo
del software**.

## 7. Le tre cose che fanno tornare indietro una pratica

1. **Il supporto riscrivibile.** DVD-R o CD-R. Un RW è motivo di rifiuto.
2. **Titolo e firma sul disco**, col pennarello indelebile, sul lato stampato.
   Sembra una formalità da altro secolo, ed è quella che si dimentica.
3. **I 60 giorni.** Se la pratica è incompleta la SIAE scrive; se non la
   completi entro 60 giorni dalla presentazione la domanda decade **e l'importo
   versato resta trattenuto**. Busta completa la prima volta, e una casella
   email che guardi.

## 8. Dopo

A registrazione avvenuta arriva per email un'attestazione coi dati dichiarati,
la data e il numero progressivo: quel numero va nei documenti 01 e 02 del
fascicolo, al posto della riga «registrazione in corso».

Dopo l'atto di conferimento serve il **Mod. 346** (117,66 €) per trascrivere il
passaggio dei diritti alla società: è lo strumento previsto per gli atti che
trasferiscono i diritti di utilizzazione economica di programmi già registrati,
e si fa con copia dell'atto registrato all'Agenzia delle Entrate.
