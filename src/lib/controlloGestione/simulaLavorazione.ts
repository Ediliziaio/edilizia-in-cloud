import { parseAssignmentAmount } from "@/lib/orders/assignmentAmounts";
import { laborLineCost } from "@/lib/campo/laborCostReview";

export const campiScenario = {
  cliente: "Quantità committente",
  vendita: "Vendita unitaria (€)",
  ditta: "Quantità subappaltatore",
  costo: "Subappalto unitario (€)",
  interno: "Quantità interna",
  materiali: "Materiali per unità interna (€)",
  altri: "Altri costi per unità interna (€)",
};
type Scenario = Record<keyof typeof campiScenario, string>;

function numero(testo: string) {
  return /^\d+(?:[.,]\d{1,4})?$/.test(testo.trim()) ? parseAssignmentAmount(testo, 4) : null;
}

/** Nessuna scrittura o dipendenza dal consuntivo. Arrotondamento per singola riga. */
export function simulaLavorazione(s: Scenario, stessaUnita: boolean) {
  const q = numero(s.cliente), p = numero(s.vendita), d = numero(s.ditta), c = numero(s.costo);
  const i = numero(s.interno), m = numero(s.materiali), a = numero(s.altri);
  if (q == null || p == null || d == null || c == null || i == null || m == null || a == null) return null;
  try {
    const ricavi = laborLineCost(q, p);
    const subappalto = laborLineCost(d, c);
    const materiali = laborLineCost(i, m);
    const altri = laborLineCost(i, a);
    const cent = (n: number) => Math.round(n * 100);
    const costi = cent(subappalto) + cent(materiali) + cent(altri);
    if (!Number.isSafeInteger(costi)) return null;
    const margine = cent(ricavi) - costi;
    const differenza = stessaUnita ? Math.round((d - q) * 10000) / 10000 : null;
    return {
      ricavi, subappalto, materiali, altri, costi: costi / 100, margine: margine / 100,
      marginalita: ricavi ? margine / ricavi : null,
      ricarico: costi ? 100 * margine / costi : null,
      differenza, extra: differenza != null && differenza > 0 ? laborLineCost(differenza, c) : 0,
    };
  } catch {
    return null;
  }
}
