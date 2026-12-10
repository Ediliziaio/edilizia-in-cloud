# Simulazioni analisi costi e popup — 2 dicembre 2026

## Ambito

Solo localhost, Demo Azienda 2, scenari inventati e persistenza nel PostgreSQL QA locale. Il provider Silvio configurato viene chiamato realmente dal pulsante della scheda Analisi costi. Nessun push, preview, deploy o migrazione remota.

La bozza di collaudo separata è `a1000000-0000-4000-a000-000000000095`; le bozze precedenti non vengono usate per i nuovi scenari. Fixture: `work/preventivi-simulazioni-20261202/scenari-costi-browser.json`. I costi privati sono nella tabella locale `preventivo_analisi_costi`, mai nel payload pubblico del computo.

## Modifiche visive

- Popup computo desktop: massimo 1540×900 px, con 12 px di margine minimo per lato, rispettando le dimensioni della finestra. Prima: massimo 1440×820 px.
- Intestazione: 46 px anziché 56; titolo 16 px anziché 19; avatar 28 px anziché 34. Su mobile resta a tutto schermo.
- La proposta mostra il nome della lavorazione. La lista è scorrevole entro 28dvh; conferma e annullamento restano esterni alla lista. Il comando iniziale non è duplicato sopra una proposta già pronta: la rigenerazione è insieme agli altri comandi.

## Simulazioni AI reali

| Lavoro descritto | Risposta osservata | Verifica del perimetro |
| --- | --- | --- |
| Tinteggiatura, pittura del cliente, pareti preparate | Imbianchino, consumabili, protezioni | Nessuna pittura da acquistare o preparazione aggiunta |
| Cappotto EPS 12 cm, esclusi ponteggi/demolizioni | Pannelli, collante/rasante/rete/tasselli, profili, posa | Nessun ponteggio o demolizione |
| Scavo ordinario, esclusi trasporto/smaltimento | Escavatore con operatore, assistenza, consumi | Nessun trasporto o smaltimento; consumi da verificare rispetto al prezzo del nolo |
| Impianto elettrico a corpo, quadro incluso | Materiali per linee/punti, quadro, elettricista, prove/verifiche | Prezzo a corpo conservato, nessun prezzo inventato |
| Finestre PVC, esclusa rimozione | Finestre, materiali di posa, posatore, movimentazione | Nessuna rimozione aggiunta; movimentazione da verificare nelle condizioni della fornitura |
| Guaina bituminosa, esclusi massetti/pavimenti | Guaina, primer, posatore, consumabili | Nessun massetto o pavimento aggiunto |

Le proposte sono state esaminate e annullate; non costituiscono prezzi confermati. Le risorse possono essere escluse prima di applicare la struttura. Quantità e prezzi non vengono ricavati arbitrariamente dal modello.

Ripetizione dell'impianto (settima richiesta reale): la risposta poteva sovrapporre la manodopera di cablaggio generale e del quadro. Proposta scartata. Rafforzate le istruzioni: perimetri distinti, raggruppamento della manodopera dello stesso mestiere, niente operatore o consumi già compresi in un nolo. Aggiunto richiamo breve nella revisione a escludere eventuali doppioni. Queste istruzioni riducono il rischio, senza garantire la correttezza semantica di ogni risposta.

Ottava richiesta reale, istruzioni aggiornate e vista mobile: materiali per linee, quadro, frutti/placche e **una sola risorsa di manodopera comprensiva del cablaggio quadro**. Nessuna sovrapposizione osservata in questa risposta. Proposta annullata senza applicazione. Totale: **8 richieste AI reali su 6 tipi di lavoro**, incluse le ripetizioni e la proposta scartata.

## Verifica dei conti

15 simulazioni deterministiche indipendenti in `src/test/preventivatore/simulazioniContiEdiliCosti.test.ts`: posa, cappotto, tetto, infissi, impianto a corpo, scavo, squadra operai, percentuali, sconto, omaggio, costo mancante, arrotondamento, vendita assente, costi condivisi e margine/ricarico. **15/15 passate**, senza bug numerici rilevati nei casi provati.

Nel browser: ricavi 1.440 + 9.600 + 1.080 + 2.500 + 3.500 + 1.400 + 300 = **19.820 €**; IVA 22% **4.360,40 €**, totale **24.180,40 €**. Riga campione: 5 ore × 30 € = **150 €**, ricavo **300 €**, margine **150 €**. Totale costi mostrato come parziale e margine complessivo assente finché mancano sei costi.

Modifica dal popup della risorsa campione a **40 €/ora**: anteprima costo **200 €**, margine voce **100 €**, variazione **−50 €**. Conferma e salvataggio locale verificati nel browser e nella tabella privata: versione 2, prezzo 40 (`analisi-costi-browser-salvata.json`). Il ricavo non cambia e il margine complessivo resta da completare.

## Controlli

- Suite mirata combinata: **62/62 test passati** (`test-simulazioni-costi-popup.json`).
- ESLint dei TSX modificati e nuovo test: **exit 0**.
- TypeScript mirato, 196 file espliciti e dipendenze: **exit 0**.
- `git diff --check`: superato.
- Revisione indipendente: nessuna nuova regressione concreta rilevata.
- Misura browser a 1541×925: popup **1517×900**, intestazione **46 px**. Rispetto allo screenshot dell'utente (1440×820) il popup guadagna **77 px di larghezza e 80 px di altezza**, oltre ai 10 px recuperati nell'intestazione.
- Mobile 390×844: titolo della voce e comandi di revisione leggibili. Mobile basso 390×600: lista alta **168 px**, contenuto **184 px**, scorrimento effettivo fino a **16 px**; larghezza documento **390 px**, senza eccedenza orizzontale. Dimensioni temporanee ripristinate, scheda di prova chiusa, bozza originale riaperta sulla scheda Analisi costi aggiornata.
- Nessuna build completa ripetuta: queste modifiche riguardano il popup e la presentazione della revisione; la precedente build locale è documentata nella consegna precedente.
