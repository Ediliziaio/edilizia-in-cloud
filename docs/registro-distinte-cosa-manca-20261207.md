# Il registro delle distinte: cosa manca

07/12/2026, scritto dopo averlo montato e guardato dal vivo in locale. Non è una
lista di idee: ogni voce dice cosa c'è già nel codice e cosa esattamente non c'è.

> **Fatto il 07/12:** i punti 1 e 2 (il bottone «Lavora questa distinta» e
> `?distinta=<id>`) e la metà in lettura del punto 7: il pannello della distinta
> ora chiama `distinta_confronto` e mostra riga per riga dove sta la
> differenza, con la prova scritta e la proposta del sistema
> (`DistintaConfronto.tsx`). Restano fuori le azioni che **scrivono**
> (`distinta_correggi`, `distinta_correzione_disfa`): toccano il debito verso
> un fornitore e vanno provate contro il database, non contro un client finto.

> **Fatto il 07/12, seconda parte:** le correzioni. Ogni riga «aspetta una
> decisione» ha il bottone «Sistema», che apre il modulo giusto per la sua
> famiglia (spezza, metodo, scadenza, netto, insoluto, accetta col perché) e
> chiama `distinta_correggi`; ogni correzione ha «Disfa» nel pannello. Provati
> contro il database vero in transazioni annullate: spezzare 4.500 € in tre e
> disfare rimette la rata com'era e cancella le due nate; un «netto» a 100 € su
> una rata da 4.500 € viene rifiutato; una spezzatura che cambia il totale pure.
>
> **E un guasto trovato strada facendo, che riguarda tutta la produzione:**
> `private.commercial_rpc_restricted` risolve gli id passati a una RPC protetta
> per capire di quale azienda si parla — ma non conosceva `bank_transactions`.
> Le distinte passano solo l'id del movimento: nessun id si risolveva, e si
> cadeva nell'ultima rete («esiste almeno un'azienda con policy commerciali e
> chi chiama non ne è amministratore → ristretta»). Su 59 aziende una sola ha
> quelle policy, e bastava: **ogni** chiamata di `distinta_confronto`,
> `distinta_proposta`, `distinta_correggi`, `distinta_disfa` e
> `distinta_documento_registra`, da parte di chiunque e su qualunque azienda,
> finiva sulla copia invoker e rispondeva `42501 permission denied for table
> bank_transactions`. Il banco di lavoro delle Ri.Ba. era inutilizzabile e non
> lo diceva nessun controllo. La correzione è
> `20290819100000_commercial_rpc_conosce_i_movimenti.sql`: il risolutore impara
> i movimenti bancari, come aveva già imparato fatture ricevute e costi.
> **Applicata il 07/12/2026** e riallineata nel registro: titolare e segreteria
> di Impresa Vulcano, che prima prendevano 42501 tutti e due, adesso leggono
> `distinta_confronto` e `distinta_proposta` senza errori.

