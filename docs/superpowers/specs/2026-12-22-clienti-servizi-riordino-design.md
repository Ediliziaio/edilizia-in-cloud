# Clienti Servizi: riordino (approvato il 22/12/2026)

**Perché.** La pagina mescola la gestione dei clienti marketing e l'amministrazione dei
contratti, mostra gli stessi contratti in due schede e sbaglia alcuni conti.

**Approcci.** (a) Solo i cinque errori: resta la confusione. (b) Due pagine separate: una
voce in più in un menu già lungo. (c) **Scelto:** una pagina, due schede.

**Conti** (`src/components/admin/settings/contiServizi.ts`, logica pura con test)
- Un contratto annuale si propone una volta per anno contrattuale (dal mese di inizio).
- «Da incassare» somma tutti i mesi fino al corrente, contratto per contratto: un
  incasso in eccesso su uno non copre il debito di un altro.
- «Incassato nel mese» segue la data di incasso, se c'è, altrimenti il mese di competenza.
- Lo stato di un incasso si ricava dagli importi.
- Gli scaglioni si calcolano allo stesso modo in chiusura mese e nel registro incassi.
- La chiusura del mese si ferma se una lettura fallisce e non riscrive mai l'incassato.

**Pagina**
- «Clienti e contratti» (predefinita): una riga per cliente, si apre sui contratti; prima
  chi deve pagare. Riquadri fissi: clienti attivi, ricorrente, incassato, da incassare.
- «Risultati marketing» (`?vista=marketing`, e sempre con `?scheda=` / `?report=`): la
  console esistente, con i suoi numeri.
- Pausa, chiusura ed eliminazione nel menu «⋯». Con incassi registrati non si elimina.

**Fuori.** Nessuna migrazione, nessuna modifica alla console marketing, niente push.

## Secondo giro (22/12): registro dei pagamenti

L'elenco espandibile non convinceva. La scheda è ora una griglia clienti × mesi
(`RegistroPagamenti`): si vede chi ha pagato e chi no, si segna l'incasso dalla
casella (`CasellaMese`, con «Annulla»), il nome apre la scheda coi contratti
(`SchedaClienteServizi`). I calcoli restano in `contiServizi`.
