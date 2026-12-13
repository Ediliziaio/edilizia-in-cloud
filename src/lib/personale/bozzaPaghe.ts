interface ImportiBozza {
  lordo: string;
  contributi_dipendente: string;
  contributi_datore: string;
  ritenute_irpef: string;
  note: string;
}

// Anche uno zero digitato appartiene alla persona e al periodo della bozza.
export function bloccaContestoBozza(b: ImportiBozza) {
  return [b.lordo, b.contributi_dipendente, b.contributi_datore, b.ritenute_irpef, b.note]
    .some(campo => campo.trim() !== "");
}

export function verificaCollegamentoPaghe(selezionato: string, attuale: string | null | undefined) {
  if (!selezionato || attuale !== selezionato) {
    throw new Error("Collegamento al dipendente cambiato. Azzera la bozza e seleziona di nuovo il dipendente.");
  }
  return selezionato;
}
