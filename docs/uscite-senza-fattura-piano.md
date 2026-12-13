# Uscite senza fattura: piano di miglioramento

Scritto l'11/12/2026. Richiesta: il popup di un'uscita senza fattura deve essere completo come
quello della fattura ricevuta (cambia ciò che cambia); conto di costo, commesse, mezzi si
modificano da lì; nella pagina Fatture ricevute le uscite si filtrano e si vedono per bene.

## 1. Com'è oggi

- `UsciteSenzaFattura.tsx` (421 righe): pillola «Uscite senza fattura N» → finestra con elenco
  semplice (nessun filtro, ricerca, ordinamento, selezione) → clic su una riga → dettaglio povero
  (conto, imponibile, tabella ripartizione, note, allegati, Elimina/Modifica). Tutto il resto si
  cambia solo dal modulo «Modifica», che esiste ed è completo (conto, commesse con quote,
  mezzo, fornitore, scadenza, pagata, note, file).
- Dati: `company_costs` con `senza_fattura = true`. Un costo nato dalla banca porta in `notes`
  il segno `[BANCA:<uuid movimento>]` (`chiudi_movimento_senza_fattura`).
- I pagamenti di un costo hanno già tutto: `dettaglio_pagamento_costo`, `ExpensePaymentDialog`
  (inline), `pagamenti_banca_candidati_costo`, «Togli pagamento». Funzionano per qualunque
  `company_costs.id`, fattura o no.

## 2. Cosa ha la fattura e manca al costo

| Fattura | Costo senza fattura oggi | Lotto |
|---|---|---|
| Fornitore (con tipo) | solo nell'elenco | 1 |
| Conto di costo cambiabile dal dettaglio | solo scritta | 1 |
| Commessa / «Ripartisci imponibile» con quote | tabella in sola lettura | 1 |
| Mezzi | assente nel dettaglio | 1 |
| Pagamenti e residuo, movimenti, «Registra pagamento», banca | solo «Pagata / Scadenza» | 1 |
| Origine banca (movimento da cui nasce) | nota con uuid in chiaro | 1 |
| Importi: imponibile, IVA, totale | solo imponibile | 1 |
| Allegati | c'è | — |
| Note interne | note del modulo, non modificabili inline | 1 |
| Verifica / contabilizzazione | assente (nessuna colonna) | 3 |
| Collegamento a una fattura vera arrivata dopo | solo avviso nel modulo | 3 |
| Storico modifiche | assente | 4 |

## 3. Cosa non va nell'elenco

Nessun filtro (mese, conto, commessa, origine, pagata/da pagare, da classificare, senza commessa),
nessuna ricerca, ordinamento fisso, nessun totale filtrato, nessuna selezione multipla né azione in
blocco (conto/commessa a molte commissioni bancarie insieme). La finestra è stretta (`max-w-2xl`).
Sul telefono la pillola è nascosta (`max-md:hidden`).

## 4. Lotti

### Lotto 1 — Dettaglio completo e modificabile (valore massimo)
- **Cambia:** nuovo `DettaglioUscitaSenzaFattura` con la stessa impostazione della fattura:
  intestazione (descrizione, data, badge «Senza fattura» e «Da banca»), «A cosa è collegata»
  (fornitore, conto di costo, commessa/ripartizione, mezzo) con modifica inline di conto,
  commessa/quote, mezzo, fornitore; riquadro «Pagamenti e residuo» riusando
  `ExpensePaymentDialog inline` e `dettaglio_pagamento_costo`; importi (imponibile, IVA, totale);
  origine banca; note; allegati; Elimina/Modifica come prima.
- **Logica:** `src/lib/costi/dettaglioUscita.ts` (puro, con test): origine banca dalle note,
  totale con IVA, righe di ripartizione, salvataggio parziale (solo la colonna cambiata) con
  controllo di concorrenza su `updated_at`.
- **File:** `UsciteSenzaFattura.tsx`, nuovo `DettaglioUscitaSenzaFattura.tsx`,
  `lib/costi/dettaglioUscita.ts`, dizionari otto lingue.
- **Rischi:** una modifica di commessa sposta costi e margini: si usa `quoteCommesse` (stessa
  regola del modulo) e si invalidano le stesse chiavi di `aggiornaCosti`. RLS: UPDATE di
  `company_costs` col `.select("id")` (mai `*`).
- **Prove:** test unitari della logica; test UI del dettaglio (modifica conto, commessa, mezzo,
  pagamento); prova SQL come utente vero su Demo 2 in transazione annullata (UPDATE con RETURNING
  dei campi modificati e `dettaglio_pagamento_costo`).

