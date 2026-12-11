# Tesoreria: addebiti RiBa / RID / distinte — ricostruzione (11/12/2026)

## 1. Il problema

Nella tab transazioni di Tesoreria la stessa cosa — «la banca ha addebitato un importo in blocco» — vive in
**tre riquadri** che si sovrappongono:

| Riquadro | Da dove legge | Che cosa dice | Perché confonde |
|---|---|---|---|
| **Uscite in banca senza documento** (`UsciteSenzaDocumentoCard`) | movimenti di banca non abbinati (`tes_classifica`) | include le distinte RiBa come «fornitore non riconosciuto → Apri la distinta» | una distinta non è «senza documento»: ha un documento (la disposizione) e delle rate; sta qui solo perché il movimento non è abbinato |
| **Distinte e addebiti da abbinare** (`DistinteDaAbbinareCard`) | `riba_quadratura_distinte` | stessi movimenti, visti con scarto («quadra/Abbina», «Guarda») | doppione del primo, con una finestra di 10 righe e nessun filtro; il testo «le rate restano aperte nello scadenzario» è **superato**: lo stato «pagata» ormai si calcola dalle prove (`rate_costo_copertura`) |
| **RiBa ai fornitori** (`RibaFornitoriCard`) | `v_riba_fornitori` (le rate) | «Passata, non registrata 354.350 €», «Segna pagate le passate» | guarda le scadenze, **non la banca**: «Segna pagate le passate» pagava 200 rate senza controllare un solo addebito; duplica la banca invece di leggerla |

Conseguenza: lo stesso 30/09 compare come movimento da 148.321 € (riquadro 1), come distinta con scarto (riquadro 2)
e come ~80 rate «passate: addebitata?» (riquadro 3). Nessuno dei tre porta in fondo: chiudere vuol dire
andare in un quarto posto (la finestra `DistintaRibaDialog`).

## 2. Il ciclo di vita reale

### RiBa passiva (ricevuta bancaria, il fornitore ci incassa)
1. Fattura del fornitore con pagamento RiBa → nascono le **rate** (`rate_fornitori`), una per scadenza.
2. Il fornitore presenta le RiBa alla sua banca; la nostra banca ci **avvisa** (stato `avvisata`, facoltativo).
3. Alla scadenza (o con 1–7 giorni di scarto: festivi, valuta) la banca **addebita in blocco** un solo
   importo per la «distinta» di quel giorno, causale tipo *RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N. 0043 DEL 30/09/26*.
   Finestra di ritiro usata dal sistema: 7 giorni dalla scadenza.
4. Riconciliazione: il movimento si abbina alle rate (`distinta_abbina`: somma al centesimo). Quando
   `bank_reconciliations` si scrive, il motore `rate_costo_chiudi_coperte` porta le rate a «pagata».
5. Differenze: **rata non nostra** (la distinta contiene effetti di altre pratiche / altra azienda),
   **importo diverso** (nota di credito, commissioni), **insoluto** (la banca restituisce l'effetto: spese
   + avviso), **rata mancante** (fattura non ancora registrata). Si trattano con `distinta_correggi`
   e il confronto con la distinta letta da Excel/PDF (`distinta-leggi-documento`).
6. Chiusura: `distinta_chiudi` pretende che non resti nulla da decidere; l'azione inversa è `distinta_disfa`.

### RID / SDD
- **Singolo** (finanziaria, leasing, telefonia): un addebito = una rata, accoppiata per importo unico.
- **Cumulativo** (Autostrade, Telepass, utenze): un addebito = più fatture/rate dello stesso fornitore;
  si chiude come una distinta, con più rate per movimento.
- Mandato SDD: l'addebito può arrivare **senza fattura registrata**; resta in coda finché non arriva il documento.

### Anticipo su fatture
Il movimento «ANTICIPO SU DOCUMENTI» non è una distinta di rate nostre: è un incasso anticipato che si
storna alla scadenza. Non va abbinato a rate fornitori; va trattato come **giroconto/finanziamento**
(`tes_classifica`, regola R-ANTICIPO). Oggi compare nel riquadro «Uscite senza documento»: ci resta.

## 3. Cosa c'è già (da riusare, non rifare)

Backend completo e **mai collegato a una pagina** (nessun riferimento in `src/`):
- `distinte_registro(azienda, dal, al, strumento, stato)` → elenco addebiti con totali; stati
  `da_abbinare | con_scarto | abbinata`; `senza_rate` per le distinte che nessuno sa spiegare. Una verità sola con
  la quadratura e il rapporto del mattino.
- `distinta_dettaglio_registro(movimento)` → testa, **effetti** (rata, fornitore, fattura, commessa, stato,
  pagata il), documenti caricati, correzioni fatte. Serve a *leggere* una distinta anche già abbinata.
- `distinte_delle_rate(azienda, rate[])` → il giro inverso: da una rata alla distinta che l'ha portata via.
- `distinte_dei_movimenti` → quali movimenti sono una distinta.
- Per *lavorare*: `distinta_proposta`, `distinta_abbina`, `distinta_disfa`, `distinta_confronto`,
  `distinta_correggi`, `distinta_chiudi`, `DistintaDocumentiArea` (Excel/PDF/contabile).

Mancano: filtro per conto, insoluti come stato, ponte nella scheda fattura/rata, abbinamento automatico guidato.

## 4. La nuova struttura: «Distinte e addebiti»

**Un solo riquadro**, due livelli.

