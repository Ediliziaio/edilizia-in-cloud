/** Le mosse di «Modifica» (23/12/2026): ognuna prende la dashboard com'è e la restituisce cambiata. */
import { aggiungiNumero, definizioneRiquadro, haVoce, MASSIMO_NUMERI, type Blocco } from "@/lib/cruscotto/blocchi";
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

/** Trascinato: prende il posto di quello su cui si lascia. Un numero può passare in un altro riquadro di numeri, se c'è posto. */
export function spostaSu(blocchi: readonly Blocco[], id: string, su: string): Blocco[] {
  if (id === su) return [...blocchi];
  const [da, a] = [blocchi.findIndex((b) => b.id === id), blocchi.findIndex((b) => b.id === su)];
  if (da >= 0) {
    if (a < 0) return [...blocchi];
    const fila = [...blocchi];
    fila.splice(a, 0, ...fila.splice(da, 1));
    return fila;
  }
  const casa = (chi: string) => blocchi.findIndex((b) => b.tipo === "numeri" && b.voci.some((v) => v.id === chi));
  const [mia, sua] = [blocchi[casa(id)], blocchi[casa(su)]];
  if (mia?.tipo !== "numeri" || sua?.tipo !== "numeri") return [...blocchi];
  if (mia !== sua && sua.voci.length >= MASSIMO_NUMERI) return [...blocchi];
  const voce = mia.voci.find((v) => v.id === id)!;
  const posto = sua.voci.findIndex((v) => v.id === su);
  return blocchi.flatMap((b): Blocco[] => {
    if (b !== mia && b !== sua) return [b];
    const voci = (b as typeof mia).voci.filter((v) => v.id !== id);
    if (b === sua) voci.splice(posto, 0, voce);
    return voci.length > 0 ? [{ ...(b as typeof mia), voci }] : [];
  });
}

/** Alcuni riquadri hanno senso solo a tutta riga; i numeri lo sono sempre. */
export function puoAllargarsi(b: Blocco): boolean {
  if (b.tipo === "area") return !definizioneRiquadro(b.area, b.riquadro)?.largo;
  return b.tipo === "widget";
}
export const allarga = (blocchi: readonly Blocco[], id: string): Blocco[] => blocchi.map((b) => (b.id === id ? { ...b, largo: !b.largo } : b));

/** Una misura pronta: i numeri stanno coi numeri, i grafici in un riquadro loro. */
export function aggiungiMisura(blocchi: readonly Blocco[], widget: DashboardWidget): Blocco[] {
  if (giaDentro(blocchi, widget.id)) return [...blocchi];
  return widget.type === "kpi_card" ? aggiungiNumero(blocchi, { id: widget.id, widget }) : [...blocchi, { tipo: "widget", id: widget.id, widget }];
}
