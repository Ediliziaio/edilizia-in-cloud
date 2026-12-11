# Pagamenti ai fornitori: quando una rata è pagata, e come si parte con un'azienda nuova

Scritto l'11/12/2026, dopo il caso di un'impresa cliente che vedeva 1,87 milioni «da pagare»
mentre il debito vero era una frazione. Questo documento descrive la logica da costruire. I
difetti di oggi sono descritti in fondo.

## 1. Il difetto di fondo

Oggi «pagata» è **una scritta**, non un fatto. La mettono in tanti punti, e ciascuno la mette o
la toglie senza guardare cosa la prova:

- `company_costs.is_paid`, propagato alle rate da `costo_allinea_rate_fornitori`;
- `fatture_ricevute.pagata_il`, che da sola fa dire «Saldata» alla fattura;
- `rate_fornitori.stato`, scritto una volta sola nel momento dell'abbinamento in banca;
- `crea_rate_fornitore`, che fa nascere le rate copiando `is_paid` del costo;
- le scritture in blocco degli import (il 04/11, l'11/11 e il 19/11, su quell'azienda, centinaia
  di righe senza utente).

Ognuno di questi punti ha ragione da solo, ma insieme si contraddicono: la fattura dice
«pagata», la rata «da pagare», la banca ha il movimento. E l'esito **dipende dall'ordine** in
cui arrivano le cose: fattura prima o dopo la banca, registrata subito o dopo, rate rigenerate o
no.

Su tutte le aziende, al 11/12: 1.457 rate pagate, e solo 60 hanno un movimento di banca
abbinato. Il resto è una scritta.

## 2. La regola unica

**Lo stato di una rata non si scrive: si calcola dalle prove, ogni volta che una prova cambia.**
Non conta l'ordine in cui arrivano fatture, banca e registrazioni: con le stesse prove esce lo
stesso stato.

Le prove, in ordine di forza:

| Prova | Da dove arriva | Come appare |
|---|---|---|
| **Banca** | movimento abbinato alla rata, alla fattura o alla distinta che la contiene | Pagata · banca |
| **Cassa o carta** | prima nota di cassa, estratto della carta di credito | Pagata · cassa / carta |
| **Apertura** | elenco dei debiti aperti al giorno di avvio (scadenzario del commercialista) | Pagata prima dell'avvio |
| **Dichiarazione** | una persona la segna pagata (chi, quando, perché) | Segnata pagata · da verificare |
| **Chiusura documentale** | nota di credito, compensazione | Stornata / compensata |
| nessuna | — | Da pagare, oppure Scaduta senza pagamento |

Regole:

1. **Pagata** quando le prove coprono l'importo della rata, con 1 centesimo di tolleranza. Una
   rata da 0,00 € è chiusa.
2. Un pagamento arrivato **sulla fattura** si distribuisce sulle sue rate in ordine di scadenza.
3. La rata si **ricalcola** quando si abbina o si toglie un movimento, quando cambia l'importo,
   quando le rate si rigenerano, quando la fattura si registra, quando arriva l'apertura. Mai
   più «lo stato deciso nell'istante dell'abbinamento».
4. **Riaprire non cancella le prove.** «Riapri» toglie una dichiarazione, mai un movimento di
   banca. Una rata coperta dalla banca non torna «da pagare».
5. Costo e fattura si leggono dalle rate, non il contrario: tutte le rate chiuse ⇒ costo pagato,
   fattura saldata. `is_paid` e `pagata_il` diventano conseguenze, non comandi.
6. **Niente «pagata» senza la sua prova.** Una scrittura in blocco che segna pagato senza fonte
   va rifiutata, come già fa `costi_pagati_in_blocco_senza_utente` sui costi.

### Segnare pagata a mano: sempre con il conto

Chi segna pagata dichiara **con cosa** ha pagato: il conto (corrente, carta, cassa), il metodo
(proposto dalla rata: RiBa, RID, bonifico…) e la data. Da lì:

- **Conto corrente con estratto caricato, data dopo l'avvio.** Non è ancora una prova: è un
  pagamento «in attesa della banca». Il sistema cerca il movimento su quel conto (stesso
  importo, data vicina) e lo abbina da sé. Se dopo qualche giorno non c'è, lo dice.
- **Cassa.** Va in prima nota di cassa: è la prova.
- **Carta.** È in attesa dell'addebito della carta.
- **Data prima dell'avvio.** È una dichiarazione, o rientra nell'apertura.
- **RiBa.** Non serve segnarla: la chiude la distinta.

Oggi non è così (11/12/2026):
- Dal costo («Registra pagamento», `ExpensePaymentDialog`) il conto viene chiesto. Se ce n'è
  uno solo lo sceglie da sé. Se non ce n'è nessuno, il movimento va su «Banca», senza conto.
