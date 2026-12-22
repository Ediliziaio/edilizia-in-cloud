import { mapClassicoStato } from "./statoUnificato";

export const fasi = {
  pronto: "Pronto da inviare",
  inviato: "Inviato al cliente",
  trattativa: "In trattativa",
  attesa: "In attesa di risposta",
};
export type Fase = keyof typeof fasi | "automatico";

export function situazioneCommerciale(status: string, fase?: Fase) {
  const stato = mapClassicoStato(status);
  if (stato !== "bozza" && stato !== "in_corso") return { stato_unif: stato };
  const manuale = fase && fase !== "automatico" ? fase : undefined;
  const attiva = stato === "in_corso" && status !== "pending" && (!manuale || manuale === "pronto") ? "inviato" : manuale;
  return attiva ? { stato_unif: "in_corso" as const, fase: attiva } : { stato_unif: stato };
}
