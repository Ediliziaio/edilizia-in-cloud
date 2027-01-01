import { useState } from "react";

export const campiVuoti = { ricavi: "", costi: "", risparmio: "", ritardo: "" };

// La prova è limitata alla pagina e non contiene i risultati del conto.
export function useProvaCommessa() {
  return useState({ input: campiVuoti, aperto: false, dialogo: false, scheda: "" });
}
