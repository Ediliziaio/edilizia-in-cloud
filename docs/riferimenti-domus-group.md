# Domus Group S.r.l. nei documenti pubblici — censimento del 07/12/2026

Il titolare ha segnalato che sul sito «c'è un riferimento a Domus Group, un'altra
società, messa per immagine», aggiungendo che **nulla è stato acquistato dalla
Domus e che non ha mai fatturato con la Domus**.

Il censimento dice qualcosa di più grande di un riferimento: **Domus Group S.r.l.
è l'identità legale dell'intero prodotto**, non una menzione di contorno. Questo
documento elenca dove, e cosa comporta per il deposito e per il conferimento.

## 1. Cosa dicono i documenti pubblici adesso

Dati societari ripetuti identici in tutte le pagine legali:

| | |
|---|---|
| Ragione sociale | Domus Group S.r.l. |
| Sede legale | Via Aurelio Saffi 29, 20123 Milano (MI) |
| C.F. e P.IVA | 13132010961 |
| Registro Imprese | Milano Monza Brianza Lodi, n. 13132010961 |
| Capitale sociale | € 20.000,00 i.v. |
| PEC | domusgroupsrl@legalmail.it |
| Codice destinatario SDI | USAL8PV |
| Telefono | +39 350 178 0908 |

E il ruolo che si attribuisce:

| Documento | Cosa dichiara Domus Group |
|---|---|
| `src/pages/TerminiServizio.tsx` art. 1.1 | **fornisce** il software-as-a-service «Edilizia in Cloud» al Cliente. È il contratto che i clienti accettano |
| `src/pages/PrivacyPolicy.tsx` §2 | **Titolare del trattamento** di tutti i dati degli utenti |
| `src/pages/CookiePolicy.tsx` §2 | Titolare del trattamento dei dati raccolti con i cookie |
| `src/pages/DPA.tsx` | **Responsabile del trattamento** ex art. 28 GDPR verso i clienti |
| `src/pages/DataDeletion.tsx` | Titolare a cui si chiede la cancellazione |
| `src/pages/CondizioniUtilizzoSito.tsx` §1 | il Sito «è di proprietà ed è pubblicato da» Domus Group |
| `src/pages/AvvisoLegale.tsx` | informazioni societarie e **diritti d'autore** |
| `src/pages/Prezzi.tsx` | `seller` nei dati strutturati; «le fatture vengono emesse da Domus Group S.r.l.» |
| `src/pages/DiventaPartner.tsx` | i partner fatturano **a** Domus Group |
| `index.html`, `src/pages/Home.tsx`, `src/pages/ChiSiamo.tsx`, `src/app/ai-edilizia/page.tsx` | `legalName` / `vatID` dell'`Organization` nei dati strutturati letti da Google |

Fuori dalle pagine: **23 file** sotto `src/`, `public/` e `index.html`; i **sei PDF
legali** già pubblicati in `public/legal/`; il piè di pagina dei documenti generati
(`DocumentoEdilePDF`, `roiSimulatorPdf`, `exportOfferPdf`, `preventivoRenderer.mjs`,
`bgn-genera-pdf/_render.mjs`); le email di sollecito (`process-dunning`), la ricarica
automatica (`auto-topup-trigger`) e quattro migrazioni di testi di piattaforma.

## 1-bis. La frase che contava: Termini art. 19.1

Dopo il primo censimento è emerso il punto vero, che non era nelle pagine
privacy. I **Termini di servizio** — il contratto che i clienti accettano,
pubblicato anche come PDF — all'art. 19.1 dicevano:

> «Il Servizio, la Piattaforma, **il software, il codice sorgente**, le
> interfacce, i marchi […] sono di esclusiva titolarità della Società o dei suoi
> licenzianti»

e «la Società», all'art. 1.1, è Domus Group S.r.l. Nello stesso repository il
file `LICENSE` dice `Copyright (c) 2026 Andriciuc Florin Ovidiu`: **due
affermazioni opposte su chi possiede il software**, nello stesso albero di file.

