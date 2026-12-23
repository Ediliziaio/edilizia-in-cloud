export const procedures = {
  Ristrutturazione: [
    "Verificare progetto, autorizzazioni e accessi",
    "Concordare il cronoprogramma con le squadre",
    "Confermare materiali e consegne",
    "Registrare avanzamento e difformità",
    "Organizzare collaudo e consegna",
  ],
  Serramenti: [
    "Rilevare misure definitive e verso di apertura",
    "Confermare ordine e tempi di fornitura",
    "Programmare ritiro e posa",
    "Controllare regolazioni, tenuta e finiture",
    "Raccogliere verbale e fotografie",
  ],
  Impianti: [
    "Verificare progetto e predisposizioni",
    "Prenotare materiali e tecnici",
    "Programmare installazione",
    "Registrare esito delle prove",
    "Consegnare documentazione e verbale",
  ],
  Manutenzione: [
    "Confermare intervento e accesso",
    "Verificare ricambi disponibili",
    "Registrare ore e materiali utilizzati",
    "Inviare rapporto di intervento",
  ],
  Reparti: [
    "Commerciale · Confermare condizioni",
    "Ufficio tecnico · Verificare misure",
    "Acquisti · Richiedere materiali",
    "Amministrazione · Verificare acconto",
  ],
};
export function procedureRules(
  name: keyof typeof procedures,
  owner: string,
  interval: number,
) {
  return procedures[name].map((title, i) => ({
    title,
    owner,
    days: i * interval,
  }));
}
