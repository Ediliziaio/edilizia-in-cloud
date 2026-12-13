import { completaConProposta, type Giornata } from "./giornata";
export type Origine = "automatica" | "manuale" | "ibrida";
export interface Config {
  disponibile: boolean;
  ai: boolean;
  alias?: string;
  nascosti?: Pannello[];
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

export const profili = [
  {
    nome: "Tradizionale",
    descrizione: "Calendario e trascinamento",
    vista: "lavagna",
    origine: "automatica",
  },
  {
    nome: "Manuale",
    descrizione: "Schede su giornata vuota",
    vista: "lavagna",
    origine: "manuale",
  },
  {
    nome: "Blocco note",
    descrizione: "Scrittura libera e voce",
    vista: "note",
    origine: "manuale",
  },
  {
    nome: "Ibrida",
    descrizione: "Note, schede e suggerimenti",
    vista: "ibrida",
    origine: "ibrida",
  },
] as const;
export const pannelli = {
  modelli: "Modelli personali",
  storico: "Cronologia e copia",
  riepilogo: "Riepilogo nelle note",
  suggerimenti: "Suggerimenti nella modalità ibrida",
} as const;
export type Pannello = keyof typeof pannelli;