La clausola non ha trasferito nulla — i diritti si trasferiscono solo con atto
scritto fra autore e acquirente (art. 110 l. 633/1941), e un contratto fra la
Società e i suoi clienti non è quell'atto. Ma è una dichiarazione scritta di una
società, in un documento pubblico, che il software è di sua esclusiva titolarità:
in sede di valutazione di un conferimento si usa come ammissione.

**Corretta il 07/12/2026.** L'art. 19.1 resta sulla protezione (il Servizio è
protetto dal diritto d'autore), e un nuovo **art. 19.1-bis** dice il vero: il
programma e il codice sorgente sono di titolarità esclusiva del loro autore,
Andriciuc Florin Ovidiu, che ha concesso alla Società una licenza non esclusiva
per l'erogazione del Servizio. L'art. 19.2 — nessun diritto passa al Cliente —
non è stato toccato. Il PDF pubblicato è stato rigenerato dalla pagina.

Nessun'altra pagina rivendica il software: `AvvisoLegale` e
`CondizioniUtilizzoSito` parlano di marchi e di contenuti del Sito, che sono
davvero della Società.

## 2. Perché conta per il deposito

Il deposito SIAE riguarda la **paternità**: chi ha scritto il programma. Che una
società lo commercializzi non toglie la paternità a chi l'ha scritto, e nessuno di
questi documenti dice che il software è di proprietà di Domus Group.

Ma il perito e il notaio del conferimento leggeranno il sito, e lì trovano che una
S.r.l. **fornisce** quel software con un contratto, ne è titolare del trattamento e
ne emette le fatture. È la stessa obiezione, nella forma, dell'art. 12-bis: *se la
società sfrutta il programma, il programma è un bene della società?* Va chiusa
prima, non in sede di perizia, perché un bene che risulta già di una S.r.l. non si
conferisce in un'altra.

Si chiude in un modo solo, e non è un find-and-replace: una **dichiarazione di Domus
Group** (il titolare ne è il legale rappresentante) che la società non ha
commissionato, acquistato né finanziato lo sviluppo del programma, non ne ha mai
acquisito diritti, e lo ha utilizzato in forza di una licenza non esclusiva del
suo autore. Allegata al deposito e alla perizia.

## 3. Il punto che non torna, e che decide il resto

I Termini e la pagina Prezzi dicono che **le fatture ai clienti le emette Domus
Group**; le email di sollecito escono «da Domus Group»; i partner fatturano a Domus
Group. Il titolare dice di non aver mai fatturato con Domus.

Le due cose non possono essere entrambe vere, e la differenza cambia tutto:

- **Se le fatture le ha emesse davvero un'altra entità**, allora i documenti
  pubblici indicano il fornitore sbagliato e il titolare del trattamento sbagliato.
  Non è un problema d'immagine: è un contratto e un'informativa privacy inesatti
  verso i clienti, e va corretto a prescindere dal deposito.
- **Se le fatture le ha emesse Domus Group**, i documenti sono corretti e serve la
  dichiarazione del §2, più il chiarimento in perizia che il flusso di ricavi che
  attesta il valore è stato incassato da una società diversa dal conferente.

**Risposto dal titolare il 07/12/2026: le fatture le emette lui in proprio**,
persona fisica con partita IVA in regime forfettario. Domus Group non ha mai
fatturato il servizio.

Quindi i documenti pubblici indicano il soggetto sbagliato: fornitore sbagliato
nei Termini, titolare del trattamento sbagliato nelle pagine privacy. Va corretto
a prescindere dal deposito, perché un'informativa che nomina un titolare che non
tratta quei dati è inesatta verso i clienti.