- Da «Segna pagata» su una fattura ricevuta, sia la pastiglia sia le azioni in blocco, si
  chiede **solo la data**. `registra_saldo_fattura_ricevuta` chiama `registra_pagamento_costo`
  con il conto vuoto e il metodo **«bonifico» fisso**, anche per una RiBa. Il movimento compare
  come «Conto non indicato» e la riconciliazione non sa su quale conto cercarlo.
- Se la fattura non è registrata, resta solo la data su `pagata_il`: una scritta senza niente
  dietro.

## 3. Il giorno di avvio

Ogni azienda ha una **data di avvio**: il primo giorno da cui la banca è completa, per tutti i
conti che usa per pagare i fornitori. Si calcola dagli estratti caricati e si può correggere a
mano.

- **Dopo l'avvio la banca è la fonte.** Una rata scaduta senza movimento non è pagata: è
  «Scaduta senza pagamento». È un avviso vero: o va pagata, o è stata pagata in un modo che il
  sistema non vede ancora (carta, contanti, un conto non collegato).
- **Prima dell'avvio la banca non può provare niente.** Il sistema non deve tirare a
  indovinare. La rata è «Da verificare (prima dell'avvio)» finché non arriva un'apertura o una
  dichiarazione.
- Nei totali, **«da verificare» non si somma al debito**. Si mostra a parte, con il suo
  importo. È esattamente quello che è mancato al cliente: 880.000 € di pregresso sommati come
  debito certo.

## 4. Le situazioni all'avvio di un'azienda nuova

Cosa ci dà il cliente, e cosa fa il sistema in ciascun caso.

| # | Il cliente ci dà | Cosa fa il sistema |
|---|---|---|
| A | Solo le fatture (XML dal cassetto fiscale) | Rate scadute: «da verificare», fuori dal debito. Rate a scadere: «da pagare». Gli chiediamo l'elenco dei debiti aperti (situazione B). |
| B | Fatture + debiti aperti a una data (scadenzario del commercialista, Excel) | **Apertura**: le rate scadute prima di quella data che NON sono nell'elenco diventano «Pagata prima dell'avvio». Quelle nell'elenco restano aperte. Le differenze di importo si mostrano. |
| C | Fatture + estratto conto da una data | Data di avvio = inizio dell'estratto. Dopo: abbinamento automatico. Prima: come A o B. |
| D | Fatture + estratto conto che copre tutto il periodo | Tutto si prova con la banca. Le rate scadute senza movimento sono «Scaduta senza pagamento» e vanno guardate una per una. |
| E | La banca arriva **prima** delle fatture | Quando arriva una fattura, il sistema cerca da sé fra i movimenti non abbinati e le distinte (RID con lo stesso importo, distinte che contengono la scadenza). Non solo quando arriva la banca. |
| F | Fatture importate oggi e registrate dopo | Le rate, quando nascono, ereditano le prove già agganciate alla fattura. |
| G | Pagamenti dal gestionale precedente (export della tesoreria) | Entrano come prove con la loro fonte («gestionale precedente»), non come bandierine. |
| H | Fatture segnate pagate a mano, senza altro | Sono **dichiarazioni**: valgono come pagate ma sono elencate in «da verificare», con chi le ha segnate. |

E per metodo di pagamento:

| Metodo | Come si prova |
|---|---|
| RiBa | Una distinta = un movimento per tante rate. Esatto se c'è l'elenco effetti della banca (file CBI o PDF). Senza: scadenza + somma degli importi, come oggi in «Distinte da abbinare». |
| RID / SDD | Un movimento per fattura, la causale porta il creditore. Attenzione ai RID cumulativi (Telepass, Autostrade): un movimento per più fatture. |
| Bonifico | Un movimento, la causale porta fornitore e numero. Può pagarne più di una. |
| Carta | In banca c'è l'addebito mensile della carta: serve l'estratto della carta, oppure il singolo addebito si abbina dentro il mensile. |
| Contanti | Prima nota di cassa. |
| Assegno | Movimento all'incasso dell'assegno, con data diversa dalla scadenza. |
| Nota di credito / compensazione | Chiude la rata senza banca (esiste già: «stornata»). |

## 5. I difetti trovati l'11/12/2026

Su quell'azienda, 70 rate pagate dalla banca risultavano ancora aperte (circa 182.000 €).

1. **Fattura registrata dopo il pagamento** (57 rate, 116.478,93 €).
   `contabilizza_fattura_ricevuta` crea il costo sempre con `is_paid = false`. Poi
   `crea_rate_fornitore` fa nascere le rate «da pagare», copiando il costo. Non guarda né
   `pagata_il` della fattura né i movimenti già agganciati alla fattura (prova, ricevuta). Le
   fatture erano state importate il 04/11, abbinate alla banca il 18/11 e registrate il 19/11.
2. **La riapertura cancella anche i pagamenti veri** (5 rate, circa 18.000 €).
   `riapri_pagamenti_segnati` riapre il costo. `costo_allinea_rate_fornitori` allora rimette «da
   pagare» tutte le rate pagate di quel costo, anche quelle coperte dalla banca, e toglie
   `pagata_il` alla fattura anche se c'è il movimento. Il 27/11 ha riaperto 272 rate, 7 delle
   quali con un movimento sulla rata.
3. **Lo stato si decide solo nell'istante dell'abbinamento** (8 rate, circa 47.600 €).
   `fornitore_registra_quota_banca` chiude la rata solo se `importo = residuo` in quel momento.
   - Una fattura abbinata quando aveva una rata sola e poi divisa in due: la prima metà è
     coperta, ma resta aperta.
   - Un movimento da 18.100,00 € su una rata da 18.100,01 €.
   - Una rata da 0,00 €.

**Esposte ma non ancora colpite:**
- un'azienda con 2.151 fatture segnate pagate a mano e non registrate: alla registrazione
  nascerebbero 2.151 debiti falsi;
- un'altra con 7 fatture abbinate alla banca e non registrate.

**Non era un difetto:** le seconde rate delle fatture divise in due, con la prima pagata, sono
dentro distinte RiBa non ancora abbinate.

## 6. Piano

**Stato all'11/12/2026: lotto 1 fatto e in produzione** (migrazioni `20290901800000`,
`20290901810000`, `20290901820000`, `20290901830000`, `20290901840000`). Le rate già sbagliate restano come sono finché non si
sistemano azienda per azienda, punto 5.
- `private.rate_costo_copertura(costo)` dice quanto di ogni rata è coperto e da quando.
- Trigger differiti su `rate_fornitori` e `bank_reconciliations` chiudono le rate coperte.
- `costo_allinea_rate_fornitori` non riapre ciò che la banca copre.
- Guardiano: `private.v_rate_coperte_ma_aperte`, `ops_rate_coperte_ma_aperte()` nel rapporto
  del mattino, `src/test/security/rateStatoDalleProve.test.ts` in `test:critical`.