### Livello 1 — elenco degli addebiti
```
┌ Distinte e addebiti                                    [Ri.Ba. | RID | tutti]  🔎 cerca causale/importo
│  Da abbinare 12 · 408.500 €   Con differenze 5 · 3.120 €   Abbinate 38   Senza rate 4
│  ─────────────────────────────────────────────────────────────────────────────────
│  30 set 2026  Distinta Ri.Ba.   RITIRO DISPOSIZIONE… N.0043   83 rate   148.321,05 €   ● quadra          [Abbina]
│  10 set 2026  Distinta Ri.Ba.   …N.0031                        61 rate    94.856,62 €   ▲ −481,67 €       [Apri]
│  07 set 2026  Addebito RID      FINANZIAMENTI …                nessuna rata nostra  1.593,87 €  ● senza rate [Apri]
│  …
└ Periodo: [da] [a]   (conto: lotto 2)
```
- Una riga = un movimento di banca. Stato in una parola: **Da abbinare**, **Con differenze**, **Abbinata**,
  (lotto 2: **Insoluto**). Ordine: stato (da fare per primo), poi data.
- Totali che servono a chi decide: quanto è uscito in blocco e quanto non è ancora spiegato.
- Filtri: stato (chip), strumento, periodo, ricerca nel testo/importo. Conto in lotto 2 (richiede il conto sul registro).

### Livello 2 — dettaglio distinta (finestra grande)
Testa: **La banca ha addebitato / Rate scelte (o trovate) / Differenza**, con la causale.
- *Da abbinare / con differenze* → il banco di lavoro che esiste già (`DistintaRibaDialog`):
  rate proposte, spunte, «Chiudi N rate e abbina», carica Excel/contabile, confronto effetto per effetto,
  correzioni, «Disfà».
- *Abbinata* → **vista di lettura** (`distinta_dettaglio_registro`): tabella
  **fornitore · fattura · rata · commessa · scadenza · importo · esito**, documenti caricati, correzioni
  fatte, e «Disfà l'abbinamento».
- Le differenze sono scritte in parole sopra la tabella (nostro − banca, rate senza fattura, rate
  «non nostre» da correggere), non solo come numero rosso.

### Il ponte dalla fattura / rata (lotto 3)
Nella scheda della fattura ricevuta e nello scadenzario una rata pagata da una distinta mostra
«Pagata dalla distinta del 30/09/2026 · 148.321,05 €» (da `distinte_delle_rate`) con link che apre il dettaglio.

### Cosa sparisce
- `DistinteDaAbbinareCard` → assorbita dall'elenco.
- `RibaFornitoriCard`: via il blocco «Passate, non registrate» e **«Segna pagate le passate»** (paga senza guardare la
  banca). Restano «in arrivo 30 giorni / copertura del saldo» e il menu di stato per rata (avvisata, da bloccare,
  richiamata, insoluta). La rata scaduta senza prova non è «addebitata?» ma «Scaduta, senza prova di pagamento»:
  la risposta sta nell'elenco degli addebiti.
- `UsciteSenzaDocumentoCard`: le distinte RiBa non sono più «uscite senza documento»; il chip «distinte Ri.Ba.»
  rimanda al nuovo riquadro. Restano anticipi, tributi, bonifici non abbinati.

## 5. Piano a lotti

| Lotto | Contenuto | Tocca dati? | Rischio | Prova |
|---|---|---|---|---|
| **1** | Riquadro unico `DistinteAddebitiCard` su `distinte_registro`; vista di lettura delle abbinate (`distinta_dettaglio_registro`); apertura del banco esistente per le altre; tolti i due riquadri doppi, tolto «Segna pagate le passate»; Uscite non elenca più le distinte | No (solo UI, nessuna migrazione) | basso: stesse RPC già in produzione | test componente + prova RPC come utente vero in transazione annullata + screenshot su Demo 2 |
| **2** | Insoluto come stato di distinta (da `distinta_correggi`/avviso), filtro per conto sul registro, «abbina automatica» (distinta in cui somma delle rate nella finestra = addebito al centesimo → un clic, o notturna con registro) | Sì, nuova colonna/funzione | medio: abbinare da sola scrive riconciliazioni → solo su proposte esatte, con `distinta_disfa` sempre disponibile, **mai** su aziende vere senza conferma | transazione annullata con INSERT…RETURNING (CLAUDE.md), GRANT/REVOKE anon, test su dati Demo 2 |
| **3** | Ponte dalla fattura/rata («pagata dalla distinta del…») in scheda fattura, scadenzario, costi | No (usa `distinte_delle_rate`) | basso | test UI + misura query come utente vero |
| **4** | Spezza rata / rata non nostra guidati; SDD cumulativo (più rate per addebito) con proposta per fornitore; pulizia testi vecchi | Sì | medio | idem lotto 2 |

Coordinamento: PR #341 (`fix/candidati-riba-per-data`) cambia l'ordine dei candidati in `distinta_proposta`
(migrazione 20290901700000) e non tocca `DistinteDaAbbinareCard`; la nuova card riusa `DistintaRibaDialog`,
quindi i due lavori non si pestano. Il popup «fatture pagate senza pagamento» (sessione `popup-pagati-2`)
non viene toccato; terminologia condivisa: «lascia alla distinta» = la rata sarà chiusa dall'abbinamento della distinta,
che qui si vede nel riquadro «Distinte e addebiti».

## 6. Rischi generali
- Nessun dato di aziende vere toccato: tutte le prove su Demo Azienda 2, transazioni annullate.
- Demo 2 oggi **non ha nessuna distinta** (0 movimenti RiBa/RID): per vedere la UI servono righe di prova
  (dati demo, creati nel solo ambiente di prova).
- Il registro dipende da `puo_vedere_costi`: chi non lo ha vede un riquadro vuoto → il riquadro non si mostra.
- Le funzioni plpgsql non sono controllate alla creazione (CLAUDE.md): ogni RPC nuova va chiamata davvero.
