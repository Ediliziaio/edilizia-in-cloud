/** Chiusura del mese: dalle verifiche del database ai passi da fare, nell'ordine in cui conviene farli. */
import type { OstacoloHrMensile } from "@/hooks/useHrMensile";
import type { DailyHoursLine } from "@/lib/orders/dailyHours";
import type { ControlloHrMese, RigaRiepilogoMese } from "./hrConsegnaMensile";

export type TipoOstacolo = OstacoloHrMensile["tipo"];
export type PassoChiusura = "persone" | "richieste" | "timbrature" | "cantiere" | "vuoti";
/** L'ordine conta: senza orario e richieste decise, i giorni vuoti non si possono riempire bene. */
export const PASSI_CHIUSURA: { chiave: PassoChiusura; titolo: string; spiega: string; tipi: TipoOstacolo[] }[] = [
  { chiave: "persone", titolo: "Dati delle persone", spiega: "Servono data di assunzione e giorni di lavoro, altrimenti non si sa quali giorni contare.", tipi: ["calendario", "profilo_ambiguo"] },
  { chiave: "richieste", titolo: "Richieste da decidere", spiega: "Ferie e permessi del mese ancora senza risposta.", tipi: ["richiesta"] },
  { chiave: "timbrature", titolo: "Timbrature da sistemare", spiega: "Giorni con timbrature incomplete o con ore non ancora calcolate.", tipi: ["timbratura_orfana", "giornata_hr"] },
  { chiave: "cantiere", titolo: "Ore di cantiere", spiega: "I rapportini vanno approvati e le loro ore riportate nelle presenze.", tipi: ["rapportino_attesa", "rapportino_senza_persona", "rapportino_da_consolidare", "assenza_rapportino"] },
  { chiave: "vuoti", titolo: "Giorni senza niente", spiega: "Giorni di lavoro in cui non risulta né una presenza né un'assenza.", tipi: ["giornata_mancante"] },
];

export interface GruppoOstacoli { tipo: TipoOstacolo; totale: number; righe: (RigaRiepilogoMese & { record_id: string | null })[] }
export interface StatoPasso { chiave: PassoChiusura; titolo: string; spiega: string; totale: number; gruppi: GruppoOstacoli[] }

/** Con la migrazione 20300102090000 il conto è completo; senza, si conta quello che c'è (al massimo 250). */
export function passiChiusura(c: ControlloHrMese): { passi: StatoPasso[]; completo: boolean } {
  const righe = new Map<string, RigaRiepilogoMese & { record_id: string | null }>();
  for (const o of c.ostacoli) {
    const k = `${o.tipo}|${o.profilo_id ?? ""}`, r = righe.get(k);
    if (!r) righe.set(k, { tipo: o.tipo, profilo_id: o.profilo_id, n: 1, dal: o.data, al: o.data, record_id: o.record_id });
    else { r.n++; r.dal = [r.dal, o.data].filter(Boolean).sort()[0] ?? null; r.al = [r.al, o.data].filter(Boolean).sort().at(-1) ?? null; }
  }
  if (c.riepilogo) for (const r of c.riepilogo) righe.set(`${r.tipo}|${r.profilo_id ?? ""}`, { ...r, record_id: righe.get(`${r.tipo}|${r.profilo_id ?? ""}`)?.record_id ?? null });
  const tutte = [...righe.values()];
  const passi = PASSI_CHIUSURA.map(({ chiave, titolo, spiega, tipi }) => {
    const gruppi = tipi.flatMap((tipo): GruppoOstacoli[] => {
      const sue = tutte.filter((r) => r.tipo === tipo).sort((a, b) => b.n - a.n);
      return sue.length ? [{ tipo, righe: sue, totale: sue.reduce((s, r) => s + r.n, 0) }] : [];
    });
    return { chiave, titolo, spiega, gruppi, totale: gruppi.reduce((s, g) => s + g.totale, 0) };
  });
  return { passi, completo: !!c.riepilogo || c.ostacoli.length === c.totale };
}

export interface VoceCantiere { profilo: string; data: string; ore: number }
/**
 * Le ore dei rapportini approvati, una riga per persona e giorno. Il giorno con qualcosa ancora da approvare resta fuori:
 * il totale non sarebbe quello vero. Chi ha due schede non si indovina.
 */
export function vociDaCantiere(lines: readonly Pick<DailyHoursLine, "employeeId" | "day" | "hours" | "pending">[],
  profili: readonly { id: string; employee_id: string | null }[], ammessi: ReadonlySet<string>): VoceCantiere[] {
  const perDipendente = new Map<string, string | null>();
  for (const p of profili) if (p.employee_id) perDipendente.set(p.employee_id, perDipendente.has(p.employee_id) ? null : p.id);
  const voci = new Map<string, VoceCantiere>(), sospesi = new Set<string>();
  for (const l of lines) {
    const profilo = perDipendente.get(l.employeeId);
    if (!profilo || !ammessi.has(profilo)) continue;
    const k = `${profilo}|${l.day}`;
    if (l.pending) { sospesi.add(k); continue; }
    const v = voci.get(k) ?? { profilo, data: l.day, ore: 0 };
    v.ore = Math.round((v.ore + l.hours) * 100) / 100; voci.set(k, v);
  }
  return [...voci].filter(([k, v]) => !sospesi.has(k) && v.ore > 0 && v.ore <= 24).map(([, v]) => v);
}

/** Sotto il quarto d'ora sono i minuti della timbratura, non ore sbagliate. */
export const TOLLERANZA_ORE = 0.25;
export interface GiornataDiversa<L> { profilo: string; data: string; cantiere: number; presenza: number; linee: L[] }
/**
 * Le giornate in cui le ore dei rapportini approvati e quelle della presenza non sono le stesse. Restano fuori quelle che
 * hanno già il loro passo: rapportini da approvare, presenza che manca, cantiere in un giorno di assenza, doppia scheda.
 */
export function giornateDiverse<L extends Pick<DailyHoursLine, "employeeId" | "day" | "hours" | "pending">>(
  lines: readonly L[], profili: readonly { id: string; employee_id: string | null }[],
  giornate: readonly { profilo_id: string; data: string; stato: string; ore_lavorate: number | string | null }[],
): GiornataDiversa<L>[] {
  const ids = new Set(profili.filter((p) => p.employee_id).map((p) => p.id));
  const presenze = new Map(giornate.filter((g) => ids.has(g.profilo_id)).map((g) => [`${g.profilo_id}|${g.data}`, g]));
  const profiloDi = new Map(profili.filter((p) => p.employee_id).map((p) => [p.employee_id!, p.id]));
  return vociDaCantiere(lines, profili, ids).flatMap((v) => {
    const g = presenze.get(`${v.profilo}|${v.data}`), presenza = Number(g?.ore_lavorate ?? 0);
    if (!g || !Number.isFinite(presenza) || (g.stato !== "presente" && presenza === 0)) return [];
    if (Math.round(Math.abs(v.ore - presenza) * 100) / 100 <= TOLLERANZA_ORE) return [];
    return [{ profilo: v.profilo, data: v.data, cantiere: v.ore, presenza, linee: lines.filter((l) => l.day === v.data && profiloDi.get(l.employeeId) === v.profilo) }];
  }).sort((a, b) => a.data.localeCompare(b.data) || a.profilo.localeCompare(b.profilo));
}
