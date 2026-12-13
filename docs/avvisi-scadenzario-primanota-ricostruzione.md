# Avvisi di Fatture ricevute, Scadenzario e Prima Nota: stato e proposta (12/12/2026)

Stessa domanda posta per Tesoreria (ramo `claude/jovial-chaum-ce34e9`): un avviso con un
numero dentro un banner, che rimanda a un elenco slegato, costringe a ricostruire da sé
il collegamento fra «quanti sono» e «qual è il problema vero». La logica buona è: un posto
solo, cliccabile, dove si vede il dettaglio reale della cosa segnalata e si agisce.

Guardati i quattro punti, la situazione è più divisa di quanto sembri dagli screenshot:
due sono già buoni esempi di questa logica (Prima Nota), due sono il vero lavoro da fare
(Fatture ricevute, Scadenzario). Non è un rifacimento a tappeto: è completare due pezzi
rimasti a metà strada.

## 1. Fatture ricevute — «Mancano 59 numeri nelle emesse»

**File:** [CompletezzaFatture.tsx](../src/components/fatturazione/CompletezzaFatture.tsx)

**Cosa fa oggi.** Calcola in client (`completezzaFatture.ts`) i buchi nella numerazione
delle fatture emesse, i documenti fuori sequenza e i mesi «sospetti» (molto sotto la
media), sia per le emesse che per le ricevute. Il banner, chiuso, mostra una riga con i tre
conteggi uniti da «·». Aperto, elenca:
- gli intervalli di numeri mancanti come **testo** (`testoIntervalli`): «Emesse 2026,
  12 mancanti: 1034-1041, 1050»;
- i documenti fuori sequenza come **testo**: «1240 del 03/11/2026, 1241 del 02/09/2026»;
- due righe di pillole per mese, colorate se sospette.

**Il problema.** Non c'è *niente* da cliccare. Un numero mancante è quasi sempre una
fattura non caricata o annullata: l'unico modo per saperlo è andare a cercarla a mano
nell'elenco, con la data e il numero letti dal banner e ridigitati nella ricerca. È
esattamente il «banner con un numero e basta» che Tesoreria doveva smettere di essere —
qui è anche un passo indietro, perché lo Scadenzario (punto 2) almeno linka da qualche
parte.

