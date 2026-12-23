/** Il calendario dell'azienda come lo legge una persona: una chiusura di due settimane è una riga, non quattordici. */
import type { HrFestivita } from "@/types/hr";
import { isoDay, italianHolidays, projectHoliday } from "./calendarioLavorativo";

export interface VoceCalendario {
  chiave: string; dal: string; al: string; descrizione: string;
  tipo: "nazionale" | "ogni_anno" | "una_volta" | "chiusura" | /** Chiusura che ha scalato le ferie: vedi chiusuraFerie.ts. */ "ferie";
  righe: HrFestivita[];
}

const GIORNO = 86_400_000;
/** Oltre due mesi è quasi sempre una data scritta male. */
export const CHIUSURA_MASSIMA = 62;
export const quantiGiorni = (dal: string, al: string) => Math.round((isoDay(al).getTime() - isoDay(dal).getTime()) / GIORNO) + 1;

export function giorniFra(dal: string, al: string): string[] {
  const inizio = isoDay(dal).getTime();
  return Array.from({ length: Math.max(0, quantiGiorni(dal, al)) }, (_, i) => new Date(inizio + i * GIORNO).toISOString().slice(0, 10));
}

export function calendarioAnno(festivita: readonly HrFestivita[], anno: number): VoceCalendario[] {
  const nazionali = new Set(italianHolidays(anno).map((h) => h.data));
  const voci: VoceCalendario[] = [], altre = new Map<string, HrFestivita[]>();
  for (const f of festivita) {
    const giorno = projectHoliday(f, anno)?.projectedDate;
    const nazionale = f.ricorrente ? !!giorno && nazionali.has(giorno)
      : italianHolidays(Number(f.data.slice(0, 4))).some((h) => h.data === f.data && h.descrizione === f.descrizione);
    if (f.ricorrente || nazionale) {
      if (giorno) voci.push({ chiave: f.id, dal: giorno, al: giorno, descrizione: f.descrizione, tipo: nazionale ? "nazionale" : "ogni_anno", righe: [f] });
    } else altre.set(f.descrizione, [...(altre.get(f.descrizione) ?? []), f]);
  }
  for (const righe of altre.values()) {
    righe.sort((a, b) => a.data.localeCompare(b.data));
    const gruppi: HrFestivita[][] = [];
    for (const r of righe) {
      const ultimo = gruppi.at(-1);
      if (ultimo && quantiGiorni(ultimo.at(-1)!.data, r.data) <= 2) ultimo.push(r); else gruppi.push([r]);
    }
    for (const g of gruppi) {
      const dal = g[0].data, al = g.at(-1)!.data;
      // La chiusura di Natale si vede sia nell'anno in cui comincia sia in quello in cui finisce.
      if (dal.slice(0, 4) <= String(anno) && al.slice(0, 4) >= String(anno)) voci.push({ chiave: g[0].id, dal, al, descrizione: g[0].descrizione, tipo: dal === al ? "una_volta" : "chiusura", righe: g });
    }
  }
  return voci.sort((a, b) => a.dal.localeCompare(b.dal) || a.al.localeCompare(b.al));
}

/** Che cosa cambia nel database per portare una chiusura alle date nuove. */
export function cambiaChiusura({ prima, tutte, dal, al, descrizione }: { prima: readonly HrFestivita[]; tutte: readonly HrFestivita[]; dal: string; al: string; descrizione: string }) {
  const giorni = new Set(giorniFra(dal, al));
  const restano = prima.filter((r) => giorni.has(r.data));
  const gia = new Set([...restano, ...tutte.filter((f) => !f.ricorrente && f.descrizione === descrizione && !prima.some((p) => p.id === f.id))].map((r) => r.data));
  return {
    aggiungi: [...giorni].filter((g) => !gia.has(g)),
    rinomina: restano.filter((r) => r.descrizione !== descrizione).map((r) => r.id),
    togli: prima.filter((r) => !giorni.has(r.data)).map((r) => r.id),
  };
}

export const nomeChiusura = (dal: string) => ({ "12": "Chiusura natalizia", "01": "Chiusura natalizia", "08": "Chiusura estiva" })[dal.slice(5, 7)] ?? "Chiusura aziendale";

const SANTO = /patrono|^(san|santa|santo|santi|beata|beato|madonna)\s|^sant['’]/i;
/** Il patrono c'è già? Anche se era stato scritto a mano senza la parola «patrono»; San Francesco e Santo Stefano non contano. */
export const haPatrono = (voci: readonly VoceCalendario[]) => voci.some((v) => /patrono/i.test(v.descrizione) || (v.tipo === "ogni_anno" && SANTO.test(v.descrizione)));
