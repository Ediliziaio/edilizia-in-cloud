# L14 split payment, L12 pro-rata — relazione

30 novembre 2026. Gli ultimi due incarichi bloccanti del perimetro IVA
(`docs/conformita-iva-normativa-20261130.md`, §L12 e §L14; righe 19 e 25 della tabella al
§1.3).

**L14 è fatto e misurato. L12 è fermo, e non per stanchezza: la tesi che mi è stata data
da implementare è contraddetta dalla prassi ufficiale dell'Agenzia, che dice l'opposto.**
Il perimetro mi chiedeva di verificare la norma su fonte primaria e, se quello che
trovavo divergeva, di fermarmi invece di decidere. Diverge. Qui c'è cosa ho letto e dove.

---

## 1. In breve

| | esito |
|---|---|
| **L14** — l'imposta in split payment non entra nel VP4 | **fatto**: la regola ha un nome, una prova, e la colonna nel registro |
| **L14** — catena a valle: scadenzario e banca | **difetto trovato e corretto**: 7.498,37 € di credito inesistente su un'azienda vera |
| **L12** — pro-rata solo sugli acquisti promiscui | **fermo**: la fonte primaria dice che il pro-rata si applica a *tutta* l'imposta a monte |
| **L12** — percentuale provvisoria e definitiva, conguaglio | **fatto**: è testo di legge, non dipende dalla risposta |

Tre migrazioni applicate e riallineate: `20290726100000_iva_split_payment_fuori_dal_vp4`,
`20290726110000_split_payment_credito_senza_iva` e
`20290726120000_iva_pro_rata_provvisoria_definitiva`. Nessun push.

Il §6 racconta i tre interventi che, dopo la conferma sul pro-rata, si potevano fare senza
aspettare il commercialista: due li ho fatti, **uno l'ho lasciato stare** — e quello
lasciato stare è un punto in cui questa stessa relazione, nella sua prima versione, diceva
una cosa che a rileggerla non regge (§6.2).

La bozza di L12 è in `docs/sql-proposte/iva-pro-rata-afferenza-20261130-NON-APPLICARE.sql`,
**fuori** da `supabase/migrations/`: un file in quella cartella va in produzione al primo
push qualunque cosa dica il suo commento (CLAUDE.md), e questo non deve andarci finché il
commercialista non risponde.

---

## 2. L12 — perché mi sono fermato

### 2.1 La tesi che avevo in mano

Dal perimetro, e dal §L12 del documento di conformità:

> Il pro-rata si applica all'IVA degli acquisti a **utilizzo promiscuo**. **Non** si
> applica all'IVA degli acquisti specificamente afferenti a operazioni imponibili, né a
> quella già indetraibile per oggetto.

### 2.2 Cosa dice il testo di legge

**Art. 19 c. 5 DPR 633/72**, letto su Normattiva (testo in vigore dal 12/08/2026 al
31/12/2026):

> «il diritto alla detrazione dell'imposta spetta in misura proporzionale alla prima
> categoria di operazioni e il relativo ammontare è determinato applicando la percentuale
> di detrazione di cui all'articolo 19-bis»

Il comma **non dice** a quale imposta si applichi la percentuale, **non circoscrive** la
base agli acquisti promiscui e **non rinvia al comma 2** né ad alcun criterio di afferenza
specifica: rinvia solo all'art. 19-bis. La limitazione che la tesi gli attribuisce non c'è
nel testo.

### 2.3 Cosa dice la prassi ufficiale — e dice l'opposto

- **Circolare Min. Finanze 24/12/1997 n. 328/E, par. 3.3** (letta sulla banca dati
  ufficiale MEF, Documentazione economica e finanziaria): la percentuale è «**da applicare
  a tutta l'imposta a monte e non soltanto a quella relativa a beni e servizi ad uso
  promiscuo**»; i soggetti misti «non devono procedere ad alcuna distinzione degli acquisti
  dei beni e dei servizi, a seconda della loro destinazione in operazioni imponibili o in
  operazioni esenti».
- **Stessa circolare, par. 3.3.1**: «la detrazione non è disciplinata in base all'utilizzo
  dei beni e dei servizi acquistati, essendo invece prevista una percentuale forfettaria di
  detrazione che … è **applicata a tutti gli acquisti** e non soltanto a quelli utilizzati
  promiscuamente».
- **Agenzia delle Entrate, risposta a interpello n. 2 del 4 gennaio 2021**, pag. 18:
  «l'imposta detraibile è determinata applicando la percentuale … **a tutta l'imposta
  assolta a monte sugli acquisti e non soltanto a quella relativa ai beni e servizi
  utilizzati promiscuamente**».

