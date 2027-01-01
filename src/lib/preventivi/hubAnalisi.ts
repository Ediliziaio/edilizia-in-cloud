import { MOTIVI_PERDITA_DEFAULT } from "@/lib/opportunita/motiviPerdita";
import type { Perdita } from "./motivoPerdita";
import { eScaduto, mapClassicoStato } from "./statoUnificato";

export type RigaAnalisi = {
  source?: string | null;
  id: string;
  quote_number: string;
  status: string;
  created_at: string;
  total: number | null;
  approval_status: string | null;
  salesperson_id: string | null;
  tipo_lavoro: string | null;
  template_id: string | null;
  viewed_at: string | null;
  sent_at: string | null;
  signed_at: string | null;
  refused_motivo: string | null;
  refused_reason: string | null;
  ai_close_probability_pct: number | null;
  discount_percent: number | null;
  subtotal?: number | null;
  discount_amount?: number | null;
  prezzo_manuale?: number | null;
  commission_amount_snapshot: number | null;
  totale_costo_interno: number | null;
  margine_totale_percentuale: number | null;
};

// Pagine sotto il limite di 1.000 record del servizio, con ordinamento stabile.
export async function leggiPagine<T>(
  load: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  size = 500,
) {
  const result: T[] = [];
  for (;;) {
    const { data, error } = await load(result.length, result.length + size - 1);
    if (error) throw error;
    if (!data?.length) return result;
    result.push(...data);
    if (data.length < size) return result;
  }
}

export function mediana(values: number[]) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length ? (sorted[mid] + sorted[Math.floor((sorted.length - 1) / 2)]) / 2 : null;
}

export function margine(r: RigaAnalisi) {
  // Zero è il valore di partenza della colonna: senza un costo scritto il margine non si sa, nemmeno se dice 100%.
  return Number(r.totale_costo_interno) > 0 ? r.margine_totale_percentuale : null;
}
export function filtroRighe(rows: RigaAnalisi[], sp: string, stato: string) {
  return rows.filter(
    (r) =>
      (sp === "tutti" || (r.salesperson_id ?? "none") === sp) &&
      (stato === "tutti" || (r.approval_status ?? "not_required") === stato),
  );
}
export const vinte = (r: RigaAnalisi) => mapClassicoStato(r.status) === "vinto";
// Uno scaduto non è una perdita: il cliente non ha risposto. Contarlo fra i persi faceva crollare la conversione.
export const perse = (r: RigaAnalisi) => mapClassicoStato(r.status) === "perso" && !eScaduto(r.status);
export const scadute = (r: RigaAnalisi) => eScaduto(r.status);

/** Un preventivo di modulo segnato perso sul progetto: il suo documento, se c'è, può essere rimasto «inviata». */
export type PersoModulo = { id: string; source: string; numero: string; totale: number | null; created_at: string };

/**
 * Le perdite segnate dall'ufficio. `rows` sono i documenti, con stato e motivo corretti; `senzaDocumento` i persi
 * dei preventivatori mai mandati in firma: entrano solo nei motivi, perché dei loro vinti qui non c'è traccia.
 */
export function conPerditeUfficio(rows: RigaAnalisi[], persi: PersoModulo[], motivi: Map<string, Perdita>) {
  const perSource = new Map(persi.map((p) => [p.source, p]));
  const conDocumento = new Set<string>();
  const nuove = rows.map((r) => {
    const perso = r.source ? perSource.get(r.source) : undefined;
    if (perso) conDocumento.add(perso.source);
    const ufficio = motivi.get(r.id) ?? (perso && motivi.get(perso.id));
    const status = perso && !vinte(r) ? "rifiutata" : r.status;
    return { ...r, status, refused_motivo: r.refused_motivo || (r.refused_reason ? null : ufficio?.motivo ?? null) };
  });
  const senzaDocumento = persi.filter((p) => !conDocumento.has(p.source)).map((p): RigaAnalisi => ({
    id: p.id, source: p.source, quote_number: p.numero, status: "rifiutata", created_at: p.created_at, total: p.totale,
    approval_status: null, salesperson_id: null, tipo_lavoro: null, template_id: null, viewed_at: null, sent_at: null, signed_at: null,
    refused_motivo: motivi.get(p.id)?.motivo ?? null, refused_reason: null, ai_close_probability_pct: null, discount_percent: null,
    commission_amount_snapshot: null, totale_costo_interno: null, margine_totale_percentuale: null,
  }));
  return { rows: nuove, senzaDocumento };
}

