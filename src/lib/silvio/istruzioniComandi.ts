// Solo etichette statiche note. Il testo inserito, le celle e i nomi dei record restano nella pagina.
const istruzioni = new Map<string,string>([
  ["Filtra clienti per venditore", "Scegli il venditore per vedere i clienti che segue."],
  ["Filtra clienti per presenza di ordini", "Distingui i clienti con una commessa da quelli ancora senza ordini."],
  ["Filtra commesse per mese", "Scegli il mese di lavoro e verifica le commesse in elenco."],
  ["Filtra lavorazioni", "Restringi la lista alle lavorazioni che vuoi controllare."],
  ["Filtra modelli per SAL", "Seleziona il modello da usare per lo stato di avanzamento."],
  ["Filtra documenti per mese", "Scegli il mese di riferimento prima di confrontare le fatture."],
  ["Filtra movimenti per direzione", "Separa le entrate dalle uscite per controllare i movimenti."],
  ["Filtra per conto", "Seleziona il conto di cui vuoi verificare i movimenti."],
  ["Filtra per conto di costo", "Scegli il conto di costo e controlla le spese associate."],
  ["Filtra prelievi per cantiere", "Scegli il cantiere per controllare i materiali prelevati."],
  ["Filtra per magazzino", "Scegli il deposito per controllare le giacenze."],
  ["Filtra per cantiere", "Seleziona il cantiere per limitare i risultati a quel lavoro."],
  ["Filtra reparto", "Scegli il reparto di cui vuoi vedere il personale."],
  ["Filtra eventi del giorno", "Scegli quali appuntamenti mostrare per la giornata."],
  ["Filtra collegamenti CRM", "Restringi l’elenco ai collegamenti CRM da controllare."],
  ["Filtra per stato", "Seleziona lo stato che ti interessa e verifica i risultati."],
  ["Filtra per categoria", "Seleziona una categoria per restringere l’elenco."],
  ["Data da", "Seleziona il primo giorno del periodo."],
  ["Data a", "Seleziona l’ultimo giorno del periodo e controlla l’intervallo."],
  ["Data di pagamento", "Verifica la data del pagamento prima di proseguire."],
  ["Data DDT", "Controlla la data riportata sul documento di trasporto."],
  ["Data scadenza DURC", "Controlla la scadenza indicata sul DURC."],
  ["Cerca articoli per nome o codice", "Scrivi il codice o parte del nome per individuare l’articolo."],
  ["Cerca fattura", "Cerca la fattura e verifica numero e intestatario."],
  ["Cerca dipendente", "Cerca la persona e verifica di avere aperto la scheda corretta."],
  ["Cerca DDT per numero", "Inserisci il numero del documento di trasporto e verifica la data."],
  ["Cerca chat o persona", "Cerca la conversazione e verifica il destinatario prima di scrivere."],
  ["Cerca corso o procedura", "Digita parte del titolo e controlla i corsi disponibili."],
  ["Cerca azienda", "Cerca l’azienda e verifica la ragione sociale prima di aprirla."],
]);
// Solo identificatori definiti dal gestionale. Non usare il contenuto dei campi.
const campi = new Map([
  ["firstName", "Inserisci il nome della persona. Scrivi il cognome nel campo separato."],
  ["lastName", "Inserisci il cognome e verifica che corrisponda al nome indicato."],
  ["businessName", "Riporta la denominazione completa dell’azienda o dell’ente."],
  ["vatNumber", "Controlla la partita IVA sui documenti dell’azienda."],
  ["fiscalCode", "Verifica il codice fiscale dell’intestatario prima di continuare."],
  ["phone", "Indica il numero di telefono e controlla il prefisso."],
  ["email", "Controlla l’indirizzo email, soprattutto la parte dopo la @."],
  ["address", "Indica via e numero civico e verifica il comune."],
  ["startDate", "Scegli il giorno di inizio del periodo."],
  ["endDate", "Scegli il giorno finale e confrontalo con la data di inizio."],
  ["quantity", "Inserisci la quantità nell’unità di misura indicata."],
  ["amount", "Verifica l’importo e il separatore dei decimali."],
  ["title", "Scegli un titolo breve che riconoscerai nell’elenco."],
  ["description", "Descrivi in poche parole cosa riguarda questa voce."],
  ["notes", "Aggiungi qui i dettagli utili che non trovano posto negli altri campi."],
]);

export function istruzioneComando(el: HTMLElement) {
  return istruzioni.get(el.getAttribute("aria-label") ?? "")
    ?? (el.matches("input,textarea") ? campi.get(el.id) : undefined);
}
