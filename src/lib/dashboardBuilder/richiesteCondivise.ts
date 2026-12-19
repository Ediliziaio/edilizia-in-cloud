/**
 * Le richieste di una dashboard, una volta sola.
 *
 * Ogni numero di una dashboard è una lettura di `get_metric`: il valore di un widget, il
 * confronto col periodo prima, gli operandi di una formula, il valore sul periodo bloccato.
 * Qui c'è UNA chiave per lettura (metrica, filtro che vale davvero, aggregazione,
 * scomposizione, confronto) e UNA funzione che la esegue: l'anteprima dell'editor, i KPI
 * calcolati e i confronti passano tutti da qui, così due widget (o un widget e una formula)
 * che chiedono la stessa cosa fanno una richiesta sola.
 *
 * Il confronto sta nella chiave come intenzione («periodo prima», «anno prima»), non come
 * date: l'intervallo si calcola al momento della lettura e viaggia col risultato. La chiave
 * resta così la stessa da un minuto all'altro e la cache serve davvero.
 */
import type { QueryClient } from "@tanstack/react-query";
import { getMetric, type EsitoExtraBatch, type RichiestaBatch } from "./api";
import { ErroreFormula, leggiFormula, metricheDellaFormula, type NodoFormula } from "./formulaEngine";
import { confrontabile } from "./metricRegistry";
import { filtroDiConfronto, filtroNormalizzato, type Confronto } from "./periodi";
import type {
  Aggregation,
  BreakdownDim,
  DashboardLayout,
  DashboardWidget,
  MetricResult,
  WidgetFilter,
} from "./types";

/** Per quanto un numero della dashboard resta buono: uguale per batch, anteprima e letture singole. */
export const STALE_DATI_DASHBOARD = 30_000;

/** Quante letture in più il batch accetta in una chiamata (il database ha lo stesso tetto). */
export const MASSIMO_RICHIESTE_BATCH = 100;

export interface Richiesta {
  metric: string;
  /** Il filtro che vale per il widget; per un confronto è quello del periodo in corso. */
  filters: WidgetFilter;
  aggregation: Aggregation | null;
  breakdown: BreakdownDim;
  /** Se c'è, la lettura è sul periodo di confronto di `filters`. */
  confronto?: Confronto | null;
}

export interface EsitoRichiesta extends MetricResult {
  /** L'intervallo letto, per una richiesta di confronto. */
  intervalloConfronto?: { from: string; to: string };
  /** Arrivato insieme al batch della dashboard, non da una lettura sua. */
  dalBatch?: boolean;
}

/** JSON con le chiavi in ordine e senza gli `undefined`: due filtri uguali danno la stessa chiave. */
function ordinato(valore: unknown): unknown {
  if (Array.isArray(valore)) return valore.map(ordinato);
  if (valore && typeof valore === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(valore as Record<string, unknown>).sort()) {
      const v = (valore as Record<string, unknown>)[k];
      if (v !== undefined) out[k] = ordinato(v);
    }
    return out;
  }
  return valore;
}

export function chiaveRichiesta(r: Richiesta): string {
  return JSON.stringify([r.metric, ordinato(r.filters ?? {}), r.aggregation ?? null, r.breakdown ?? "none", r.confronto ?? null]);
}

export const queryKeyRichiesta = (r: Richiesta) => ["dashboard-builder", "richiesta", chiaveRichiesta(r)] as const;

/** «Adesso» al minuto: le letture partite insieme confrontano lo stesso intervallo. */
export function minutoCorrente(): Date {
  return new Date(Math.floor(Date.now() / 60_000) * 60_000);
}

/** Il filtro da mandare al database: per un confronto, l'intervallo di confronto. */
export function filtroDaMandare(r: Richiesta, adesso: Date): WidgetFilter {
  return r.confronto ? filtroDiConfronto(r.filters, r.confronto, adesso) : r.filters;
}

function conIntervallo(r: Richiesta, filtro: WidgetFilter, esito: MetricResult): EsitoRichiesta {
  if (!r.confronto || !filtro.from || !filtro.to) return esito;
  return { ...esito, intervalloConfronto: { from: filtro.from, to: filtro.to } };
}

