/** Le mosse di «Modifica» (23/12/2026): ognuna prende la dashboard com'è e la restituisce cambiata. */
import { aggiungiNumero, definizioneRiquadro, haVoce, type Blocco } from "@/lib/cruscotto/blocchi";
import type { DashboardWidget } from "@/lib/dashboardBuilder/types";

/** C'è già, come riquadro o come numero dentro un riquadro. */
export const giaDentro = (blocchi: readonly Blocco[], id: string) => blocchi.some((b) => b.id === id) || haVoce(blocchi, id);

/** Un riquadro di numeri rimasto vuoto se ne va con l'ultimo. */
export function togli(blocchi: readonly Blocco[], id: string): Blocco[] {
  return blocchi.flatMap((b) => {
    if (b.id === id) return [];
    if (b.tipo !== "numeri" || !b.voci.some((v) => v.id === id)) return [b];
    const voci = b.voci.filter((v) => v.id !== id);
    return voci.length > 0 ? [{ ...b, voci }] : [];
  });
}

function scambia<T extends { id: string }>(fila: readonly T[], id: string, passo: -1 | 1): T[] {
  const nuova = [...fila];
  const da = nuova.findIndex((x) => x.id === id);
  const a = da + passo;
  if (da >= 0 && a >= 0 && a < nuova.length) [nuova[da], nuova[a]] = [nuova[a], nuova[da]];
  return nuova;
}

/** Un posto prima o dopo: un riquadro nella pagina, un numero nel suo riquadro. */
export function sposta(blocchi: readonly Blocco[], id: string, passo: -1 | 1): Blocco[] {
  if (blocchi.some((b) => b.id === id)) return scambia(blocchi, id, passo);
  return blocchi.map((b) => (b.tipo === "numeri" && b.voci.some((v) => v.id === id) ? { ...b, voci: scambia(b.voci, id, passo) } : b));
}

/** Alcuni riquadri hanno senso solo a tutta riga; più di quattro numeri a metà non si leggono. */
export function puoAllargarsi(b: Blocco): boolean {
  if (b.tipo === "area") return !definizioneRiquadro(b.area, b.riquadro)?.largo;
  return b.tipo === "widget" || (b.tipo === "numeri" && b.voci.length <= 4);
}
export const allarga = (blocchi: readonly Blocco[], id: string): Blocco[] => blocchi.map((b) => (b.id === id ? { ...b, largo: !b.largo } : b));

/** Una misura pronta: i numeri stanno coi numeri, i grafici in un riquadro loro. */
export function aggiungiMisura(blocchi: readonly Blocco[], widget: DashboardWidget): Blocco[] {
  if (giaDentro(blocchi, widget.id)) return [...blocchi];
  return widget.type === "kpi_card" ? aggiungiNumero(blocchi, { id: widget.id, widget }) : [...blocchi, { tipo: "widget", id: widget.id, widget }];
}
