export const tavoleStudio = {
  tetto: ["Copertura", "Manto, supporto, isolamento e struttura"],
  facciata: ["Facciata isolata", "Finitura, rasatura, isolante e parete"],
  pavimento: ["Pavimento", "Rivestimento, posa, massetto e solaio"],
  terrazzo: ["Terrazzo", "Finitura, tenuta e supporto"],
  giardino: ["Verde pensile", "Vegetazione, substrato e drenaggio"],
  strada: ["Pavimentazione stradale", "Strati e fondazione"],
} as const;
export type TavolaStudio = keyof typeof tavoleStudio;
export const urlTavola = (id: TavolaStudio) =>
  "/pdf-stock/studio/" + id + ".jpg";
export function paginaTavola(id: TavolaStudio, fotoUrl: string) {
  const [titolo, dettaglio] = tavoleStudio[id];
  return {
    titolo,
    occhiello: "Dettaglio illustrativo",
    fotoUrl,
    didascalia: dettaglio + ". Schema di esempio, fuori scala.",
    testoHtml:
      "<p>Materiali, spessori e lavorazioni inclusi sono quelli indicati nelle voci del preventivo. Il disegno illustra una possibile composizione.</p>",
  };
}