export async function eseguiRichiesta(r: Richiesta): Promise<EsitoRichiesta> {
  const filtro = filtroDaMandare(r, minutoCorrente());
  const esito = await getMetric({ metricId: r.metric, filters: filtro, aggregation: r.aggregation, breakdown: r.breakdown });
  return conIntervallo(r, filtro, esito);
}

/** Le opzioni di react-query di una richiesta: stessa chiave e stessa durata ovunque. */
export function opzioniRichiesta(r: Richiesta, enabled: boolean) {
  return {
    queryKey: queryKeyRichiesta(r),
    queryFn: () => eseguiRichiesta(r),
    enabled,
    staleTime: STALE_DATI_DASHBOARD,
    retry: false,
  } as const;
}

// ═══════════════════════════════════════════════════════════════
// Il piano: cosa serve a ogni widget
// ═══════════════════════════════════════════════════════════════

const CHIAVI_PERIODO = ["period", "from", "to"] as const;

/** Il filtro che vale davvero per un widget. */
export function filtroEffettivo(
  widget: DashboardWidget,
  globali: WidgetFilter | undefined,
  override: WidgetFilter | null | undefined,
): WidgetFilter {
  const proprio = widget.config?.filter ?? {};
  const base: WidgetFilter = { ...(globali ?? {}), ...proprio, ...(override ?? {}) };
  if (proprio.lockPeriod && proprio.period) {
    for (const k of CHIAVI_PERIODO) {
      if (proprio[k] === undefined) delete base[k];
      else (base as Record<string, unknown>)[k] = proprio[k];
    }
  }
  delete base.lockPeriod;
  return base;
}

/**
 * Il batch del database applica il periodo di chi guarda sopra quello del widget, anche se è
 * bloccato. Il valore va riletto solo se così il periodo è cambiato davvero: chi sceglie lo
 * stesso periodo del widget ha già il numero giusto.
 */
function ilBatchSbagliaPeriodo(widget: DashboardWidget, globali: WidgetFilter | undefined, override: WidgetFilter | null | undefined): boolean {
  const proprio = widget.config?.filter ?? {};
  if (!proprio.lockPeriod || !proprio.period || !override?.period) return false;
  const delBatch: WidgetFilter = { ...(globali ?? {}), ...proprio, ...override };
  const giusto = filtroEffettivo(widget, globali, override);
  return CHIAVI_PERIODO.some((k) => (delBatch[k] ?? null) !== (giusto[k] ?? null));
}

function confrontoDi(widget: DashboardWidget): Confronto | null {
  const c = widget.config?.compareTo;
  if (c !== "prev_period" && c !== "prev_year") return null;
  return widget.type === "kpi_card" || widget.type === "stat_tile" ? c : null;
}

export interface Piano {
  widget: DashboardWidget;
  filtro: WidgetFilter;
  /** Widget con metrica: la lettura del suo valore (la fa il batch, o l'anteprima dell'editor). */
  base?: Richiesta;
  /** KPI calcolato: albero e operandi. */
  formula?: { albero: NodoFormula; metriche: string[]; errore?: string };
  operandi?: Richiesta[];
  /** Il batch ha usato un periodo diverso da quello bloccato: il valore va riletto. */
  rilettura?: Richiesta;
  confronto?: { modo: Confronto; richieste: Richiesta[] };
}

function leggiSenzaLanciare(testo: string): { albero?: NodoFormula; metriche: string[]; errore?: string } {
  try {
    const albero = leggiFormula(testo);
    const metriche = metricheDellaFormula(albero);
    if (metriche.length === 0) return { metriche, errore: "La formula non usa nessuna metrica." };
    return { albero, metriche };
  } catch (e) {
    return { metriche: [], errore: e instanceof ErroreFormula ? e.message : "Formula non valida." };
  }
}