### 2.4 La conseguenza, detta chiaramente

Il motore di oggi fa `vp5 := round(vp5 * pro_rata / 100, 2)`: applica la percentuale a
tutto il VP5. **È quello che la prassi ufficiale chiede.** Il documento di conformità lo
chiama «un numero errato già oggi»: su questo punto il documento sbaglia, non il codice.

Se avessi scritto L12 come richiesto, un acquisto «specificamente afferente a operazioni
imponibili» sarebbe uscito dal pro-rata e l'IVA detratta sarebbe salita: il prodotto
avrebbe **sottostimato l'IVA a debito** rispetto alla posizione dell'Amministrazione, ogni
mese, per ogni azienda col pro-rata compilato. Un errore fiscale ripetuto, nella direzione
peggiore.

### 2.5 Cosa invece regge, e che si può fare

1. **L'indetraibilità per oggetto va prima, il pro-rata dopo, e il risultato è il prodotto
   delle due percentuali** (40% × 60% = 24%). La fonte non è una circolare dedicata — non
   ne esiste una — ma la meccanica del modello IVA approvato con provvedimento del
   Direttore dell'Agenzia: rigo **VF21** («per gli acquisti per i quali è prevista la
   detrazione parziale dell'imposta (esempio 40%) va indicata soltanto la quota di
   imponibile corrispondente alla parte di imposta non detraibile»), rigo **VF27** (totale
   dell'IVA sugli acquisti imponibili, cioè la sola quota oggettivamente detraibile) e rigo
   **VF37** (`[(VF27 + VF35 − VF36) × VF34 c.9 : 100] − VF35 + VF36`). **Il motore di oggi
   fa già così**: `acq_tutte` applica `detraibilita_percentuale` e il pro-rata moltiplica il
   risultato. Niente da correggere, e niente doppia riduzione.
2. **L'imposta afferente a operazioni escluse / non soggette va sottratta PRIMA del
   pro-rata** — ma vedi il §6.2: andandoci a lavorare ho scoperto che l'aritmetica c'è
   già, e che quello che manca è una classificazione che nessuno ha deciso. In tutto (art. 19 c. 2) o per quota con criteri oggettivi (art. 19 c. 4):
   circolare 328/E par. 3.3, risoluzione 100/E/2005, risposta 2/2021 pag. 19 («devono prima
   sottrarre, dall'imposta relativa agli acquisti, quella afferente ai beni e ai servizi
   utilizzati nelle predette operazioni escluse e, poi, sul restante importo, procedere
   all'applicazione della percentuale di detrazione»). Il principio è giusto; **l'intervento
   no**, e il §6.2 dice perché.
3. **Resta ferma l'indetraibilità specifica** dell'imposta sui beni e servizi usati
   *esclusivamente* per le operazioni esenti escluse dal rapporto (art. 19-bis c. 2, ultimo
   periodo).
4. **La percentuale provvisoria è nel testo di legge**, non solo in prassi: art. 19 c. 5,
   secondo periodo — «Nel corso dell'anno la detrazione è provvisoriamente operata con
   l'applicazione della percentuale di detrazione dell'anno precedente, salvo conguaglio
   alla fine dell'anno». E c'è un terzo periodo che nessuna delle nostre carte citava: chi
   **inizia l'attività** usa una percentuale «determinata presuntivamente, salvo conguaglio
   alla fine dell'anno». Il conguaglio sta in dichiarazione (righi VF34/VF37), e non va
   confuso con la **rettifica per variazione del pro-rata** dell'art. 19-bis2 c. 4, che è
   l'istituto pluriennale di L13.
5. **Il criterio dell'utilizzazione specifica torna applicabile quando il pro-rata NON
   opera**: operazioni esenti (o imponibili) soltanto *occasionali*, o esenti dei nn. 1-9
   dell'art. 10 estranee all'attività propria o accessorie a operazioni imponibili
   (circ. 328/E par. 3.3; istruzioni IVA 2026, sez. 3-A del quadro VF). È qui che
   un'indicazione di afferenza per documento ha un senso — non come deroga al pro-rata.

### 2.6 Testo unico IVA, dal 1° gennaio 2027

Art. 19 → **art. 56**; art. 19-bis → **art. 57**; art. 19-bis1 → art. 58; art. 19-bis2 →
art. 59 (già scritto in `shared/fiscale/riferimentiNormativiIva.ts`). Contenuto
sostanzialmente identico, soli rinvii riscritti. Due cose da sapere:

- l'art. 56 c. 5 **non riproduce il quarto periodo** dell'attuale art. 19 c. 5 (esclusione
  del pro-rata per lotto, lotterie e concorsi pronostici, art. 10 nn. 6 e 7). Dove sia
  finita quella esclusione nel Testo unico **non l'ho individuato**: punto aperto, irrilevante
  per l'edilizia;
- la percentuale provvisoria e quella presuntiva per chi inizia l'attività **restano**, nello
  stesso testo.

### 2.7 Dove è finita la bozza

`docs/sql-proposte/iva-pro-rata-afferenza-20261130-NON-APPLICARE.sql` — 52 kB, completa e
coerente con la tesi sbagliata: tre categorie di afferenza con valore predefinito prudente,
percentuale provvisoria e definitiva distinte, `iva_pro_rata`, `iva_pro_rata_conguaglio`,
`fiscalita_imposta_afferenza` sulla stessa porta della detraibilità, motore e righi riscritti
per intero. **Non applicata, nessuna riga di produzione toccata.** Quando arriva la risposta,
da lì si riparte: va capovolto il punto 4 (il pro-rata si applica a tutto, e l'afferenza
specifica serve solo nei casi del §2.5 punto 5), e i punti 2, 3 e 6 restano come sono.

---

## 3. L14 — split payment

### 3.1 Verificato su fonte primaria

- **Art. 17-ter DPR 633/72**, Normattiva, multivigenza al 30/11/2026. Oggi l'articolo porta
  «in vigore dal 2-8-2025 **al 31-12-2026**»: dal 1° gennaio 2027 è abrogato dall'art. 170
  del D.Lgs. 19 gennaio 2026 n. 10 e la disciplina vive nell'**art. 65 del Testo unico**,
  con i commi rinumerati (1-bis → 2, le lettere 0a/0b/a/b/c → a/b/c/d/e). Il riferimento
  normativo che il prodotto stampa (`shared/fiscale/riferimentiNormativiIva.ts`,
  `split_payment`) dice già «art. 17-ter DPR 633/1972» fino al 2026 e «art. 65 Testo unico»
  dal 2027: **giusto, niente da correggere**.
- **Una categoria è uscita**, e il perimetro aveva ragione a dirmi di non darlo per scontato:
  le **società quotate nell'indice FTSE MIB** (ex comma 1-bis lett. d) sono fuori **dal
  1° luglio 2025**, per le operazioni fatturate da tale data. La soppressione è del **D.L. 17
  giugno 2025 n. 84, art. 10** (nota di modifica 247 su Normattiva), **non** della legge di
  bilancio 2025: fra le note di modifica dell'art. 17-ter la L. 207/2024 non compare.
  Lato UE l'esclusione viene dalla Decisione (UE) 2023/1552.
  **Niente da togliere nel prodotto**: non esiste un elenco di categorie soggette. Lo split
  payment si accende sul cliente (`split_payment` in anagrafica) e sull'azienda
  (`split_payment_pa`), ed è chi compila l'anagrafica a decidere.
- **Autorizzazione UE**: Decisione di esecuzione (UE) **2026/1728** del Consiglio, del
  **10 luglio 2026**, art. 1 n. 2 — «la data "30 giugno 2026" è sostituita dalla data
  "**30 giugno 2029**"»; effetti dalla notifica, con intento di continuità dal 1° luglio 2026.
  La fattispecie non scade.
  **Da sapere**: l'autorizzazione (art. 1 della decisione 2017/784) nomina «pubbliche
  amministrazioni» e «società controllate … ai sensi dell'articolo 2359 del codice civile
  italiano». **Non nomina** gli enti pubblici economici, le fondazioni partecipate al 70% né
  le società partecipate al 70% senza controllo, che l'art. 17-ter invece include. Reggono
  solo leggendoli dentro la nozione UE: è un'interpretazione, non un dato testuale. Non
  cambia niente nel codice, ma è da dire al commercialista.
- **Il debitore dell'imposta resta il cedente**: circolare AdE 15/E del 13 aprile 2015, «il
  meccanismo della scissione dei pagamenti non fa venire meno in capo al fornitore la
  qualifica di debitore dell'imposta»; e «ancorché debitori — verso l'Erario — dell'imposta
  addebitata in rivalsa alla PA, non devono computare nella liquidazione di periodo l'Iva a
  debito indicata in fattura». Il cessionario la **versa**: dire che è «dovuta dal
  cessionario» è impreciso, e nei commenti del codice ho scritto la cosa giusta.
- **Il VP2**: istruzioni ufficiali della Comunicazione liquidazioni periodiche IVA, rigo VP2
  — «Nel rigo deve essere compreso anche l'imponibile relativo alle operazioni attive per le
  quali l'imposta, in base a specifiche disposizioni, è dovuta da parte del cessionario».
  L'imponibile concorre al volume d'affari (art. 20 DPR 633/72 «registrate o soggette a
  registrazione», più il DM 23/1/2015 art. 2 c. 2 che impone la registrazione ex artt. 23-24).
- **Lo scostamento che conta** sul VP4: le istruzioni nominano l'art. 17-ter **proprio nel
  riquadro del VP4/VP5**, con la condizione «**se la relativa imposta ha partecipato alla
  liquidazione periodica**». È il lato della **PA soggetto passivo**, che acquista
  nell'esercizio di attività commerciale (DM 23/1/2015 art. 5 c. 2). Per il **cedente** —
  noi, sempre: gli utenti sono imprese edili, nessuna PA — la regola «fuori dal VP4» è
  quella giusta. La riga è scritta in testa alla migrazione, perché chi un giorno facesse
  liquidare una PA da questo prodotto la rilegga.
- **L'annotazione nei registri**: il DM 23 gennaio 2015 (GU n. 27 del 3/2/2015) **non**
  prevede una colonna o un registro separato: l'art. 2 c. 2 impone la registrazione ordinaria
  ex artt. 23-24 «senza computare l'imposta ivi indicata nella liquidazione periodica».
  L'«apposita colonna» è un **esempio** della circolare 15/E/2015, che però l'obbligo lo
  formula: «annotare **in modo distinto** la fattura emessa in regime di scissione contabile
  (ad es. in un'apposita colonna ovvero mediante appositi codici …), riportando, altresì,
  l'aliquota applicata e l'ammontare dell'imposta, ma senza far concorrere la medesima nella
  liquidazione di periodo». La colonna che ho aggiunto fa esattamente questo: l'imposta resta
  annotata per intero, e la quota in scissione si legge accanto.
- **Il cedente incassa il solo imponibile**: nessuna norma lo dice con queste parole. Si
  ricava dal DM 23/1/2015 art. 1 c. 2 (l'IVA «è versata dalle pubbliche amministrazioni
  cessionarie»), art. 2 c. 2 (il fornitore «non è tenuto al pagamento dell'imposta») e art. 4
  c. 1 (versamento dalla PA entro il 16 del mese successivo). La circolare 15/E parla di
  pagamento «al netto dell'IVA». È la base del §3.4 qui sotto.

Le fonti dove la verifica si è fermata a materiale secondario: la circolare 1/E del 9/2/2015
(oggetto e contenuto non riletti sul PDF dell'Agenzia), il testo della Decisione (UE)
2023/1552 (pagina EUR-Lex vuota; l'esclusione delle quotate è però attestata da un
considerando della decisione 2026/1728, che è fonte primaria), e la **versione 2026** delle
istruzioni LIPE, non reperita: ho usato il modello e le istruzioni approvati col
provvedimento del 14 marzo 2024.

### 3.2 Cosa è cambiato nel motore

`20290726100000_iva_split_payment_fuori_dal_vp4`:

- `public.iva_imposta_versata_dal_cessionario(text)` — la regola con un nome, al posto del
  letterale `<> 'S'` che stava sparso in tre punti. «I» e «D» restano nostre: la differita
  entra nel VP4 quando l'imposta diventa esigibile, non è esclusa.
- `liquidazione_iva_periodo` passa da lì per il totale che alimenta il VP4 e per l'imposta
  esclusa, e dice anche l'**imponibile** escluso (`escluso.imponibile_split_payment`): serve
  a legare il registro al VP2.
- `liquidazione_iva_righi` porta `escluso` nella propria uscita: senza, la quadratura non
  saprebbe spiegare la differenza che lei stessa misura.
- `iva_riepilogo_registri` prende `imposta_split_payment`, per riga, per registro e per lato.
  È un **sottoinsieme** di `imposta`, come `imposta_differita`: non si somma ai totali.
- A video la colonna «Split payment» compare nei soli registri di vendita
  (`RiepilogoRegistriIva.tsx`). La frase era già tradotta in tutte e otto le lingue
  dell'ufficio: nessuna voce nuova nei dizionari.
- In TypeScript: `imposta_split_payment` in `ValoriRegistroIva` e in `CAMPI_REGISTRO_IVA`, e
  `impostaDovutaDelRegistro(v)` = imposta − split payment, che è il numero che deve
  coincidere col VP4.

Nessun numero cambia per chi non ha fatture in scissione dei pagamenti. **I numeri non
cambiano nemmeno per chi le ha**: il VP4 era già giusto, qui prende una prova e un nome.

### 3.3 Le prove

`src/test/logic/ivaSplitPayment.test.ts` — 16 casi, Postgres vero (PGlite) col codice SQL
preso dalle migrazioni, non da una copia:

- la regola: «S», «s», « S » sì; «I», «D», assente, vuota no (l'esigibilità che manca non è
  una scissione: il prudente è che l'imposta sia nostra);
- `iva_split_payment_imposta` su un riepilogo misto;
- **il motore**: sul testo vero della sostituzione, che il totale che alimenta il VP4 passi
  dalla regola, che l'imposta e l'imponibile esclusi vengano detti, che nessun letterale «S»
  resti nel punto sostituito, e che **il rigo VP2 non filtri l'esigibilità** — cioè che
  l'operazione concorra al volume d'affari;
- **il registro**, sui numeri di accettazione del perimetro: fattura PA 10.000 + 2.200 in
  scissione e ordinaria 1.000 + 220 → registro vendite imponibile 11.000, imposta 2.420,
  `imposta_split_payment` 2.200, e `imposta − split payment = 220`, che è il VP4. La colonna
  resta a zero sugli acquisti e sui due registri proiettati, e non si confonde con la
  differita.

`src/test/ui/riepilogoRegistriIva.test.tsx` — un caso in più: la colonna compare nei tre
registri di vendita più il riepilogo di lato, non sugli acquisti.

Il motore non si monta in PGlite: l'impianto ne ha una versione del 2028 e le migrazioni lo
correggono per sostituzione testuale sul corpo di produzione (è la stessa ragione scritta in
testa a `ivaRegoleAcquisti.test.ts`). Per questo del motore si prova il testo della
sostituzione, e il comportamento si misura dal vivo.

### 3.4 Dal vivo, su dati veri

**Edilizia Scavolo & C. SRL, dicembre 2026, transazione annullata.** Inserite una fattura PA
da 10.000 + 2.200 in scissione dei pagamenti e una ordinaria da 1.000 + 220, misurato il
delta:

| | atteso | misurato |
|---|---|---|
| VP2 | +11.000,00 | **+11.000,00** |
| VP4 | +220,00 | **+220,00** |
| `escluso.split_payment` | 2.200,00 | **2.200,00** |
| `escluso.imponibile_split_payment` | 10.000,00 | **10.000,00** |
| scadenza della fattura PA | 10.000,00 | **10.000,00** |
| scadenza dell'ordinaria | 1.220,00 | **1.220,00** |

### 3.5 La catena a valle: il difetto vero

Il perimetro mi chiedeva di controllare scadenzario e riconciliazione bancaria, «dove il
danno si vede». C'era, e non su una fattura ipotetica.

`auto_create_scadenza_from_invoice` — il trigger delle fatture **importate** — scriveva la
scadenza con `amount = NEW.total`, cioè imponibile **più IVA**. In scissione dei pagamenti
quell'IVA la versa il committente allo Stato: dal cliente non arriverà mai.

In produzione, misurato il 30/11/2026: **Green Sport Srl**, cinque fatture importate da XML
(numeri 7, 9, 12, 15, 17, dal 19/02 al 03/04/2026), tutte in scissione, tutte con la scadenza
pari al totale documento, **nessun incasso registrato**. Credito inesistente:

| fattura | totale | IVA in scissione | scadenza prima | scadenza ora |
|---|---|---|---|---|
| 7 | 26.500,98 | 2.409,18 | 26.500,98 | **24.091,80** |
| 9 | 48.328,16 | 4.393,47 | 48.328,16 | **43.934,69** |
| 12 | 699,77 | 126,19 | 699,77 | **573,58** |
| 15 | 2.013,00 | 363,00 | 2.013,00 | **1.650,00** |
| 17 | 2.271,84 | 206,53 | 2.271,84 | **2.065,31** |
| | | **7.498,37** | | |

`20290726110000_split_payment_credito_senza_iva` corregge il trigger — otto punti, un solo
concetto: dove c'era il totale documento ora c'è il netto incassabile, calcolato da
`iva_split_payment_imposta(external_tax_summary)` — e bonifica le cinque righe già scritte,
con condizioni strette perché la bonifica non possa allargarsi: scadenza generata dal
trigger, mai incassata nemmeno in parte, importo ancora pari al totale documento, fattura in
scissione. Chi avesse già corretto a mano non viene toccato. `lock_timeout` 3s e
`statement_timeout` 60s in testa al file.

Nel trigger ho cambiato anche il confronto che decide «pagata»: era contro il totale
documento, quindi una fattura in scissione **incassata per intero** non si sarebbe mai
chiusa.

Green Sport è l'unica azienda della piattaforma con fatture emesse in split payment.

### 3.6 Due cose che ho controllato e NON erano rotte

- **Il VP4 delle fatture importate.** La vista `fatture_vendite_iva` mette `'I'`
  nell'esigibilità del documento importato, e sembrava un buco. Non lo è: il riepilogo che la
  vista costruisce porta `"esigibilita": "S"` per riga — viene da `external_tax_summary` — e
  il motore legge **prima** la riga. Verificato sulla fattura 7 di Green Sport: il riepilogo
  della vista dice S su 2.409,18 € di imposta. Niente da correggere.
- **Le fatture native.** `calcolaTotaliDocumento` (`src/lib/fatturazione/calcoli.ts`)
  calcola `totale_da_pagare` già al netto dell'IVA in scissione, e
  `sync_scadenza_da_documento_fiscale` usa quello; `cg_crediti_clienti_al`,
  `prima_nota_documenti_aperti`, `quote_fattura_rate` e `riconcilia_movimento_su_documenti`
  passano tutti da `totale_da_pagare`, non da `totale_documento`. La misura del §3.4 lo
  conferma: scadenza 10.000 su una fattura da 12.200.

---

## 4. Cosa resta da chiedere al commercialista

In ordine di impatto.

1. **Il pro-rata si applica a tutti gli acquisti o solo ai promiscui?** La domanda 2 di
   `docs/domande-commercialista-iva-20261130.md` chiedeva *quali* categorie siano afferenza
   specifica. La domanda giusta è **prima**: se la prassi (circ. 328/E par. 3.3 e 3.3.1,
   risposta AdE 2/2021) dica ancora che la percentuale si applica a tutta l'imposta a monte,
   allora il nostro calcolo di oggi è corretto e L12 si riduce ai punti del §2.5. Se il
   commercialista sostiene la lettura per afferenza, serve sapere su quale fonte, perché le
   tre che ho letto dicono il contrario. **Il pro-rata non si tocca** — e dal 30/11/2026
   tre casi di `ivaProRata.test.ts` lo tengono fermo: cambiarlo richiede cancellarli, cioè
   dirlo a voce alta.
2. **Le operazioni escluse / non soggette**: l'azienda ne fa? Se sì, l'imposta afferente va
   sottratta prima del pro-rata (art. 19 c. 2 e c. 4) e serve il criterio oggettivo di
   imputazione. Questo pezzo si può fare subito, con una risposta breve.
3. **Esenti o imponibili occasionali**: è il caso in cui il pro-rata *non* opera e torna
   l'utilizzazione specifica (circ. 328/E par. 3.3). Succede, in edilizia?
4. **Chi, in azienda, deve poter cambiare la classificazione degli acquisti**, se mai
   servirà. La bozza mette la stessa porta della detraibilità
   (`fiscalita_verifica_scrittura`): va bene?
5. **L'autorizzazione UE e le categorie dell'art. 17-ter**: enti pubblici economici,
   fondazioni partecipate al 70% e società partecipate al 70% senza controllo non compaiono
   nel testo della deroga UE. Si applica lo split payment a una cessione verso uno di questi
   enti, o no?
6. **La percentuale provvisoria di chi inizia l'attività** (art. 19 c. 5, terzo periodo) va
   «determinata presuntivamente»: chi la determina, e il prodotto deve proporla o chiederla?
   Oggi la chiede, perché non c'è un anno precedente da cui dedurla (§6.3).
7. **Dove è finita, nel Testo unico, l'esclusione del pro-rata per lotto, lotterie e
   concorsi pronostici** (oggi art. 19 c. 5, quarto periodo). Irrilevante per l'edilizia, ma
   se qualcuno la cerca non la trova.
8. Confermare contro quale **versione delle istruzioni LIPE** validare: ho letto quelle
   approvate col provvedimento del 14 marzo 2024 e non ho trovato una versione 2026.

---

## 5. Note per chi pubblica

- Le due migrazioni sono applicate in produzione e **riallineate** al nome del file:
  `20290726100000` e `20290726110000`, verificato nel registro.
- Quello che è passato da `apply_migration` è lo **stesso SQL** dei due file, con le sole
  intestazioni di commento accorciate: il file nel repository è la versione per intero, ed è
  lui la fonte. Rigiocarlo è comunque un no-op, per le guardie di idempotenza.
- Entrambe sono **idempotenti**: si rigiocano senza fare niente, e lo verifica anche la prova
  (il blocco del registro si applica due volte).
- Entrambe correggono le funzioni di produzione per **sostituzione testuale**, con la guardia
  che ferma la migrazione se un punto non è più quello atteso. Chi tocca
  `liquidazione_iva_periodo`, `liquidazione_iva_righi`, `iva_riepilogo_registri` o
  `auto_create_scadenza_from_invoice` dopo di me faccia lo stesso, e sappia che le mie
  guardie si accorgeranno del cambiamento invece di scrivere una funzione a caso.
- `20290726110000` contiene un **UPDATE sui dati** di un'azienda vera (cinque righe di
  `scadenze`). È scoped, reversibile a mano e con i timeout in testa, ma è bene saperlo prima
  del push.
- La prova dell'interfaccia (`riepilogoRegistriIva.test.tsx`) in un worktree passa solo con la
  copia usa-e-getta di `vitest.config.ts` (alias `react`/`react-dom` + `deps.inline` di
  `@tanstack/react-query`): è la trappola già scritta nelle note del lotto 2, non un difetto
  di questo lavoro. Con quella copia: 6/6.

---

## 6. I tre interventi del §2.5, dopo la conferma

Confermato che il pro-rata resta su tutta l'IVA degli acquisti, restavano tre cose che il
§2.5 dava per applicabili senza aspettare nessuno. Le ho prese una per una, con lo stesso
metro: fonte primaria, o non si fa.

### 6.1 L'ordine indetraibilità-poi-pro-rata — **non c'era niente da cambiare**

Il motore lo fa già, dal 30 gennaio 2029 (`20290130100000_iva_detraibilita_per_fattura`):
`acq_tutte` porta `round(imposta * detraibile_pct / 100, 2)`, cioè la quota detraibile
della riga e non l'imposta lorda, e lo fa anche per il reverse charge. Il VP5 nasce da lì,
e il pro-rata moltiplica quello.

**Misurato dal vivo su Edilizia Scavolo, transazione annullata**: un acquisto con IVA
100,00 e `detraibilita_percentuale = 40` muove il VP5 di **+40,00**; il pro-rata al 60% su
quel numero dà **24,00**. Non 36,00 (pro-rata sull'imposta lorda), non 60,00 (pro-rata al
posto dell'indetraibilità). È il prodotto delle due percentuali, come i righi VF21, VF27 e
VF37 del modello IVA.

La fonte, lo ripeto perché è più debole di quanto sembri: **non esiste una circolare
sull'ordine**. C'è la meccanica del modello IVA approvato con provvedimento del Direttore
dell'Agenzia, ed è prassi dichiarativa, non un chiarimento interpretativo. Il nostro
comportamento la segue.

Quindi: nessuna riga di codice. Quello che ho aggiunto è la **prova** — perché un
comportamento giusto e non provato è un comportamento che il prossimo cambia per sbaglio.

### 6.2 Le operazioni escluse — **non l'ho fatto, e correggo quello che avevo scritto**

Nel §2.5 avevo scritto che questo era «l'unica parte di L12 che si può applicare senza una
risposta». Andandoci a lavorare mi sono accorto che non regge, per due ragioni.

**L'aritmetica c'è già.** Sottrarre, prima del pro-rata, l'imposta afferente a operazioni
escluse è esattamente ciò che `detraibilita_percentuale` fa oggi: in tutto con 0, per quota
con una percentuale. L'ho misurato al §6.1. Un campo nuovo non cambierebbe nessun numero.

**Quello che manca è la classificazione, e nessuno l'ha decisa.** Per sottrarre l'imposta
«afferente a operazioni escluse» bisogna sapere quali acquisti lo sono — che è la stessa
domanda aperta del pro-rata, in un'altra forma. E la mia stessa domanda 2 al §4 chiede
ancora se l'azienda faccia operazioni escluse: non lo so.

Aggiungere ora un secondo campo con la stessa aritmetica del primo creerebbe **due modi di
dire la stessa cosa** su un dato fiscale — e il doppio modo è come i numeri si disallineano:
chi scrive 0 nella detraibilità e chi scrive «afferente a escluse» ottengono lo stesso VP5
ma due registri diversi.

C'è una cosa vera che resta scoperta, e la scrivo invece di risolverla: l'art. 19 c. 4
chiede che la quota indetraibile sia «determinato secondo criteri oggettivi, coerenti con
la natura dei beni e servizi acquistati». Oggi `detraibilita_percentuale` è un numero libero
senza un motivo registrato: il numero è giusto, la sua giustificazione non è scritta da
nessuna parte. Registrarla è una cosa da fare, ma è una decisione di prodotto che ha bisogno
delle categorie, non una correzione fiscale. **Resta ferma**, invece, l'indetraibilità
specifica dell'imposta sui beni e servizi usati *esclusivamente* per le operazioni esenti
escluse dal rapporto (art. 19-bis c. 2, ultimo periodo), che è un'altra fattispecie ancora.

### 6.3 Percentuale provvisoria e definitiva, col conguaglio — **fatto**

`20290726120000_iva_pro_rata_provvisoria_definitiva`. Questo non dipende da nessuna
risposta: è **testo di legge**, art. 19 c. 5 secondo periodo DPR 633/72, letto su Normattiva
(dal 2027 art. 56 c. 5 del Testo unico, dove il periodo è riprodotto parola per parola):

> «Nel corso dell'anno la detrazione è provvisoriamente operata con l'applicazione della
> percentuale di detrazione dell'anno precedente, salvo conguaglio alla fine dell'anno.»

Fino a oggi la tabella aveva un campo solo, `pro_rata_percentuale`, e **nessuno sapeva se
dentro ci fosse la provvisoria o la definitiva**. Da qui sono due:

- `pro_rata_percentuale` — quella **applicata** nelle liquidazioni dell'anno;
- `pro_rata_definitivo_percentuale` — quella **definitiva** dell'anno, dalla dichiarazione.
  Non entra nelle liquidazioni dell'anno a cui si riferisce: propone la provvisoria
  dell'anno dopo e determina il conguaglio.

`iva_pro_rata(azienda, anno)` dice quale percentuale si applica **e da dove viene**
(`fonte`: `anno` o `definitiva_anno_precedente`), e l'avviso della liquidazione lo riporta:
una percentuale applicata senza che nessuno sappia se è provvisoria o definitiva è il modo
in cui un conguaglio si dimentica. L'avviso dice anche, ora, che la percentuale si applica a
**tutta** l'IVA degli acquisti del periodo — così la prossima persona non deve rifare la
ricerca che ho fatto io.

`iva_pro_rata_conguaglio(azienda, anno)` somma **periodo per periodo**, non sull'anno:
`round` su dodici mesi non dà lo stesso numero di un `round` sull'anno, e il conguaglio deve
confrontarsi con quello che si è detratto davvero.

**Misurato dal vivo su Edilizia Scavolo, transazione annullata**, quattro passi:

| | esito |
|---|---|
| oggi, nessun pro-rata | `percentuale` nulla, `fonte` nulla — non si inventa niente |
| definitiva 2025 = 65% | 2026 applica **65%**, fonte `definitiva_anno_precedente` |
| provvisoria 2026 = 70% | 2026 applica **70%**, fonte `anno`; la proposta 65% si vede ancora |
| definitiva 2026 = 80% | IVA acquisti dell'anno 118.950,09 · con la provvisoria 83.265,06 · con la definitiva 95.160,07 · **conguaglio +11.895,01** |

Il conguaglio va nella dichiarazione IVA annuale (righi VF34 e VF37), non nella LIPE: il
prodotto produce il numero e lo dice, non lo mette in un rigo. E non è la rettifica
dell'art. 19-bis2 c. 4, che è l'istituto pluriennale sui beni ammortizzabili (L13) — la
funzione lo scrive nella propria nota, perché i due si confondono facilmente.

**Il terzo periodo dell'art. 19 c. 5 non è automatizzato**: chi inizia l'attività usa una
percentuale «determinata presuntivamente», e chi la determina con quale criterio è una
domanda al commercialista (§4). Chi inizia l'attività compila a mano, come prima, e nessuna
proposta gli arriva da un anno precedente che non esiste.

A video: in Impostazioni IVA il campo «Pro-rata definitivo dell'anno (%)» accanto a quello
della provvisoria. Due frasi nuove, tradotte in tutte e otto le lingue dell'ufficio —
`ImpostazioniIVA.tsx` è in `BLOCCHI_UFFICIO`, quindi il cricchetto le avrebbe pretese.

Prove: `src/test/logic/ivaProRata.test.ts`, 19 casi. Fra questi, tre che esistono per
difendere la conclusione del §2 — **la base del pro-rata è il VP5 intero**: se qualcuno
reintroducesse le quote per afferenza, `vp5_promiscuo` o `afferenza` nel testo della
sostituzione, quei casi diventano rossi.
