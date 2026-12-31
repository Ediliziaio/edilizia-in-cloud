/** Controlli che precedono anche gli alias esatti dell'archivio storico. */
export function orienta(q: string) {
  const indica = (chiedi: string, ...guide: string[]) => ({ chiedi, guide });
  const fattura = /\bfatt(?:u)?r[ae]\b/.test(q);
  const cantiere = /\b(cantier[ei]|commess[ae])\b/.test(q);
  const banca = /\b(bonific\w*|banc\w*|moviment\w*|riconcil\w*|abbinament\w*)\b/.test(q);
  const errore = /\b(sbagli\w*|errat\w*|stacc\w*|disfo|togl\w*|scolleg\w*|annull\w*|rimuov\w*|elimin\w*)\b/.test(q);
  if (banca && cantiere && fattura && errore) return indica("Fermati prima di confermare. Vuoi correggere il collegamento al movimento bancario o la ripartizione tra commesse? Controlla il beneficiario e non basarti solo sull’importo.");
  if (banca && errore && (fattura || /abbinament|riconcil|prova bancaria|abbinato il bonifico|bonifico sbagliato/.test(q)) && !cantiere) {
    return indica("Fermati prima di confermare. Verifica beneficiario, numero della fattura e causale. L’importo da solo non basta. Scollegare una prova bancaria può lasciare il pagamento registrato, mentre annullare un abbinamento può stornarlo. Se il beneficiario è incerto, lascia tutto invariato e chiedi assistenza.", "guida-406");
  }
  if (fattura && /sbagliat|errata/.test(q) && /pres[ao]|agganciat|collegat|abbinat/.test(q) && !cantiere) {
    return indica("Fermati prima di confermare. Vuoi correggere un abbinamento bancario, cambiare la commessa o eliminare la fattura? Se si tratta di un bonifico, l’importo da solo non basta. Controlla il beneficiario e la causale. Se hai dubbi, chiedi assistenza.");
  }
  if (fattura && /\b(due|2|piu) (cantieri|commesse)\b/.test(q) && !/ricevut|fornitor|emess|client|passiv|attiv|(?:spese|costi) generali/.test(q)) {
    const accessori = /trasporto|spedizione|oneri accessori/.test(q) ? ["guida-370"] : [];
    return indica("È una fattura ricevuta da un fornitore o una fattura che emetti a un cliente?", ...accessori, "fatt-fornitore-su-commessa", "fatt-due-commesse");
  }
  if (/^(come )?(aggiung\w*|inserisc\w*|cre\w*) (un |nuovo |un nuovo )?operaio$/.test(q)) {
    return indica("Vuoi creare la scheda del personale, dare accesso al gestionale o assegnare il lavoro in cantiere?", "pers-nuovo-operaio", "acc-nuovo-utente", "comm-squadra-settimana");
  }
  if (/\bcorso\b/.test(q) && /ripart|riprend|meta|continu/.test(q)) {
    return indica("Era un corso dell’azienda o una guida del gestionale? Per un corso assegnato vai in «I miei corsi» e cerca «Continua con…». Per le guide, sullo stesso dispositivo cerca «Riprendi il corso» dopo aver segnato una lezione come fatta.", "guida-534");
  }
  if (/\brap{1,2}ortin/.test(q) && /filtr/.test(q) && cantiere && /sparit|manca|non (vedo|trovo|compare)/.test(q)) {
    return indica("Controlla il mese in «Rapportini». Sul telefono apri «Filtri». In «Stato» scegli «Stati» per togliere «Da approvare», poi verifica «Committente» e riapri «Cantiere». Con «Da approvare» l’elenco privilegia i cantieri con rapportini in attesa.");
  }
  if (/\b(ore|rap{1,2}ortin\w*)\b/.test(q) && /giorn\w* (sbagliat|errat)|data sbagliata/.test(q)) {
    return indica("Il rapportino è ancora in bozza o è già stato inviato? Verifica «Giornata di lavoro». Se lo hai già inviato dal telefono, controlla se puoi chiedere una correzione.", "cant-ore-giorno-sbagliato", "cant-rapportino", "cant-rapportino-ufficio");
  }
  if (/mese (scorso|precedente)/.test(q) && /controll/.test(q) && !/rap{1,2}ortin|fattur|scadenz|rendicont/.test(q)) {
    return indica("Vuoi controllare i rapportini, i rendiconti o le scadenze del mese precedente?");
  }
  if (cantiere && /collega|operaio/.test(q) && /non (vede|trova|riesce)/.test(q)) {
    return indica("Il collega cerca il cantiere dal telefono o dall’ufficio? Controlla l’assegnazione della squadra e i permessi prima di creare un altro utente.", "comm-squadra-pubblica", "acc-decidere-permessi");
  }
  if (/^(e )?dove (la|lo|li|le) (ri)?trovo$/.test(q)) return indica("Che cosa cerchi? Scrivi il nome del documento o della schermata.");
  if (/\bteletrasport/.test(q)) return indica("Non ho una procedura per questa operazione. Quale spostamento vuoi registrare?");
}

