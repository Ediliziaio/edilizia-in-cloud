import type { RefundRenderCreditResult } from "../_shared/renderCreditDeduct.ts";

export type StatoCreditoGenerazione = "rimborsato" | "non_addebitato" | "incerto";

export function statoCreditoDopoRimborso(rimborso: RefundRenderCreditResult): StatoCreditoGenerazione {
  // Le RPC legacy possono aver consumato un credito senza legarlo alla sessione.
  // L'assenza del movimento nel ledger da sola non esclude un addebito.
  if (rimborso.status !== "refunded" && rimborso.status !== "already_refunded") return "incerto";
  return rimborso.refunded === 0 ? "non_addebitato" : "rimborsato";
}
