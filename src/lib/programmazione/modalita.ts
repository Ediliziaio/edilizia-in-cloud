import { completaConProposta, type Giornata } from "./giornata";
export type Origine = "automatica" | "manuale" | "ibrida";
export interface Config {
  disponibile: boolean;
  ai: boolean;
  alias?: string;
  attiva: boolean;
  origine: Origine;
  vista: "note" | "lavagna" | "ibrida" | "periodo" | "mappa";
  versione: number;
  admin: boolean;
}
export function inizializza(
  proposta: Giornata | null,
  salvata: Giornata | null,
  origine: Origine,
) {
  if (!proposta) return null;
  if (origine !== "automatica")
    return salvata ?? { giorno: proposta.giorno, interventi: [] };
  return salvata?.parziale
    ? completaConProposta(salvata, proposta)
    : (salvata ?? proposta);
}
