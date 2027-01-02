/**
 * Quando il contesto esclude una procedura simile, non lasciare che una
 * seconda classificazione la rimetta davanti. Gli ID sono sempre risolti
 * nel catalogo visibile. In assenza della scheda diamo solo il controllo
 * preliminare, senza presumere che la funzione sia abilitata.
 */
export function contestoOperativo(q: string) {
  const indica = (id: string, avviso?: string) => ({ id, avviso });

  const cliente = /\b(client[ei]|anagrafic\w*|committent[ei])\b/.test(q);
  const doppio = /\b(doppion|doppia scheda|schede doppie|client[ei] dopp|client[ei] duplic|stessa partita iva|stesso codice fiscale|anagrafic\w* duplic)/.test(q)
    || (/\b(due|2|doppie|duplicate) (anagrafic\w*|clienti|schede)|\bstesso cliente/.test(q)
      && /stesso cliente|stessa persona|unir|accorp|dopp|duplic|due volte|stesso nome/.test(q)
      && /schede|anagrafic|clienti|due volte|unir|accorp/.test(q));
  const elimina = /\b(elimin|cancell|rimuov|butt)\w* (via )?(il |un |la )?(client[ei]|scheda|anagrafic)/.test(q);
  if (cliente && /fattur[ae]\b|documenti emessi/.test(q.replace(/\b(?:senza fatture|nessuna fattura)\b/g, ""))) {
    if (doppio) {
      return indica("cli-doppio-con-fatture", "Conserva le schede con fatture emesse. Controlla «Documenti / Fatture» su ciascuna e indica nelle note quale usare per i prossimi lavori. Cambiare il cliente della commessa non sposta le fatture già emesse.");
    }
    if (elimina) return { id: undefined, avviso: "La scheda ha fatture emesse? Controlla «Documenti / Fatture» prima di procedere. Se trovi documenti, conserva la scheda." };
  }

  const bozza = /\b(bozz|in coda|senza (campo|rete|internet|connessione)|offline|non (?:l |lo |ho |ancora |e |mai |riesco a )*(?:invi|mandat|spedit|partit))/.test(q);
  if (/\brap+ortin/.test(q) && bozza && !/\b(vocal|dettat|filtr|approv|rifiut|gia inviat)/.test(q)) {
    return indica("cant-telefono-bozze-invii");
  }

  const gara = /\b(gara|gare|band[oi]|appalto pubblico)\b/.test(q);
  if (gara && /\b(comput|elenco prezzi|foglio prezzi|prezzario)/.test(q)) {
    if (/aggiudicat|gara vinta|vinto/.test(q) && /commess|cantier/.test(q)) {
      return indica("guida-568", "Hai già aperto la commessa della gara? Controlla quali voci sono presenti prima di importare di nuovo il computo.");
    }
    if (/import|caric|verific|controll|confront|voci|totale/.test(q)) {
      return indica("guida-571", "Stai verificando le voci di un bando o preparando un preventivo per un cliente? Per il bando verifica con l’amministratore se hai accesso alle gare. Prima di confermare confronta quantità e totale con il documento originale.");
    }
  }
  if ((gara || /simul.*ribasso/.test(q)) && /ribasso|sconto/.test(q) && /perdita|margine|guadagn|simula/.test(q)) {
    return indica("guida-572", "Per il ribasso di gara verifica che la simulazione sia disponibile per la tua azienda. Hai già controllato i costi e il margine da conservare?");
  }

  if (/\b(autorizz|approv(?!at)|via libera|delega|dare l ok|da l ok)/.test(q)
      && /\b(spesa.*(?:tecnico|materiali)|acquist|oda\b|ordine al fornitore|ordine di spesa|ordin\w* (?:i )?materiali)|\bmateriali\b.*\b(ordin|spesa|tecnico)|\btecnico\b.*\bmateriali\b/.test(q)
      && !/ferie|assenze|permess[oi] (?:orari|retribuit)/.test(q)) {
    return indica("guida-175", "Prima di inviare l’ordine, chiedi al responsabile acquisti chi può autorizzare la spesa per quell’importo. La validazione tecnica dei materiali e il permesso di invio non dimostrano una delega di spesa.");
  }
  if (/\b(garanzia|ricambi\w*|sostituzion\w*)\b/.test(q)
      && /\b(matricol|serial|numer\w* di serie)/.test(q) && !/ritenuta/.test(q)) {
    return indica("guida-226", "Annota nella pratica la matricola del pezzo ritirato e quella del ricambio. Controlla separatamente il rientro e la nuova consegna. Se la commessa è nel cestino, fermati e verifica la destinazione.");
  }
  if (/\b(sostitu|alternativ|equivalent|(?:prodotto|modello|articolo) diverso|cambi\w* (?:il |di |l )?(?:codic|articol|prodott))/.test(q)
      && /\b(fornitor|grossist|distinta|ordinat|ordine|fornitura|prodotto (con (uno |un altro )?)?equivalente)/.test(q) && /\b(articol|prodotto|material|pezzi|distinta)/.test(q)) {
    return indica("guida-169", "Prima di cambiare articolo confronta le quantità «Ordinato», «Ricevuto» e «Da ricevere». Verifica le unità di misura e il codice in distinta e sull’ordine. Se una parte è già arrivata, conserva i riferimenti ai DDT e verifica solo il residuo.");
  }
  if (/\b(schermo|desktop|controllo remoto|assistenza (da remoto|remota))\b/.test(q)
      && /\b(assistenza|supporto|tecnico|riunione|condivisione)\b/.test(q)
      && /\b(togli|tolgo|smett|interromp|ferma|blocc|termin|chiud|finire|disattiv|non .*vedere|revoc)/.test(q)) {
    return indica("guida-557", "Quale strumento stai usando per condividere lo schermo? Chiudere la chat potrebbe lasciare attiva la condivisione. Verifica che l’indicatore di condivisione sia spento. Se hai concesso anche il controllo remoto, revocalo nello strumento usato per la sessione.");
  }
  if ((/costo previsto/.test(q) && /impegnat/.test(q) && /residuo/.test(q))
      || (/quanto (?:mi |ci )?(?:manca|resta|rimane) (?:ancora )?da spendere/.test(q) && !/preventivo|ordine|fattur|mensile|personale|pubblicit/.test(q))) {
    return indica("costi-commessa-leggere-previsione");
  }
  if (/portale personale|app di cantiere/.test(q) && /dipendente|operaio/.test(q) && /\b(attiva|abilit|primo accesso)/.test(q)) {
    return indica("guida-539");
  }
  if (/assistente|silvio/.test(q) && /pagina aperta|questa pagina|pagina attuale|quale pagina sono|non vede la schermata/.test(q)) {
    return indica("guida-548", "Controlla quale pagina vede l’assistente. Se il riferimento manca, indica il nome della schermata e descrivi l’operazione che vuoi fare, senza inserire dati personali.");
  }
  if (/\b(guida|guide|tutorial)\b/.test(q) && /preferit|salvat|mess\w* da parte/.test(q)
      && /ritrov|non .*trov|dove|sparit/.test(q)) return indica("guida-533");
  if (/\bbudget\b/.test(q) && /inizial|originari|prima (del|che)|rincar|aument/.test(q)
      && /commess|fine lavori|prevision|cantier/.test(q) && !/aumentare|modificare|cambiare il budget/.test(q)) return indica("guida-137");
}
