import { format } from "date-fns";

export const giornoLocale = (iso: string) => iso.length === 10 ? iso : format(new Date(iso), "yyyy-MM-dd");
export type FinestraAds = { da: string; a: string };

export async function leggiReport<T>(pagina: (da: number, a: number) => PromiseLike<{data: T[] | null; error: unknown}>) {
  const righe: T[] = [];
  for (let da = 0; ; da += 500) {
    const { data, error } = await pagina(da, da + 499);
    if (error) throw error;
    if (!data) throw new Error("Risposta del report incompleta");
    righe.push(...data);
    if (data.length < 500) return righe;
  }
}

export async function perContatti<T>(ids: string[], carica: (lotto: string[]) => Promise<T[]>) {
  const unici = [...new Set(ids)];
  const risultati: T[] = [];
  for (let i = 0; i < unici.length; i += 75) risultati.push(...await carica(unici.slice(i, i + 75)));
  return risultati;
}

export function punteggiReport<T extends { last_score_update?: string | null; lead_score?: string | number | null; icp_score?: string | number | null }>(c: T, configured: boolean) {
  if (configured || c.last_score_update) return c;
  return { ...c, lead_score: Number(c.lead_score) === 0 ? null : c.lead_score,
    icp_score: Number(c.icp_score) === 0 ? null : c.icp_score };
}

export interface RigaPipeline {
  id: string;
  assigned_to: string | null;
  next_action: string | null;
  next_action_date: string | null;
  expected_close_date: string | null;
  last_activity_at: string | null;
  created_at: string;
  value: number;
}

export function gruppiPipeline<T extends RigaPipeline>(rows: T[], oggi: string, limite: string, team?: Set<string>) {
  const tutte = [...new Map(rows.map(r => [r.id, r])).values()];
  const incluse = tutte.filter(r => !team || (r.assigned_to && team.has(r.assigned_to)));
  const senza = tutte.filter(r => !r.assigned_to);
  const fuori = tutte.filter(r => team && r.assigned_to && !team.has(r.assigned_to));
  const gruppi: Record<string,T[]> = { "Aperte": incluse, "Senza azione": [], "Azione senza data": [],
    "Azioni scadute": [], "In agenda oggi": [], "Programmate": [], "Ferme da oltre 14 giorni": [],
    "Chiusura scaduta": [], "Priorità": [] };
  for (const r of incluse) {
    const data = r.next_action_date && giornoLocale(r.next_action_date);
    const stato = !data ? (r.next_action?.trim() ? "Azione senza data" : "Senza azione")
      : data < oggi ? "Azioni scadute" : data === oggi ? "In agenda oggi" : "Programmate";
    gruppi[stato].push(r);
    const ferma = giornoLocale(r.last_activity_at ?? r.created_at) < limite;
    if (ferma) gruppi["Ferme da oltre 14 giorni"].push(r);
    if (r.expected_close_date && giornoLocale(r.expected_close_date) < oggi) gruppi["Chiusura scaduta"].push(r);
    if (ferma || !data || data < oggi) gruppi["Priorità"].push(r);
  }
  return { gruppi, senza, fuori, tutte };
}

export function schedaReport(parametri: string, requestedTab: string, tab: string) {
    const next = new URLSearchParams(parametri);
    if (next.get("tab") === "venditori" && next.has("periodo") && !next.has("intervallo")) next.set("intervallo", next.get("periodo")!);
    if (requestedTab === "oggi") next.set("oggiPeriodo", next.get("periodo") ?? "30d");
    next.delete("vista"); next.delete("periodo");
    if (tab === "oggi" && next.has("oggiPeriodo")) next.set("periodo", next.get("oggiPeriodo")!);
    next.delete("tab"); next.set("tab", tab);
    return next;
}

export function ordinaPriorita<T extends RigaPipeline>(rows: T[], oggi: string) {
  function urgenza(r:T) {
    if (r.next_action_date && giornoLocale(r.next_action_date) < oggi) return 0;
    if (r.next_action_date && giornoLocale(r.next_action_date) === oggi) return 1;
    if (r.expected_close_date && giornoLocale(r.expected_close_date) < oggi) return 2;
    return r.next_action_date ? 4 : 3;
  }
  return [...rows].sort((a,b) => urgenza(a)-urgenza(b) || (b.value ?? 0)-(a.value ?? 0)
    || (a.next_action_date ?? a.created_at).localeCompare(b.next_action_date ?? b.created_at) || a.id.localeCompare(b.id));
}
