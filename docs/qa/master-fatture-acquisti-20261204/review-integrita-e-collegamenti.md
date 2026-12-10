# Revisione indipendente: integrità e collegamenti acquisti

## Rilievi corretti nel candidato locale

1. `economiaOda.ts` usa ora rapporti BigInt invece di moltiplicazioni floating point per gli importi intermedi. Il caso prezzo10,075 / sconto fisso0,01 / IVA22 restituisce12,29, come PostgreSQL.
2. `oda_ripartisci_sconto` rifiuta una redistribuzione che cambi la quota di una riga già ricevuta, anche quando viene modificata un'altra riga.
3. La creazione atomica rifiuta metadati identità in INSERT diretto; il sigillo verifica attore, azienda, autorizzazioni, testata e righe prima di certificare la richiesta. Le verifiche native complete del sigillo restano nel rapporto dell'agente importatore.
4. Il confronto deterministico fattura/DDT/ODA verificava il prezzo del DDT quando presente, perdendo quello dell'ODA quando il DDT era senza prezzo. Ora confronta separatamente entrambe le righe già abbinate con le stesse primitive e conversioni autorizzate. La fonte ODA usa il netto canonico `line_total/quantity`; il calcolo prezzo unitario meno sconto resta il solo fallback legacy già presente in `datiRiconciliazione`. Le differenze riportano DDT oppure ODA nel motivo. Nessuna nuova associazione viene dedotta da un prezzo.
5. I suggerimenti fornitore in Fabbisogno leggono il totale netto ODA per quantità, incluso zero; una riga a prezzo pendente non offre il vecchio prezzo come confermato. `spendAnalysis.prezzoNetto` non sostituisce più un netto zero con il lordo storico. Rimane la scelta precedente del benchmark di escludere i prezzi zero: non diventano opportunità di risparmio fittizie.
6. La conferma fornitore confronta il netto canonico delle righe correnti. Per un ordine già inviato usa solo l'importo e la quantità del documento conservato nello snapshot, quando presenti; per gli snapshot storici senza importo conserva la formula precedente. Non modifica snapshot o dati inviati e non usa gli importi correnti per riscriverne il confronto.

I confronti separati evitano di applicare il prezzo di un'unità dell'ordine a un'unità diversa del DDT. L'assenza del prezzo in entrambi i documenti non produce un valore inventato. La correzione non amplia la possibilità di abbinare automaticamente quantità discordanti o consegne ambigue.

## Funzionalità esistenti riusate

- Catena fattura→DDT→ODA→commessa: `shared/acquisti/catena.ts`, `_shared/catenaFatturaServer.ts`.
- Matching deterministico righe, quantità, equivalenze e conversioni: `shared/acquisti/righe.ts`, `_shared/riconciliazioneRegole.ts`.
- Collegamenti e destinazioni DDT in fattura: `RiepilogoDdtFattura.tsx`; ricezioni e abbinamenti: `useControlloOrdiniDDT`, `useAbbinamentoBolla`.
- Report acquisti esistente: `AnalisiAcquisti.tsx` e RPC `analisi_acquisti`; costi e marginalità: `MarginalitaCantieri.tsx` / `useMarginalitaCommesse`.
- Memoria correzioni fornitore: migrazione `20290713100000`, `memoriaCorrezioni.ts`, `MemoriaCorrezioniBolla.tsx`.

## Limiti reali rispetto al master

- La memoria fornitore ricorda codice, descrizione e unità con conferma esplicita. Non costituisce un template di layout, colonne, quantità, prezzi e sconti; nel candidato finale è collegata anche al nuovo importatore ODA. Non equivale a un template geometrico di layout: il §4.7 resta coperto soltanto per le correzioni testuali confermate.
- Il dialog ODA legge catalogo e listino e permette voci libere. La ricerca storica completa su magazzino e fatture non risulta integrata nello stesso flusso.
- La pagina Analisi acquisti dichiara che rate non riportate nello scadenzario possono mancare dal relativo report. Non attestare una copertura superiore alle fonti collegate.
- Le regole qui corrette mostrano gli scarti di prezzo nelle proposte. Questo non equivale a completare tutti i controlli richiesti dal master su IVA, accessori, quantità cumulative e fatturazioni parziali.
- Nessun benchmark di produzione, test di carico, modifica a dati aziendali o attestazione di pubblicazione è stato effettuato da questa revisione.

## Verifica locale

Suite `riconciliazioneRegole.test.ts`: 16 test PASS, inclusi cinque nuovi casi su DDT senza prezzo/ODA100/fattura120, sconto netto ODA, fallback legacy, assenza ordine, quantità discordanti e riferimenti per due DDT/ODA. Verifica della famiglia con `riconciliazioneFattureAI.test.ts` e `riconciliazioneFatture.test.ts`: 56 test / 3 file PASS.

Lettori `spendAnalysis.test.ts`, `revisioniConferma.test.ts` e UI `fabbisognoFornitoriProposti.test.tsx`: 41 test / 3 file PASS. Nuove regressioni per sconti fissi/globali già inclusi nel netto, netto zero, prezzo pendente, base inviata distinta da quella corrente e fallback legacy.

## Censimento delle fonti economiche server (nessuna modifica da questa revisione)

- `marginalita_costo_oda()` e `(uuid)` usano `purchase_orders.subtotal`: ricevono il netto canonico già aggiornato dal trigger totale.
- `oda_copertura_righe()` e `(uuid)` e `magazzino_prezzo_acquisto_riga(uuid,numeric)` usano `coalesce(line_total, formula legacy)`: zero è preservato.
- `analisi_acquisti` usa `subtotal`, con fallback testata storico.
- `materiali_prezzo_da_ordine` nel testo storico `20281209200000` assegna solo unit_price meno sconto percentuale e controlla solo cambiamenti di quei campi: il corpo finale è stato verificato e il raccordo ai nuovi sconti è nella migrazione 20290811140000, con test nativi.
- Il controllo nel testo `20290504113000` legge `array_agg(i.unit_price*(1-discount_percent))`: il corpo finale è stato verificato e corretto nella stessa migrazione 20290811140000. Nessuna fattura reale è stata modificata per collaudarlo.