**Proposta.** Ogni intervallo mancante, ogni documento fuori sequenza e ogni mese sospetto
diventa un link che apre le Fatture ricevute/emesse filtrate sul periodo esatto, così come
oggi si vede, per esempio, dallo Scadenzario o dal Controllo di Gestione (`?contab=…`).
Per i numeri mancanti nelle emesse, il link più utile è verso il **Registro vendite** (o
l'elenco emesse) filtrato sull'intervallo di date fra il numero precedente e quello
successivo trovati: è lì che si vede se la fattura esiste ma con un numero diverso, o se
manca davvero. Per i mesi sospetti, link all'elenco filtrato su quel mese. Il pulsante «Ho
controllato» (la X) resta: è già una buona idea, cambia solo cosa c'è da controllare prima
di premerlo.

Non è un lavoro grande: non serve una nuova RPC, bastano i filtri che le pagine elenco
hanno già (data, ricerca testo). È principalmente collegare testo già calcolato a `<Link>`
invece che a `<span>`.

## 2. Scadenzario — «Lo scadenzario non è completo»

**File:** [QuadraturaScadenzario.tsx](../src/components/scadenzario/QuadraturaScadenzario.tsx),
lib: [quadraturaScadenzario.ts](../src/lib/finance/quadraturaScadenzario.ts)

**Cosa fa oggi.** Una riga di conteggi (`scadenzario_quadratura`, lato database), ognuno
con un link quando ce l'ha. Aperto («Confronto con la banca»), mostra per la sola voce
`distinte_con_scarto` una **tabella vera**: ogni distinta Ri.Ba./RID della banca accanto
alle rate nostre, lo scarto, se è abbinata — esattamente il «dettaglio vero» che manca
altrove. Più sotto, se la banca non copre tutto il periodo, un avviso con link all'import
dell'estratto conto (già buono, stessa idea di Tesoreria).

**Il problema reale, trovato leggendo il codice — non visibile dagli screenshot:** due dei
sei link del banner erano **rotti**, non solo «generici»:
- `fatture_non_registrate` puntava a `?contab=non`, ma `FattureRicevutePage` riconosce solo
  `all` e `da_contabilizzare`: un valore non riconosciuto non dà errore, la pagina lo
  ignora e apre l'elenco **intero**. Il banner diceva «71 fatture ricevute da
  registrare» e il link ne mostrava di più, senza filtro.
- `note_credito_scollegate` puntava a `?tipo=TD04`, ma il filtro «tipo» confronta
  l'**etichetta** mostrata (`etichettaTipoRicevuta`, es. «Nota di credito»), mai il codice
  SDI. «TD04» non corrisponde a nessuna etichetta: stesso effetto, elenco intero.

Ho corretto questi due (vedi sotto): non erano «un posto scomodo», erano link che non
filtravano affatto pur sembrando funzionare — la stessa famiglia di difetto silenzioso di
cui parla `CLAUDE.md` per le migrazioni (nessun errore, nessun avviso).

**Cosa resta da migliorare, con la stessa logica di Tesoreria:**
- `distinte_non_riconciliate` e `rid_non_abbinati` puntano entrambi genericamente a
  `/azienda/tesoreria` (senza tab né filtro): è lì che la ricostruzione della sessione
  gemella (`tesoreria-riba`, tab `transazioni`) sta mettendo ordine. Da coordinare con
  quella sessione quando chiude: il link giusto sarà probabilmente
  `/azienda/tesoreria?tab=transazioni&...` con un filtro sulle righe non riconciliate,
  non la pagina nuda.
- Anche `note_credito_scollegate`, con il fix minimo di cui sopra, apre *tutte* le note di
  credito di quel tipo, non solo le 33 «da collegare» (quelle senza riga in
  `note_credito_storni`). Un filtro dedicato «da collegare» in Fatture ricevute sarebbe il
  passo successivo, ma è lavoro nuovo (nuova colonna di filtro, nuova query), non un fix.
- La tabella delle distinte (quando aperta) è il miglior esempio delle quattro situazioni:
  **generalizzarla** alle altre voci — mostrare, per `rid_non_abbinati` e
  `distinte_non_riconciliate`, lo stesso tipo di elenco invece di rimandare fuori — darebbe
  coerenza reale fra le sei voci, non solo link diversi che portano a pagine diverse.

## 3. Prima Nota — popup «Dettaglio movimento»

**File:** [PrimaNota.tsx](../src/pages/azienda/PrimaNota.tsx) (righe ~896-948)

**Cosa fa oggi — ed è già la logica giusta.** Il popup mostra categoria, origine, metodo,
conto, fornitore, riferimento, progressivo di pagina, documento collegato, le quote (se il
movimento fa parte di un gruppo ripartito, via `QuoteDelMovimento`), le note, la commessa
collegata (con link diretto `/azienda/ordini/:id`), l'allegato. I pulsanti non sono generici:
- **Apri origine** (`apriOrigine`) calcola l'indirizzo esatto in base a cosa ha generato il
  movimento — il movimento di banca, la fattura, il costo, la scadenza — non un solo link
  fisso;
- **Apri documento** va dritto alla fattura collegata;
- **Storna pagamenti dei costi** (solo se il movimento viene da un pagamento costo non
  ancora stornato, non legato a banca/SAL) fa l'azione sul posto, con conferma;
- **Modifica movimento e collegamenti**, o (se il movimento non è modificabile perché
  generato altrove) il link a dove si corregge davvero.

**Valutazione.** Questo è esattamente il modello che Tesoreria sta inseguendo: niente
rimando a un elenco slegato, l'azione giusta appare in base al tipo di movimento. Non ho
trovato pulsanti che non fanno niente o link rotti.

**Piccoli miglioramenti possibili, non bug:**
- Il campo «Origine» (`origineMovimento`) è testo, mentre lo stesso dato guida già
  `apriOrigine`: potrebbe essere lui stesso un link invece di un'etichetta muta accanto al
  pulsante «Apri origine» — oggi l'informazione è duplicata in due punti del dialog.
- Quando il movimento è ripartito su più commesse (`QuoteDelMovimento`), il popup non dice
  se il totale delle quote raggiunge il 100%: è proprio l'anomalia segnalata dal punto 4
  («costo ripartito al 99.96%»). Aggiungere quella verifica qui chiuderebbe il cerchio fra
  i due popup, invece di lasciarla solo nel controllo «Da verificare».

## 4. Prima Nota — popup «Da verificare»

**File:** [DaVerificareCard.tsx](../src/components/contabilita/DaVerificareCard.tsx), lib:
[daVerificare.ts](../src/lib/contabilita/daVerificare.ts)

**Cosa fa oggi — anche questa è già buona.** Ogni riga (da `cdg_da_verificare`) mostra il
nome del controllo, l'importo, la descrizione, il «cosa fare» in linguaggio semplice, e **un
pulsante per ogni documento coinvolto**, con l'indirizzo giusto per tipo
(`indirizzoDocumento`): un costo apre `/azienda/costi?costo=…`, un movimento apre
`/azienda/tesoreria?tab=transazioni&movimento=…`, una fattura ricevuta cerca il numero
esatto. Non è un elenco generico: è già «vai a risolvere questa cosa precisa».

**Valutazione.** Stessa conclusione del punto 3: è il modello giusto, non un problema da
correggere.

**Unico limite trovato:** se un'anomalia ha un tipo di documento non riconosciuto da
`indirizzoDocumento` (`default: return null`), il pulsante semplicemente non appare, senza
spiegare perché manca. Non è un caso osservato oggi (tutti i controlli esistenti usano tipi
riconosciuti), ma vale la pena tenerlo a mente se `cdg_controllo_doppi` guadagna un nuovo
tipo di anomalia in futuro: meglio un pulsante disabilitato con un motivo che il silenzio.

## Priorità proposta

1. **Fatto ora:** i due link rotti dello Scadenzario (`contab=non` → `da_contabilizzare`,
   `tipo=TD04` → l'etichetta corretta), con test di regressione
   (`quadraturaScadenzarioLink.test.ts`).
2. **Prossimo lavoro concreto, piccolo:** rendere cliccabili gli intervalli/documenti/mesi
   del banner Fatture ricevute (punto 1) — nessuna nuova RPC, solo collegare dati già
   calcolati a filtri già esistenti.
3. **Da coordinare con `tesoreria-riba`:** i link generici di `distinte_non_riconciliate` e
   `rid_non_abbinati` verso `/azienda/tesoreria`, una volta che quella pagina ha un tab e un
   filtro stabili per le righe non riconciliate.
4. **Non urgente, solo se si vuole spingere oltre:** generalizzare la tabella «confronto con
   la banca» alle altre voci dello Scadenzario; un filtro «note di credito da collegare»
   dedicato in Fatture ricevute; i due miglioramenti non bloccanti sui popup di Prima Nota.

## Cosa NON serve rifare

I due popup di Prima Nota (punti 3 e 4) sono già coerenti con la filosofia di Tesoreria e
non vanno ricostruiti: il lavoro lì è aggiustare dettagli, non l'impianto.
