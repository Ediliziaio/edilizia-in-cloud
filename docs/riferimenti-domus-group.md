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

**Domanda aperta per il titolare: chi emette le fatture ai clienti paganti, oggi?**
Da questa risposta dipende se i riferimenti si correggono o si confermano. Finché
non c'è, non si tocca niente: sostituire la ragione sociale su un'informativa privacy
senza sapere chi tratta i dati la rende falsa in modo peggiore.

## 4. Quello che non si può inventare

Il titolare del trattamento deve essere un soggetto reale, con partita IVA, PEC e
sede. «Edilizia in Cloud S.r.l.» non esiste ancora: finché non è costituita non può
comparire. Le strade possibili sono tre — restare Domus Group con la dichiarazione
del §2, passare a una ditta individuale del titolare se esiste, o aspettare la
società nuova — e la scelta è sua, non tecnica.

## 5. Difetto trovato di passaggio

`src/pages/TerminiServizio.tsx` art. 1.1 contiene, nel testo che i clienti
accettano, il segnaposto `REA n. [DA COMPLETARE: numero REA]`. Va riempito o
toglierlo: un contratto pubblicato con una parentesi quadra dentro è un contratto
scritto a metà.