/** Per ogni widget che legge qualcosa: il suo valore e ciò che gli serve in più. */
export function pianiDelLayout(layout: DashboardLayout | null | undefined, override?: WidgetFilter | null): Piano[] {
  const out: Piano[] = [];
  for (const widget of layout?.widgets ?? []) {
    const cfg = widget.config ?? {};
    if (widget.type === "text_markdown" || widget.type === "divider") continue;
    const filtro = filtroEffettivo(widget, layout?.globalFilters, override);
    const modo = confrontoDi(widget);
    const piano: Piano = { widget, filtro };

    if (!cfg.metric && cfg.formula) {
      // L'esistenza della metrica la controlla il database a ogni lettura: qui basta la grammatica.
      const esito = leggiSenzaLanciare(cfg.formula);
      if (!esito.albero) {
        piano.formula = { albero: { tipo: "numero", valore: 0 }, metriche: [], errore: esito.errore };
      } else {
        piano.formula = { albero: esito.albero, metriche: esito.metriche };
        piano.operandi = esito.metriche.map((m): Richiesta => ({ metric: m, filters: filtro, aggregation: null, breakdown: "none" }));
        if (modo && esito.metriche.every(confrontabile)) {
          piano.confronto = {
            modo,
            richieste: esito.metriche.map((m): Richiesta => ({ metric: m, filters: filtro, aggregation: null, breakdown: "none", confronto: modo })),
          };
        }
      }
      out.push(piano);
      continue;
    }
    if (!cfg.metric) continue;

    piano.base = { metric: cfg.metric, filters: filtro, aggregation: cfg.aggregation ?? null, breakdown: cfg.breakdown ?? "none" };
    if (ilBatchSbagliaPeriodo(widget, layout?.globalFilters, override)) piano.rilettura = piano.base;
    if (modo && confrontabile(cfg.metric)) {
      piano.confronto = {
        modo,
        richieste: [{ metric: cfg.metric, filters: filtro, aggregation: cfg.aggregation ?? null, breakdown: "none", confronto: modo }],
      };
    }
    out.push(piano);
  }
  return out;
}

/** Le richieste senza doppioni, nell'ordine in cui compaiono. */
export function senzaDoppioni(richieste: Iterable<Richiesta>): Richiesta[] {
  const uniche = new Map<string, Richiesta>();
  for (const r of richieste) {
    const k = chiaveRichiesta(r);
    if (!uniche.has(k)) uniche.set(k, r);
  }
  return [...uniche.values()];
}

/** L'anteprima dell'editor: i valori dei widget con metrica. N widget uguali, una richiesta. */
export function richiesteDeiValori(piani: Piano[]): Richiesta[] {
  return senzaDoppioni(piani.flatMap((p) => (p.base ? [p.base] : [])));
}

/** Ciò che il valore dei widget non dà: operandi delle formule, valori sul periodo bloccato, confronti. */
export function richiesteInPiu(piani: Piano[]): Richiesta[] {
  return senzaDoppioni(piani.flatMap((p) => [
    ...(p.operandi ?? []),
    ...(p.rilettura ? [p.rilettura] : []),
    ...(p.confronto?.richieste ?? []),
  ]));
}

// ═══════════════════════════════════════════════════════════════
// Insieme al batch
// ═══════════════════════════════════════════════════════════════

/** Le letture in più, come le vuole `resolve_dashboard`: il confronto è già un intervallo. */
export function perIlBatch(richieste: Richiesta[], adesso: Date): RichiestaBatch[] {
  return richieste.slice(0, MASSIMO_RICHIESTE_BATCH).map((r) => ({
    k: chiaveRichiesta(r),
    m: r.metric,
    f: (filtroNormalizzato(filtroDaMandare(r, adesso)) ?? {}) as Record<string, unknown>,
    a: r.aggregation ?? null,
    b: r.breakdown ?? "none",
  }));
}

/**
 * Mette nella cache le letture arrivate col batch: chi le chiede dopo (useWidgetArricchiti)
 * le trova e non parte. Se il database non le restituisce (funzione di prima, o lettura
 * fallita) non si scrive niente e la lettura singola parte come sempre.
 */
export function seminaDalBatch(
  client: QueryClient,
  richieste: Richiesta[],
  extra: Record<string, EsitoExtraBatch> | null | undefined,
  adesso: Date,
): number {
  if (!extra) return 0;
  let seminate = 0;
  for (const r of richieste) {
    const e = extra[chiaveRichiesta(r)];
    if (!e || e.status !== "ok" || !e.meta) continue;
    const esito: EsitoRichiesta = {
      ...conIntervallo(r, filtroDaMandare(r, adesso), { value: e.value ?? null, breakdown: e.breakdown ?? [], meta: e.meta }),
      dalBatch: true,
    };
    client.setQueryData(queryKeyRichiesta(r), esito);
    seminate += 1;
  }
  return seminate;
}
