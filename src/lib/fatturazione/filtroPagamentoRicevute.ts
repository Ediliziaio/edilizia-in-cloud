import type { SaldoRicevuta } from "@/hooks/useSaldiRicevute";
import { nonSiPaga } from "./noteDiCredito";
import { etichettaPagamento } from "./saldoDocumento";
import { verificaPianoRicevuta } from "./verificaPianoRicevuta";

export const pagamentiRicevute = {
  all: "Tutti",
  da_pagare: "Aperte (anche parziali)",
  insolute: "Non pagate",
  parziali: "Parzialmente pagate",
  pagate: "Pagate",
  verifica: "Da verificare",
  stornate: "Stornate",
};
export type FiltroPagamento = keyof typeof pagamentiRicevute;
export function filtroPagamento(valore: string): FiltroPagamento {
  return Object.prototype.hasOwnProperty.call(pagamentiRicevute, valore) ? valore as FiltroPagamento : "all";
}

type Documento = NonNullable<Parameters<typeof verificaPianoRicevuta>[0]> & { tipo_documento?: string; stato?: string };
export function corrispondePagamento(filtro: FiltroPagamento, f: Documento, saldo?: SaldoRicevuta) {
  if (filtro === "all") return true;
  if (nonSiPaga(f.tipo_documento) || ["rifiutata","annullata","scartata"].includes(f.stato ?? "")) return false;
  if (saldo?.stornata) return filtro === "stornate";
  // Anche una rata spuntata senza scrittura può avere un residuo effettivo.
  if (filtro === "da_pagare") return Number.isFinite(saldo?.residuo) && Number(saldo?.residuo) > 0.005;
  const stato = etichettaPagamento(saldo);
  if (stato === "Pagata") return filtro === "pagate";
  if (stato === "Da verificare" || stato === "Segnata, non registrata" || verificaPianoRicevuta(f))
    return filtro === "verifica";
  return (filtro === "insolute" && stato === "Da pagare") || (filtro === "parziali" && stato === "Parziale");
}