- «Segna pagata»: `registra_saldo_fattura_ricevuta_con_conto`, finestra con data, metodo e conto
  (`SegnaRicevutaPagataDialog`, `SceltaPagamentoRicevuta`), anche in blocco.
- Con un conto corrente scelto, se su quel conto c'è **una sola** uscita dello stesso importo
  entro 10 giorni, non ancora abbinata, si abbina da sola come prova del pagamento
  (`20290901830000`). Due uguali o nessuna: resta alla tesoreria, che quando il movimento arriva
  lo propone con la regola R-GIA-PAGATA. «Togli il pagamento» toglie anche l'abbinamento fatto
  dal saldo (`annulla_saldo_fattura_ricevuta_con_banca`, `20290901840000`); quello fatto a mano
  in tesoreria si toglie dalla tesoreria.
- Sistemazione dati dell'11/12: 78 rate chiuse con `private.rate_costo_chiudi_coperte`
  (Vulcano 76, URBAN VISION 2). Il guardiano è tornato a zero.

1. **Regola unica.**
   - Una funzione che calcola lo stato di una rata dalle prove, chiamata dai trigger su
     abbinamenti, rate e fatture.
   - Correzione dei tre difetti.
   - Il guardiano «rate coperte da prove ma aperte», che deve restare vuoto: un test in
     `test:critical` e una riga nel rapporto del mattino.
   - «Segna pagata», da sola e in blocco: il conto è obbligatorio e il metodo viene dalla rata,
     non più «bonifico» fisso. Con un conto corrente, il pagamento resta in attesa della banca
     finché il movimento non si abbina.
2. **Data di avvio e totali separati.** Data di avvio per azienda. Stato «da verificare (prima
   dell'avvio)». Debito accertato e da verificare mostrati a parte in scadenzario, cruscotto e
   fatture ricevute.
3. **Apertura.**
   - Import dell'elenco dei debiti aperti a una data (Excel del commercialista), con anteprima
     delle differenze.
   - In alternativa, una dichiarazione guidata: «tutto ciò che è scaduto prima del X è pagato,
     tranne questi».
4. **Abbinamento da entrambi i lati.**
   - Quando arriva una fattura si cercano movimenti e distinte già presenti.
   - Elenco effetti RiBa dal file della banca.
   - Estratto della carta di credito.
   - RID cumulativi.
5. **Sistemazione dei dati**, con la stessa funzione del punto 1, azienda per azienda, prima
   l'anteprima e poi la scrittura su conferma.
