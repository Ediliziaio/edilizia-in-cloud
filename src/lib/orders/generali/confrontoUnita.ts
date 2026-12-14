import { statoVenditaConfermato, type UnitaGenerale } from "./unita";
import { dividiAlCentesimo } from "./ripartoOperazione";
import type { ContiUnita } from "./unitaConti";

export const centesimi = (n: number) => Math.round(n * 100) / 100;
export function lordoScenario(netto: number | null, aliquota: number | null) {
  return netto == null || aliquota == null
    ? null
    : centesimi((netto * (100 + aliquota)) / 100);
}

// Stesso ordine stabile del riparto in contiUnita. Mai ricalcolare i pesi su una sola pagina.
export function confrontoUnita(
  unita: UnitaGenerale[],
  conti: ContiUnita,
  budget: number | null,
) {
  const vive = unita.filter((u) => !u.divisaIl);
  const ordinate = [...vive].sort((a, b) => a.orderId.localeCompare(b.orderId));
  const pesi = ordinate.map((u) => conti.perUnita.get(u.orderId)?.peso ?? 0);
  const stime =
    budget != null &&
    budget > 0 &&
    conti.pesoTotale > 0 &&
    vive.length === conti.perUnita.size
      ? dividiAlCentesimo(budget, pesi)
      : [];
  const costi = new Map(ordinate.map((u, i) => [u.orderId, stime[i] ?? null]));
  return vive.map((u) => {
    const c = conti.perUnita.get(u.orderId);
    const prezzo = c?.prezzo ?? null;
    const registrato =
      c?.margine != null && prezzo != null
        ? centesimi(prezzo - c.margine)
        : null;
    const stimato = costi.get(u.orderId) ?? null;
    const margine =
      prezzo != null && stimato != null ? centesimi(prezzo - stimato) : null;
    const vendita =
      statoVenditaConfermato(u.stato) && (u.rogito ?? u.trattato) != null
        ? prezzo
        : null;
    return { u, c, prezzo, registrato, stimato, margine, vendita };
  });
}

export type RigaEconomica = ReturnType<typeof confrontoUnita>[number];
export function minimoNumerico(testo?: string) {
  return testo && /^\d{1,10}([,.]\d{1,2})?$/.test(testo) ? Number(testo.replace(",", ".")) : null;
}

export function percentuale(v: number | null | undefined, prezzo: number | null | undefined) {
  return v == null || !prezzo ? "" : (v / prezzo).toLocaleString("it-IT", { style: "percent", maximumFractionDigits: 1 });
}
