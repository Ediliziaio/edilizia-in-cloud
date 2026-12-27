// Posizione 0 = scelta della scheda. Le altre posizioni seguono i passi della procedura.
const dati = "profilo-scheda-dati";
const salva = "profilo-salva";
const logo = "profilo-scheda-logo";
const recensioni = "profilo-scheda-recensioni";
const salvaVoti = "profilo-recensioni-salva";

export const ancoreProfilo: Record<number, string[]> = {
  1: [dati, "profilo-ragione-sociale", salva],
  2: [dati, "profilo-prefisso", salva],
  3: [dati, "profilo-partita-iva", salva],
  4: [dati, "profilo-codice-fiscale", salva],
  5: [dati, "profilo-pec", salva],
  6: [dati, "profilo-sdi", salva],
  7: [dati, "profilo-telefono", salva],
  8: [dati, "profilo-sito", salva],
  9: [dati, "profilo-stessa-sede", "profilo-sede-legale-indirizzo", "profilo-sede-legale-localita", salva],
  10: [dati, "profilo-stessa-sede", "profilo-sede-operativa", salva],
  11: [dati, "profilo-stessa-sede", "profilo-sede-operativa-indirizzo", salva],
  12: [logo, "profilo-logo-carica", "profilo-logo-anteprima"],
  13: [logo, "profilo-logo-carica", "profilo-logo-anteprima"],
  14: [logo, "profilo-logo-anteprima", "profilo-logo-rimuovi"],
  15: [recensioni, "profilo-recensioni-aggiungi", "profilo-recensioni-piattaforma", "profilo-recensioni-voto", salvaVoti],
  16: [recensioni, "profilo-recensioni-riga", "profilo-recensioni-link", salvaVoti],
  17: [recensioni, "profilo-recensioni-riga", "profilo-recensioni-valutazione", salvaVoti],
  18: [recensioni, "profilo-recensioni-riga", "profilo-recensioni-togli", salvaVoti],
  19: ["profilo-scheda-portale", "profilo-portale-stato", "profilo-portale-effetto"],
  20: ["profilo-scheda-bonus", "profilo-bonus-multipli-descrizione", "profilo-bonus-multipli"],
  21: ["profilo-scheda-bonus", "profilo-blocca-prezzo-descrizione", "profilo-blocca-prezzo"],
};