> **Fatto il 07/12, terza parte:** guardata con i dati veri di Impresa Vulcano,
> la finestra di una distinta chiedeva 83 decisioni — una per rata, tutte con la
> stessa frase — perché **nessuna distinta ha il documento della banca caricato**
> (`documenti: []` su tutte). Senza quel file non esiste un «loro» contro cui
> confrontare e il classificatore marca per forza ogni nostra rata. Adesso la
> pagina lo dice una volta sola e in tono neutro, e il gruppo nasce chiuso
> (`mancaIlDocumento`). La differenza vera verso la banca, 481,67 €, resta la
> prima riga.
>
> **E il punto 3 è fatto, il giro inverso:** `distinte_delle_rate` e
> `distinte_dei_movimenti` (`20290819110000_distinta_di_una_rata.sql`). In
> «RiBa ai fornitori» la riga «Passata: addebitata?» dice ora «Uscita nella
> distinta Ri.Ba. del 30/11/2026» e porta lì; nel dettaglio di una scadenza il
> movimento abbinato, se è una distinta, ha il suo collegamento al registro.
> **Applicata il 07/12/2026** e riallineata nel registro (`20290819110000`).
> Provata in produzione: il titolare e la segreteria di Impresa Vulcano
> risalgono dalle rate alla distinta del 30/11 (45.774,09 €) e riconoscono il
> movimento del 30/09 come distinta da 83 Ri.Ba.; un utente di un'altra azienda
> riceve `{}`, e `anon` non ha l'EXECUTE. Le due guardie restano vuote.
>
> **E il punto 3 della tabella è fatto, «per fornitore + ricerca»:**
> `distinte_fornitori(azienda, dal, al, strumento, cerca, fornitore)`
> (`20290819120000_distinte_per_fornitore.sql`), con lo switch «Per distinta |
> Per fornitore» in testa al registro e il componente `DistinteFornitori`.
> Unisce `private.distinte_rate` e `private.distinte_addebiti` sulla `chiave`
> — la stessa strada del giro inverso, così i numeri non possono contraddire il
> registro — e passa da `v_riba_fornitori` per fattura, rata e commessa. Senza
> fornitore né ricerca dà solo l'aggregato; con uno dei due anche le righe
> (tetto 300). La ricerca accetta il nome, il numero di fattura o l'importo
> esatto. Da un risultato si apre il banco di lavoro su quel movimento.
> **Applicata il 07/12/2026** e riallineata nel registro (`20290819120000`).
> Provata in produzione sul titolare di Impresa Vulcano: nel 2026, 48
> fornitori, 254 Ri.Ba. in 5 distinte, 436.841,28 € in tutto, CANDIANI SRL
> prima con 107.046,00 € in 24 rate e 3 distinte; cercando «838» escono le due
> rate da 10.580,00 € della fattura 838 (commessa 25000063-TIEPOLO), una nella
> distinta del 31/08 e una in quella del 30/09. Un utente di un'altra azienda
> riceve `permesso: false` e le liste vuote, `anon` non ha l'EXECUTE, le due
> guardie restano vuote.
>
> > Resta fuori la colonna «Distinta» nell'elenco dello scadenzario: le rate
> fornitori non sono righe di `scadenze` (`scadenzario_fonti` è `SETOF
> scadenze`), quindi quella colonna non è un `left join` nella fonte ma un
> lavoro a sé.

## 1. Il vicolo cieco: si vede il problema e non si può toccare

Il registro è in sola lettura. Chi legge «7 set 2026 · 14.623,73 € · Nessuna
Ri.Ba. nostra» non può fare niente da lì.

Eppure **il banco di lavoro esiste già**: `DistintaRibaDialog` chiama
`distinta_proposta`, `distinta_abbina` e `distinta_disfa`, e dentro ha
`DistintaDocumentiArea`, che accetta `.xlsx .xls .csv .txt .pdf` e le immagini.
Lo aprono `DistinteDaAbbinareCard` e `UsciteSenzaDocumentoCard` — non il
registro. Quindi oggi: si legge il problema nel registro, si esce, e si ritrova
la stessa riga in un'altra scheda.

- **Un bottone «Lavora questa distinta»** nel pannello di dettaglio. È il
  componente che c'è già, con il `movimentoId` che il pannello ha in mano.
- Di conseguenza anche **il caricamento dei documenti** arriva nel registro,
  senza scrivere niente di nuovo.

## 2. Nessun indirizzo per una distinta

`?tab=distinte` funziona (`getSafeTab`). `?distinta=<movimento>` no.

Serve per due motivi concreti: l'avviso del canarino dice già «la distinta del
30/11 non quadra» (`ops-canarino/quadratura.ts` avvisa SUBITO quando una
distinta nuova non quadra) e **non può portare da nessuna parte**; e oggi a un
collega non si può dire «guarda questa».

## 3. Il giro resta aperto: dalla rata non si risale alla distinta

È il punto 3 del piano del 07/12, l'unico rimasto fuori dal lotto.

Il legame c'è — `bank_reconciliations.scadenza_id`, 1.068 righe — ma non è né
una colonna dello scadenzario né un campo del dettaglio di una scadenza. Quindi
si va dalla distinta alla fattura e mai al contrario.

