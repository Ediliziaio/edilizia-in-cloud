import type { PhaseAssignment, WorkPhase } from "@/hooks/useOrderWorkPhases";

type Impiego = Pick<
  PhaseAssignment,
  | "id"
  | "source"
  | "employee_id"
  | "phase_id"
  | "executor_label"
  | "planned_hours"
  | "hours"
  | "cost_consuntivo"
  | "cost_preventivo"
>;
type Fase = Pick<WorkPhase, "id" | "name" | "start_date" | "end_date" | "position">;

const cent = (x: number) => Math.round(x * 100);
export function operaiConto(assegnazioni: Impiego[], fasi: Fase[], totale: number, personale: number) {
  const indice = new Map(fasi.map((f) => [f.id, f]));
  const righe = assegnazioni
    .filter((a) => a.source === "employee")
    .map((a) => {
      const fase = indice.get(a.phase_id ?? "");
      const piano = a.planned_hours ?? null;
      const ore = a.hours;
      const costo = cent(a.cost_consuntivo) / 100;
      return {
        id: a.id,
        dipendente: a.employee_id,
        nome: a.executor_label || "Operaio non identificato",
        fase: fase?.name || (a.phase_id ? "Fase non disponibile" : "Senza fase"),
        ordine: fase?.position ?? Infinity,
        dal: fase?.start_date,
        al: fase?.end_date,
        piano,
        ore,
        costo,
        budget: a.cost_preventivo,
        delta: piano == null || ore == null ? null : ore - piano,
        media: ore != null && ore > 0 && costo > 0 ? costo / ore : null,
        daVerificare: ore != null && ore > 0 && costo === 0,
      };
    })
    .sort((a, b) => a.ordine - b.ordine || a.nome.localeCompare(b.nome, "it"));
  const ore = righe.every((r) => r.ore != null) ? righe.reduce((s, r) => s + (r.ore ?? 0), 0) : null;
  const piano = righe.every((r) => r.piano != null) ? righe.reduce((s, r) => s + (r.piano ?? 0), 0) : null;
  const costo = righe.reduce((s, r) => s + cent(r.costo), 0);
  return {
    righe,
    ore,
    piano,
    delta: ore == null || piano == null ? null : ore - piano,
    costo: costo / 100,
    differenza: (cent(totale) - costo - cent(personale)) / 100,
  };
}
export type OperaioConto = ReturnType<typeof operaiConto>["righe"][number];
export type StatoPaga = { anno: number; mese: number; stato: string; data_pagamento: string | null };

export function mesiPaga(dal: string, al: string, cedolini: StatoPaga[]) {
  const chiave = (a: number, m: number) => a * 12 + m - 1;
  const mese = (d: string) => chiave(Number(d.slice(0, 4)), Number(d.slice(5, 7)));
  const inizio = mese(dal),
    fine = mese(al);
  const indice = new Map(cedolini.map((c) => [chiave(c.anno, c.mese), c]));
  if (!Number.isInteger(inizio) || !Number.isInteger(fine) || al < dal || inizio < 0 || fine > 119999) return [];
  return Array.from({ length: fine - inizio + 1 }, (_, i) => {
    const k = inizio + i;
    const c = indice.get(k);
    const periodo = String((k % 12) + 1).padStart(2, "0") + "/" + Math.floor(k / 12);
    const stato =
      c?.stato === "pagato"
        ? "Pagato"
        : c?.stato === "emesso"
          ? "Emesso"
          : c?.stato === "bozza"
            ? "Bozza"
            : "Non disponibile";
    return { periodo, stato, data: stato === "Pagato" ? c?.data_pagamento?.split("-").reverse().join("/") : null };
  });
}
