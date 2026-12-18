/**
 * Punti su parete: il campo ripetibile del sopralluogo per prese, interruttori, attacchi e scarichi.
 *
 * Ogni punto dice COSA è (una delle scelte del campo), su QUALE parete, a che DISTANZA dallo spigolo
 * sinistro e a che ALTEZZA dal pavimento, in centimetri. Serve a chi disegna i prospetti delle pareti
 * e a chi prepara le schede per idraulico ed elettricista: per questo è un elenco di dati, non una nota.
 *
 * Convenzione delle pareti (la stessa del «Rilievo del locale» del modello bagno): la parete A è quella
 * con la porta, le altre seguono in senso orario guardando la pianta dall'alto; la distanza si misura
 * dallo spigolo sinistro guardando la parete dall'interno della stanza.
 */
import type { FieldDefinition } from "@/types/surveys";

export const PARETI_PUNTO = ["A", "B", "C", "D", "E", "F", "pavimento", "soffitto"] as const;
export type PareteDelPunto = (typeof PARETI_PUNTO)[number];

export const STATI_PUNTO = ["esistente", "nuovo", "da_spostare"] as const;
export type StatoDelPunto = (typeof STATI_PUNTO)[number];

export const ETICHETTA_STATO_PUNTO: Record<StatoDelPunto, string> = {
  esistente: "Esistente",
  nuovo: "Nuovo",
  da_spostare: "Da spostare",
};

export interface PuntoParete {
  /** Una delle `options` del campo (es. `presa`, `attacco_calda`). */
  tipo: string;
  parete: PareteDelPunto | null;
  /** cm dallo spigolo sinistro della parete. */
  distanza: number | null;
  /** cm dal pavimento finito. */
  altezza: number | null;
  stato: StatoDelPunto;
}

const numero = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;

/** Il valore salvato, ripulito: quello che non è un punto leggibile si scarta, senza mai lanciare. */
export function leggiPuntiParete(valore: unknown): PuntoParete[] {
  if (!Array.isArray(valore)) return [];
  return valore.flatMap((g) => {
    if (!g || typeof g !== "object" || Array.isArray(g)) return [];
    const r = g as Record<string, unknown>;
    if (typeof r.tipo !== "string" || !r.tipo) return [];
    return [{
      tipo: r.tipo,
      parete: (PARETI_PUNTO as readonly unknown[]).includes(r.parete) ? (r.parete as PareteDelPunto) : null,
      distanza: numero(r.distanza),
      altezza: numero(r.altezza),
      stato: (STATI_PUNTO as readonly unknown[]).includes(r.stato) ? (r.stato as StatoDelPunto) : "esistente",
    }];
  });
}

export const nuovoPuntoParete = (tipo: string): PuntoParete =>
  ({ tipo, parete: null, distanza: null, altezza: null, stato: "esistente" });

export const etichettaParete = (p: PareteDelPunto): string =>
  p === "pavimento" ? "Pavimento" : p === "soffitto" ? "Soffitto" : `Parete ${p}`;

/** «Presa · Parete A · 35 cm da sinistra · h 110 cm · Nuovo»: una riga per il riepilogo e il PDF. */
export function descriviPuntoParete(campo: Pick<FieldDefinition, "options">, p: PuntoParete): string {
  const cm = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 1 });
  return [
    campo.options?.find((o) => o.value === p.tipo)?.label ?? p.tipo,
    p.parete ? etichettaParete(p.parete) : null,
    p.distanza != null ? `${cm(p.distanza)} cm da sinistra` : null,
    p.altezza != null ? `h ${cm(p.altezza)} cm` : null,
    p.stato !== "esistente" ? ETICHETTA_STATO_PUNTO[p.stato] : null,
  ].filter(Boolean).join(" · ");
}