### Lotto 2 — Elenco con filtri, ricerca, totali
- **Cambia:** finestra larga; ricerca testuale (descrizione, fornitore, riferimento, commessa);
  filtri: anno/mese, conto, commessa (con «senza commessa»), origine (banca / a mano), pagamento
  (pagate / da pagare), «da classificare» (conto «altro» o vuoto); ordinamento per data, importo,
  descrizione; totale e conteggio del filtrato; ricordo dei filtri (come «Memoria filtri elenchi»).
- **Logica:** `src/lib/costi/filtriUscite.ts` puro, con test.
- **Rischi:** 373 righe oggi, ma crescono: filtri lato client sulle righe già caricate
  (`tutteLePagine`); se si superano le ~3000 righe, passare al server.
- **Prove:** test logici dei filtri; test UI.

### Lotto 3 — Azioni in blocco e collegamento alla fattura vera
- **Cambia:** selezione multipla nell'elenco; «Assegna conto», «Assegna commessa»,
  «Assegna mezzo», «Segna come classificate» a molte righe; «Collega a una fattura» che sposta
  documenti e dati sul costo della fattura ed elimina il duplicato (così non conta due volte).
- **Rischi alti:** scrittura di massa → a lotti da 100, con `lock_timeout`/`statement_timeout` se
  diventa RPC; il collegamento tocca soldi: RPC `SECURITY DEFINER` con controllo azienda, prova
  con RETURNING.
- **Prove:** prova SQL in transazione annullata su Demo 2; test dei lotti.

### Lotto 4 — Rifiniture
Storico modifiche, pillola visibile anche da telefono, esportazione CSV del filtrato, ordinamento
per colonna.

## 5. Ordine e PR

Un PR per lotto (1, poi 2, poi 3, 4 se serve). Ogni frase nuova in `t("…")` in tutte le otto
lingue; `typecheck:ci` e `lint:ci` verdi prima di ogni push. Nessun dato di aziende vere toccato:
le prove SQL su Demo Azienda 2, in transazioni annullate.

## Stato a fine lavoro (11/12/2026)

Fatto: dettaglio completo e modificabile (batch 1), filtri, ricerca, azioni in blocco e CSV (batch 2),
scorrimento tra le uscite e «dai il conto anche alle simili».

**Non fatto di proposito: «Collega a una fattura arrivata dopo».** Le uscite nate dalla banca sono già
pagate, con un movimento collegato e una riga in prima nota. Collegarle alla fattura vuol dire spostare
quel pagamento sul costo della fattura e annullare l'uscita senza contarla due volte, cioè toccare
`prima_nota_entries`, `bank_transactions.linked_cost_id` e le riconciliazioni. Esiste già
`costo_sostituisci_con_fattura`, ma funziona solo per costi **non pagati** di una commessa e **cancella**
il costo a mano (l'annullamento logico `costo_annulla` si ferma proprio davanti a un movimento di banca
collegato). Serve una RPC nuova, con prova da utente vero in transazione annullata (anche con RETURNING),
e va in un PR a parte: non si fa a occhio su soldi veri.

## Collegamento alla fattura arrivata dopo (12/12/2026)

Fatto in un PR a parte. Scelta di progetto: **nessun pagamento si sposta**. L'uscita (già pagata, con la sua
riga in prima nota e il suo movimento di banca) *diventa* il costo della fattura:

- `uscita_collega_fattura(uscita, fattura, forza)`: l'uscita smette di essere «senza fattura» e prende numero
  e data della fattura; la fattura punta all'uscita (`company_cost_id`) ed è contabilizzata. Se la fattura
  aveva già un costo suo, non pagato, quello si **annulla** con `costo_annulla` (mai cancellato); se è già
  pagato, o legato a un ordine o a un'altra uscita, si ferma e dice perché.
- Importi diversi oltre il 3% (min. 1 €): errore `IMPORTO_DIVERSO`, si forza con la spunta «è la stessa
  spesa»; la differenza resta scritta nelle note.
- `uscita_scollega_fattura(uscita)`: rimette uscita e fattura com'erano (stato di prima in
  `private.uscite_collegamenti_fattura`) e ripristina il costo annullato.
- `uscita_fatture_candidate(uscita, cerca)` propone le fatture (stesso fornitore, importo vicino);
  `uscita_fattura_collegata(uscita)` dice quale è collegata.
- Permessi: `puo_modificare_costo` e non sola lettura; funzioni chiuse ad `anon`. Provato da utente vero di
  Demo 2 in transazione annullata, con INSERT … RETURNING, collegamento, idempotenza, scollegamento, fattura
  già contabilizzata, costo pagato rifiutato, importo diverso, estraneo e anon rifiutati (42501).
- Dopo il collegamento l'uscita esce da «Uscite senza fattura» (ora ha una fattura); l'annullamento si fa dal
  toast subito dopo, o con `uscita_scollega_fattura`.