/** Un motivo solo per la stessa causa: la scheda del cliente scrive «tempi», le trattative «timing». */
export const chiaveMotivo = (r: RigaAnalisi) => {
  const m = (r.refused_motivo || r.refused_reason || "").trim();
  return m === "tempi" ? "timing" : m;
};
/** Il nome del motivo standard, da tradurre; null se è un motivo dell'azienda o un testo libero. */
export const nomeMotivo = (chiave: string) => MOTIVI_PERDITA_DEFAULT.find((m) => m.value === chiave)?.label ?? null;
export const euroTot = (rows: RigaAnalisi[]) => rows.reduce((n, r) => n + (r.total ?? 0), 0);
export const media = (a: (number | null)[]) => {
  const v = a.filter((n): n is number => n != null && Number.isFinite(n));
  return v.length ? v.reduce((s, n) => s + n, 0) / v.length : null;
};
export function riepilogo(rows: RigaAnalisi[]) {
  const won = rows.filter(vinte);
  const closed = won.length + rows.filter(perse).length;
  const margins = won.map(margine).filter((x): x is number => x != null);
  const forecast = rows.filter(
    (r) =>
      mapClassicoStato(r.status) === "in_corso" &&
      r.total != null &&
      r.ai_close_probability_pct != null &&
      r.ai_close_probability_pct >= 0 &&
      r.ai_close_probability_pct <= 100,
  );
  return {
    won,
    closed,
    scaduti: rows.filter(scadute).length,
    total: euroTot(won),
    conversion: closed ? (100 * won.length) / closed : null,
    margin: mediana(margins),
    coverage: margins.length,
    discount: media(won.map((r) => r.discount_percent)),
    average: media(won.map((r) => r.total)),
    countForecast: forecast.length,
    forecast: forecast.reduce((n, r) => n + ((r.total ?? 0) * (r.ai_close_probability_pct ?? 0)) / 100, 0),
  };
}
export function raggruppa(rows: RigaAnalisi[], key: (r: RigaAnalisi) => string) {
  const groups = new Map<string, RigaAnalisi[]>();
  for (const row of rows) {
    const k = key(row);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(row);
  }
  return Array.from(groups, ([name, items]) => ({ name, items, ...riepilogo(items) })).sort(
    (a, b) => b.total - a.total || b.items.length - a.items.length,
  );
}
export function simulaSconto(base: number, costo: number | null, pct: number) {
  if (!Number.isFinite(base) || base <= 0 || !Number.isFinite(pct) || pct < 0 || pct > 100) return null;
  const netto = Math.round(base * (100 - pct)) / 100;
  const utile = costo != null && costo > 0 ? Math.round((netto - costo) * 100) / 100 : null;
  return { netto, utile, margine: utile != null && netto > 0 ? (utile * 100) / netto : null };
}
export function mesiPrima(data: Date, n: number) {
  const d = new Date(data);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(last, data.getUTCDate()));
  return d.toISOString();
}
// Tutti i mesi del periodo, anche quelli senza preventivi: un buco si deve vedere.
export function mesiDelPeriodo(start: string, end: string) {
  const mesi: string[] = [];
  let [anno, mese] = start.slice(0, 7).split("-").map(Number);
  while (mesi.length < 60) {
    const chiave = anno + "-" + String(mese).padStart(2, "0");
    if (chiave > end.slice(0, 7)) break;
    mesi.push(chiave);
    if (++mese > 12) {
      mese = 1;
      anno++;
    }
  }
  return mesi;
}
