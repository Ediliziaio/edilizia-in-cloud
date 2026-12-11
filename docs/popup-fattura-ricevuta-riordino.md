# Popup «Fattura ricevuta»: riordino estetico (11/12/2026)

Richiesta: «come potresti migliorarlo a livello estetico?», tenendo tutte le funzioni.

## Problemi veri visti

1. **Nessuna sintesi**: per capire «com'è messa questa fattura» (verificata? nei costi? da pagare? quando?) si leggono righe sparse in due colonne.
2. **Elenco «da verificare» lungo e ripetitivo**: una riga per ogni riga della fattura («Riga 3 · SPESE IMBALLO · 38 in fattura, 0 ricevuti…»), 14 righe quasi uguali; «Conferma verifica» finisce in fondo, fuori vista. «Apri DDT» sottolineato e blu ripetuto 14 volte rumoreggia.
3. **DDT detti due volte**: i chip dei DDT collegati e, subito sotto, la stessa lista come «Apri DDT DDT-…».
4. **Pagamenti**: Dovuto/Pagato/Residuo sono tre numeri uguali tra loro; non si vede a colpo d'occhio quanto è stato pagato.
5. **Avvisi arancioni sovrapposti**: «Da controllare» (anomalie), «Da verificare prima del pagamento», «Prezzi in commessa da confermare», «Ci sono registrazioni storiche…», ognuno col suo riquadro.

Già a posto (non toccato): testata e barra azioni restano ferme durante lo scroll (`commessa-modal-body` scorre, intestazione e footer no); il layout è già a due colonne e a una sola sotto i 900 px.

## Cosa cambia (solo presentazione)

| Cosa | Dove | Effetto |
|---|---|---|
| Riga di chip sotto la testata: Verifica, Nei costi, Pagamento, Scadenza | `StatoFatturaChip.tsx` + `RiepilogoFatturaRicevuta.tsx` | Stato in un colpo d'occhio, verde/ambra; stesse stringhe già tradotte (nessuna frase nuova). |
| Righe «da verificare» con stessa descrizione e unità → una voce che si apre («SPESE IMBALLO ×3 · 80 in fattura, 0 ricevuti, 80 da verificare pz»); oltre 6 voci l'elenco scorre in un riquadro alto 16 rem; «Apri DDT»/«Apri ordine» più piccoli e senza sottolineatura fissa | `DettagliVerificaPagamento.tsx` (usato anche da `EccezioniOperative`) | 14 righe diventano ~6; i dettagli restano a un clic. |
| «Conferma verifica» / form motivo appiccicato al fondo del riquadro | `VerificaPrimaDelPagamento.tsx` | Sempre raggiungibile anche con l'elenco aperto. |
| DDT collegati come chip con bordo; «N di M DDT collegati» è un `<details>` chiuso che contiene i link «Apri DDT …» | `CollegamentiFattura.tsx`, `RiepilogoDdtFattura.tsx` | Niente doppione; i link restano a un clic. |
| Barra pagato/dovuto sotto Dovuto/Pagato/Residuo (`role=progressbar`) | `ExpensePaymentSummary.tsx` (usato anche da `ExpensePaymentDialog`) | Avanzamento visibile. |

## Non fatto, perché tocca la logica o è troppo largo per questa PR

- **Un solo pannello «Da sistemare» con contatore** che raccoglie anomalie, verifica prima del pagamento, DDT/prezzi da confermare: ogni avviso nasce da una query diversa dentro il suo componente (`VerificaPrimaDelPagamento`, `RiepilogoDdtFattura`, anomalie del documento). Raggrupparli vuol dire alzare le query in un hook condiviso: cambio di struttura, da fare a parte.
- **Sezioni richiudibili con memoria della scelta** (localStorage per sezione) e **stato «DDT 6/7» tra i chip**: il conteggio DDT vive in `CollegamentiFattura`/`RiepilogoDdtFattura`, non nel riepilogo.
- **Prossima scadenza evidenziata come scheda a parte** nel riquadro Pagamenti: la scadenza è già tra i chip; spostare la riga significherebbe toccare `ScadenzaAMano` e le rate.
- Stati di caricamento/vuoti, tastiera e responsive: già presenti (skeleton, «Nessuno», layout a una colonna); non cambiati.

## Coordinamento

La sessione `uscite-senza-fattura` sta rendendo uguale il popup del costo senza fattura: i pezzi condivisi (`ExpensePaymentSummary`, `DettagliVerificaPagamento`, `StatoFatturaChip`) sono componenti piccoli e riusabili con diff contenuto; nessuna rifattorizzazione delle sezioni «Collegamenti» e «Pagamenti e residuo» (ancora dentro `RiepilogoFatturaRicevuta.tsx`), per non confliggere.