Il rovescio buono: se chi fornisce e fattura è la stessa persona che ha scritto il
programma, **non c'è nessuna società in mezzo**. Cade l'obiezione del §2 nella sua
sostanza, e resta solo da metterla per iscritto (la dichiarazione è in
`perizia/dichiarazione-domus-group.md`).

Da far vedere al commercialista, perché non è una questione di deposito: i clienti
hanno accettato Termini in cui il fornitore è Domus Group, mentre le fatture le ha
emesse l'autore in proprio. Contratto e fattura non si corrispondono.

## 4. Perché i 26 dati societari non si cambiano adesso

Il titolare del trattamento deve essere un soggetto reale, con partita IVA, PEC e
sede. «Edilizia in Cloud S.r.l.» non esiste ancora: finché non è costituita non
può comparire da nessuna parte.

L'alternativa sarebbe intestare tutto alla partita IVA forfettaria del titolare.
Non è vietato — una forfettaria è una partita IVA come un'altra, e i clienti quel
dato lo vedono già sulle fatture che ricevono — ma vorrebbe dire riscrivere
ventisei punti su quindici file ora, e riscriverli di nuovo fra qualche settimana
con la S.r.l. **Deciso il 07/12/2026: si aspetta la società nuova e si fa una
volta sola.** Il forfettario ha poi un suo problema, che è fiscale e non di
pubblicazione (tetto dei ricavi, costi non deducibili mentre qui i costi sono
veri): è una valutazione del commercialista.

Quello che NON si aspetta è la frase del §1-bis, che riguardava la titolarità del
software e non i dati societari: quella è stata corretta subito.

## 5. Difetto trovato di passaggio

`src/pages/TerminiServizio.tsx` art. 1.1 contiene, nel testo che i clienti
accettano, il segnaposto `REA n. [DA COMPLETARE: numero REA]`. Va riempito o
toglierlo: un contratto pubblicato con una parentesi quadra dentro è un contratto
scritto a metà.

## 6. Trovato rigenerando: i PDF legali non si rigeneravano

Rigenerando i Termini è venuto fuori che i **sei PDF in `public/legal/` non sono
generati dalle pagine**, e quindi restano indietro in silenzio — lo stesso difetto
del pacchetto `bgn-genera-pdf/_render.mjs` descritto in `CLAUDE.md`.

`scripts/privacy-html.mjs` e `scripts/privacy-pdf.py` erano fissi sulla sola
`PrivacyPolicy`; gli altri cinque PDF sono stati prodotti in un altro modo, e
infatti non hanno nemmeno il piè di pagina. Misurato il 07/12/2026:

| PDF | data della pagina | data nel PDF |
|---|---|---|
| Privacy Policy | 30 ottobre 2026 | 26 ottobre 2026 |
| Cookie Policy | 30 ottobre 2026 | nessun piè di pagina |
| DPA | 30 ottobre 2026 | nessun piè di pagina |
| Avviso Legale | 30 ottobre 2026 | nessun piè di pagina |
| Condizioni Utilizzo Sito | 30 ottobre 2026 | nessun piè di pagina |
| Termini e Condizioni | 7 dicembre 2026 | 7 dicembre 2026 ✅ rigenerato |

Il PDF dei Termini pubblicato fin qui aveva **7.000 caratteri di contratto in
meno** della pagina: non era una differenza di impaginazione, era testo che i
clienti non leggevano nella versione scaricabile.

I due script ora prendono la pagina come argomento, e la data del piè di pagina si
legge dal `lastUpdate` della pagina, così non può più divergere:

```bash
node scripts/privacy-html.mjs TerminiServizio && python3 scripts/privacy-pdf.py TerminiServizio
```

Rigenerato solo il PDF dei Termini, quello che andava corretto. **Gli altri cinque
restano da rigenerare**: sono documenti legali e vanno riletti prima di
ripubblicarli, non rigenerati alla cieca in coda a un'altra modifica. Servono
`beautifulsoup4` e `reportlab`, che non sono fra le dipendenze del progetto.