/** Intenzioni brevi che distinguono procedure diverse. Non effettuano azioni. */
export function destinazione(q: string) {
  if (/^(la )?fattura (elettronica )?(scartata|rifiutata)( dallo sdi)?$/.test(q)) return "fatt-scartata-sdi";
  if (/^(come )?(creo|creare|aggiungo|aggiungere|inserisco) (un |un nuovo |nuovo )?utente$/.test(q)) return "acc-nuovo-utente";
  if (/\b(aprire|apro|creo|creare) (una |la )?commessa (dal|da|da un) preventivo( accettato)?$/.test(q) && !/\bnon\b/.test(q)) return "VEN-1830";
  if (q.split(" ").every(t => /^(come|fare|faccio|il|un|ore|da|dal|sul|cel|cell|cellulare|telefono|smartphone|rap{1,2}ortino)$/.test(t))
    && /rap{1,2}ortino/.test(q) && /\b(cel|cell|cellulare|telefono|smartphone)\b/.test(q)) return "cant-rapportino";
}

/** Quando una domanda comprende più operazioni, un alias storico non è
 * sufficiente per aprire automaticamente un singolo procedimento. */
export function alternative(q: string): string[] | undefined {
  if (/\b(non|senza annullare|eliminare|cancellare)\b/.test(q)) return;
  if (/\bsal\b/.test(q) && /final|chiud/.test(q) && /residu|resta/.test(q))
    return ["comm-sal", "fatt-quanto-resta-da-fatturare", "fatt-commessa-acconto-sal-saldo"];
  if (/credit/.test(q) && /consum/.test(q) && /\bai\b|intelligenza artificiale/.test(q))
    return ["159", "763", "910", "1702"];
  if (/note interne/.test(q) && /cliente|committent/.test(q) && /ved|legg/.test(q))
    return ["comm-istruzioni-squadra", "cli-azienda-referente-note"];
  if (/confront\w*/.test(q) && /offert\w*/.test(q) && /prezz|esclusion/.test(q))
    return ["costi-confronto-prezzi-ditte", "acq-chiedere-prezzi"];
  if (/chied\w*.*prezz/.test(q) && /imprese|ditte/.test(q))
    return ["acq-chiedere-prezzi", "costi-listini-ditte-separati"];
  if (/\b(inserir\w*|aggiung\w*) (articoli|prodotti)\b/.test(q) && /commessa/.test(q) && !/scaric/.test(q))
    return ["comm-piano-acquisti", "acq-ordine-su-commessa"];
  if (/ore mensili/.test(q) && /costo/.test(q) && /contratto/.test(q)) return ["707", "710"];
  if (/presenz/.test(q) && /rapportin/.test(q) && /confront/.test(q)) return ["1072", "776"];
  if (/acced\w*|entrar\w*/.test(q) && /telefono/.test(q) && /lavoro|cantiere/.test(q))
    return q.includes("oggi") ? ["acc-prima-volta"] : ["acc-prima-volta", "cant-telefono-domani"];
  if (/bozza/.test(q) && /riprend/.test(q) && !/fattur|preventiv|giornale|rapportino/.test(q))
    return ["cant-rapportino", "cant-telefono-bozze-invii", "1378"];
  if (/ricavi/.test(q) && /maturat/.test(q) && /incassat/.test(q))
    return ["fatt-quanto-resta-da-fatturare", "comm-guadagno", "come-fatture"];
  if (/durc/.test(q) && /subappaltator|ditte esterne/.test(q)) return ["1382", "1367"];
  if (/colleg\w*/.test(q) && /profili social/.test(q)) return ["501", "505"];
}