**Ed è il verso che arriva al telefono:** un fornitore non chiama dicendo «la
distinta del 30 settembre», chiama dicendo «la fattura 838». Serve, nel
dettaglio di una scadenza pagata, la riga «uscita nella distinta del 30/09/2026»
che porta lì, e la colonna «Distinta» nello scadenzario, spenta di serie come
«Tipo». Attenzione al costo: lo scadenzario è già una funzione pesante, quindi
un `left join` nella fonte, non una chiamata per riga.

## 4. Tre domande a cui il registro non sa rispondere

- **Per fornitore.** «Quanto ho pagato a CANDIANI quest'anno in Ri.Ba.?» Oggi si
  aprono le distinte una per una. È la domanda del fornitore e del
  commercialista, non una curiosità.
- **Ricerca.** Per nome del fornitore, numero di fattura o importo, *attraverso*
  le distinte. Oggi si cerca dentro una distinta per volta, a occhio.
- **Gli insoluti.** Il classificatore ha la famiglia `insoluto`; il registro non
  la mostra come categoria a sé. Una Ri.Ba. che torna indietro costa soldi due
  volte (la spesa bancaria e il credito che resta aperto) e oggi nessuna riga la
  grida.

## 5. Il numero che il titolare guarda per primo

«Quanto esce in Ri.Ba. al mese» oggi si ottiene cambiando il periodo quattro
volte. Una fascia bassa di barre, un mese per barra, sotto il riepilogo: il
numero resta in vista e non ruba spazio alla tabella.

## 6. Il documento da dare a un terzo

Oggi: il CSV di **una** distinta. Mancano tre cose che servono davvero:

- il **PDF con la testata societaria**, nello stile unico dei documenti, non un
  CSV che il commercialista deve impaginare;
- **l'export dell'intero periodo** in un file solo (oggi: una distinta per volta);
- **la stampa** del pannello di dettaglio.

E una mancanza piccola ma fastidiosa: delle correzioni mostro **quando**, non
**chi** — `distinta_correzioni.fatta_da` c'è già.

## 7. Il pezzo grande: trovare dove sono i 20 €

L'idea del 01/12: apri il movimento, ci butti dentro i PDF o l'estratto conto, e
il sistema ti dice **dove** è la differenza, anche se è di venti euro.

Metà c'è già: `DistintaDocumentiArea` legge i file (prima il testo, poi la
vista), il classificatore ha nove famiglie di differenza, `distinta_correzioni`
registra le decisioni col motivo, e `rate_fornitori_ridata_da_causale` ha già
portato il 30/09 da 37.138 € di scarto a 481,67 €.

Quello che manca è **il giro guidato**: oggi la proposta si accetta in blocco e
il residuo resta un numero senza un posto dove andare. Dovrebbe diventare una
conversazione corta: «queste tre righe spiegano 7.300 €; questi 242 € no — li
accetti come sconto, li cerchi in un altro giorno, o li lasci aperti?», con ogni
scelta scritta in `distinta_correzioni` e **sempre disfabile**.

Questo è un lotto suo e va dopo i punti 1–3: un giro guidato dentro una pagina
che è un vicolo cieco non serve a niente.

## 8. Estetica e comodità, ancora

- Le **tre tendine** in alto pesano quanto il titolo, e il filtro «stato» fa
  doppione con le pastiglie del riepilogo da quando queste filtrano.
- **Lo stato vuoto non è disegnato**: «Nessuna distinta in questo periodo» è una
  frase in mezzo al bianco, senza una via d'uscita («allarga il periodo»).
- **Le colonne non si ordinano** (per importo, per scarto).
- **Niente memoria** del periodo e del filtro fra una visita e l'altra, mentre
  il progetto ha già l'impianto delle preferenze delle colonne.

## 9. Un nome per due cose diverse

In Tesoreria «Distinte Ri.Ba.» è il blocco che **la banca** addebita. In
Scadenzario «Distinte pagamenti» (`DistintePagamenti.tsx`,
`distinta_pagamenti_elenco`) è il blocco di bonifici che **prepariamo noi**. Due
cose opposte con lo stesso nome, in due pagine vicine — e sul telefono la
linguetta nuova si accorcia proprio a «Distinte». Va deciso un nome, prima che
qualcuno chieda «ma le distinte dove stanno?».

## In che ordine

