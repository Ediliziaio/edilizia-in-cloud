import { costoExtra } from "./extraOperativo";
import { numeroItaliano } from "./variationCampi";
import { variationDecimal, type VariationDraft } from "./variationDraft";

/**
 * Quanto costa all'impresa un lavoro extra, voce per voce e in tutto, lo vede chi ha «Costi»; ma la bozza la apre chiunque
 * modifichi la commessa. Quindi decide il server (23/12/2026): a chi non può vedere i costi li toglie e, quando quella
 * persona salva, tiene quelli già salvati. Non li ha ricevuti, quindi non può averli cancellati.
 */
export function senzaCosti<T extends { content: VariationDraft } | null>(bozza: T): T {
  if (!bozza?.content) return bozza;
  const { lines } = bozza.content;
  return { ...bozza, content: { ...bozza.content, estimatedCost: "",
    lines: Array.isArray(lines) ? lines.map(({ cost: _costo, ...voce }) => voce) : lines } };
}

/** La bozza inviata da chi non vede i costi, con quelli già salvati rimessi al loro posto. */
export function conCostiSalvati(content: VariationDraft, salvata: VariationDraft | undefined): VariationDraft {
  const costi = new Map((salvata?.lines ?? []).map(voce => [voce.id, voce.cost]));
  const lines = content.lines.map(({ cost: _inviato, ...voce }) => {
    const cost = costi.get(voce.id);
    return cost ? { ...voce, cost } : voce;
  });
  // Come nell'editor: un costo previsto che era la somma delle voci segue le quantità; scritto a mano, resta.
  const previsto = salvata?.estimatedCost ?? "", somma = salvata?.pricing === "voci" ? costoExtra(salvata.lines ?? []) : null;
  if (somma === null || variationDecimal(previsto) !== somma) return { ...content, lines, estimatedCost: previsto };
  const totale = content.pricing === "voci" ? costoExtra(lines) : null;
  return { ...content, lines, estimatedCost: totale === null ? "" : numeroItaliano(totale) };
}
