import { statoVenditaConfermato, type UnitaGenerale } from "./unita";
import { dividiAlCentesimo } from "./ripartoOperazione";
import type { ContiUnita } from "./unitaConti";

export const centesimi = (n: number) => Math.round(n * 100) / 100;
export function lordoScenario(netto: number | null, aliquota: number | null) {
  return netto == null || aliquota == null
    ? null
    : (Math.round(netto * 100) + Math.round(Math.round(netto * 100) * aliquota / 100)) / 100;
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
      c?.quotaComuni != null && c.costoDiretto != null && c.costoEreditato != null
        ? centesimi(c.costoDiretto + c.costoEreditato + c.provvigione + c.quotaComuni)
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

// Somma per riga in centesimi. Un dato assente non equivale a zero.
export function totaliScenario(righe: { prezzo: number | null; aliquota: number | null }[]) {
  const somma = (tasso?: number) => {
    let cent = 0;
    for (const { prezzo, aliquota } of righe) {
      const iva = tasso ?? aliquota;
      if (prezzo == null || iva == null || !Number.isFinite(prezzo) || !Number.isFinite(iva) || iva < 0 || iva > 100) return null;
      const netto = Math.round(prezzo * 100);
      cent += netto + Math.round(netto * iva / 100);
    }
    return cent / 100;
  };
  const netto = somma(0);
  const lordo = somma();
  return { netto, lordo, quattro: somma(4), dieci: somma(10),
    debito: netto == null || lordo == null ? null : centesimi(lordo - netto) };
}