| | Cosa | Perché prima |
|---|---|---|
| 1 | «Lavora questa distinta» + `?distinta=<id>` | tolgono il vicolo cieco e danno una destinazione all'avviso che già parte |
| 2 | il giro inverso (rata → distinta) | è la domanda che arriva al telefono |
| 3 | per fornitore + ricerca | la domanda del fornitore e del commercialista |
| 4 | PDF, export del periodo, stampa, chi ha corretto | il documento da dare a un terzo |
| 5 | il giro guidato sulla differenza | il pezzo grande, e regge solo sopra i primi tre |
| — | insoluti, barre del mese, ordinamento, stato vuoto, memoria, il nome | a pacchetti, quando capita |

---

## Fatto il 07/12/2026

Tutti e cinque i punti dell'ordine, più il pacchetto in coda.

**1–3** (giro di andata e ritorno, per fornitore, ricerca) erano già a posto a
metà giornata. Qui si segna il resto.

**4 — il documento da dare a un terzo.** `distinte_export(azienda, dal, al,
strumento)` dà in un colpo solo le righe del periodo (tetto 5.000) e le testate
delle distinte; da lì nascono il **CSV del periodo** e il **PDF** nello stile
unico dei documenti (`RegistroDistintePDF.tsx`: testata societaria, piè, i tre
riquadri, gli insoluti in cima e sotto ogni distinta i suoi effetti col totale).
Il PDF si stampa anche per una distinta sola, dal suo pannello.
`distinta_dettaglio_registro` ora dice anche **chi** ha corretto e chi ha
disfatto, non solo quando: `fatta_da` c'era da sempre e non arrivava alla pagina.

**5 — il giro guidato sulla differenza.** `giroDifferenza` dice, in una frase,
quante righe hanno già un nome e quanto spiegano, quante aspettano una decisione
e quanto valgono, e **quanto resta che non sta in nessuna riga**. Sul residuo
tre risposte scritte in italiano — un insoluto tornato indietro, uno sconto o un
arrotondamento, una fattura che non abbiamo — e «lascialo aperto», che non
scrive niente. Ogni risposta è una riga di `distinta_correzioni` col perché
scritto, e si disfa dal registro.

Due cose imparate scrivendolo:

- Le famiglie ammesse sono **nove**, quelle del `CHECK` di
  `distinta_correzioni`: un nome inventato (`fuori_distinta`) viene rifiutato
  con `23514`. `accetta_senza_modifica` è la sola azione che non pretende una
  rata, e `distinta_correzione_disfa` accetta una correzione senza rata
  (provato in una transazione annullata).
- **Senza il foglio della banca le righe «da decidere» non sono differenze**:
  sono le nostre rate, che nessuno ha confrontato con niente. Sommarle dava, sul
  30/11 vero di Impresa Vulcano (36 righe, nessun documento, 54.640,55 € nostri
  contro 45.774,09 € addebitati), un residuo di **−45.774,09 €** — l'intera
  distinta — e il giro proponeva di accettarla come arrotondamento. Lì la sola
  cosa vera è la differenza verso la banca: 8.866,46 €, di cui 8.326,50 € sono
  l'insoluto del 01/12. Quindi documento mancante → niente è spiegato, il
  residuo è la differenza intera, e la prima risposta proposta è l'insoluto, col
  suo importo già noto.

**Il pacchetto in coda.** Gli **insoluti** si leggono dall'estratto conto
(`distinte_insoluti`), non dal classificatore, che pretende un avviso caricato e
in produzione non ne ha nessuno; ogni insoluto si lega a **una** distinta del
giorno citato — il 30/11 ne ha cinque, e un join piano moltiplicava i totali per
cinque. Poi: **barre per mese**, **colonne che si ordinano**, **memoria** di
periodo, stato, strumento e vista, **stato vuoto disegnato** con la via d'uscita.

**9 — il nome.** In Tesoreria la linguetta è «Ri.Ba. ritirate dalla banca»; in
Scadenzario il blocco è «Bonifici da inviare». Due nomi diversi per due cose
opposte.

Resta fuori: il **nome unico** non tocca `distinta_pagamenti_elenco` né le altre
frasi interne, e il giro guidato non sa ancora cercare il residuo **in un altro
giorno** (serve il foglio della banca di quel giorno, che oggi nessuno carica).
