import type { ProntezzaCommessa } from "@/lib/operations/readiness";
import type { Intervento } from "./giornata";

export const STATI_MAPPA = [
  ["pronto", "Pronto"], ["con_riserva", "Con riserva"], ["da_verificare", "Da verificare"],
  ["a_rischio", "A rischio"], ["bloccato", "Bloccato"], ["dati_insufficienti", "Dati insufficienti"],
] as const;
export type FiltroProntezzaMappa = "tutti" | ProntezzaCommessa["stato"];
/** A DTO belonging to another day/company may never decorate the current pin. */
export function prontezzaDelPunto(byOrder: Record<string, ProntezzaCommessa> | undefined, companyId: string | null, giorno: string, orderId: string | null): ProntezzaCommessa | undefined {
  const value = orderId ? byOrder?.[orderId] : undefined;
  return value && value.companyId === companyId && value.giorno === giorno && value.orderId === orderId ? value : undefined;
}
export function filtraProntezzaMappa<T extends Pick<Intervento, "orderId">>(interventi: T[], filtro: FiltroProntezzaMappa, byOrder: Record<string, ProntezzaCommessa> | undefined, companyId: string | null, giorno: string): T[] {
  return filtro === "tutti" ? interventi : interventi.filter(i => (prontezzaDelPunto(byOrder, companyId, giorno, i.orderId)?.stato ?? "dati_insufficienti") === filtro);
}

export interface PosizioneGpsMappa { persona_id: string; nome: string | null; tipo: string; ora: string; lat: number; lng: number; precisione: number | null }
/** Native GPS rows remain historical events. Reject corrupt or cross-day replies, not a fake empty list. */
export function leggiGpsMappa(data: unknown, giorno: string): { eventi: PosizioneGpsMappa[]; truncated: boolean } {
  if (!Array.isArray(data)) throw new Error("Rilevazioni GPS non verificabili");
  const eventi = data.slice(0, 500).map((value: unknown) => {
    const r = value as Partial<PosizioneGpsMappa> | null;
    if (!r || typeof r.persona_id !== "string" || !r.persona_id || typeof r.tipo !== "string" || typeof r.ora !== "string"
      || !Number.isFinite(Date.parse(r.ora)) || typeof r.lat !== "number" || !Number.isFinite(r.lat) || Math.abs(r.lat) > 90
      || typeof r.lng !== "number" || !Number.isFinite(r.lng) || Math.abs(r.lng) > 180 || (r.lat === 0 && r.lng === 0)
      || new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(new Date(r.ora)) !== giorno) throw new Error("Rilevazioni GPS non coerenti con la giornata");
    return { persona_id: r.persona_id, nome: typeof r.nome === "string" ? r.nome : null, tipo: r.tipo, ora: r.ora, lat: r.lat, lng: r.lng,
      precisione: typeof r.precisione === "number" && Number.isFinite(r.precisione) && r.precisione >= 0 ? r.precisione : null };
  });
  return { eventi, truncated: data.length > 500 };
}
export function descriviRilevazioneGps(value: PosizioneGpsMappa): string {
  const when = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(value.ora));
  return `${value.tipo.startsWith("uscita") ? "Uscita registrata" : "Ultima timbratura"} ${when} · ${value.precisione == null ? "precisione non nota" : `precisione ±${Math.round(value.precisione)} m`}`;
}
