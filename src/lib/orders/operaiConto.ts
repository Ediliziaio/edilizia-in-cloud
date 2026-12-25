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
export type StatoPaga = { netto?: number | null; anno: number; mese: number; stato: string; data_pagamento: string | null };

export function mesiPaga(dal: string, al: string, cedolini: StatoPaga[]) {
  const chiave = (a: number, m: number) => a * 12 + m - 1;
  const mese = (d: string) => chiave(Number(d.slice(0, 4)), Number(d.slice(5, 7)));
  const inizio = mese(dal),
    fine = mese(al);
  // Più buste nello stesso mese (stipendio e tredicesima): si sommano i netti; «Pagato» solo se lo sono tutte.
  const indice = new Map<number, StatoPaga>();
  for (const c of cedolini) {
    const k = chiave(c.anno, c.mese);
    const p = indice.get(k);
    if (!p || p.stato === "bozza") { indice.set(k, c); continue; }
    if (c.stato === "bozza") continue;
    const pagati = p.stato === "pagato" && c.stato === "pagato";
    indice.set(k, {
      ...p,
      netto: p.netto == null || c.netto == null ? null : Number(p.netto) + Number(c.netto),
      stato: pagati ? "pagato" : "emesso",
      data_pagamento: pagati ? [p.data_pagamento, c.data_pagamento].filter(Boolean).sort().at(-1) ?? null : null,
    });
  }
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
    const netto = (stato === "Pagato" || stato === "Emesso") && c?.netto != null && Number.isFinite(Number(c.netto))
      ? Number(c.netto) : null;
    return { periodo, stato, netto, data: stato === "Pagato" ? c?.data_pagamento?.split("-").reverse().join("/") : null };
  });
}

export type QuotaPersonale = {
  id: string;
  conto: string | null;
  importo: number;
  fase: string | null;
  mese: string | null;
};

/** Una somiglianza fra importi non prova che si tratti della stessa prestazione.
 * Manteniamo il costo registrato e mostriamo la fonte da riconciliare. */
export function verificaPersonale(assegnazioni: Impiego[], fasi: Fase[], quote: QuotaPersonale[]) {
  const indice = new Map(fasi.map((f) => [f.id, f]));
  const personale = assegnazioni.filter((a) => a.source === "employee" && a.cost_consuntivo > 0);
  const perFase = new Map<string | null, number>();
  const importi = new Set<string>();
  let totale = 0;
  for (const a of personale) {
    const importo = cent(a.cost_consuntivo);
    totale += importo;
    perFase.set(a.phase_id, (perFase.get(a.phase_id) ?? 0) + importo);
    importi.add(a.phase_id + "|" + importo);
    importi.add("*|" + importo);
  }
  return quote.map((q) => {
    const fase = q.fase ? indice.get(q.fase) : null;
    const costo = cent(q.importo);
    const ore = q.fase ? (perFase.get(q.fase) ?? 0) : totale;
    const coincidente = costo > 0 && (costo === ore || importi.has((q.fase ?? "*") + "|" + costo));
    const verifica = costo > 0 && ore > 0;
    return {
      ...q,
      nomeFase: fase?.name ?? (q.fase ? "Fase non disponibile" : "Senza fase"),
      verifica,
      esito:
        costo < 0
          ? "Rettifica"
          : coincidente
            ? "Stesso importo delle ore"
            : verifica
              ? "Verifica copertura ore"
              : "Costo registrato",
    };
  });
}
