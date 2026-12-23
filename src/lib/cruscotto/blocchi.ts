/**
 * Di cosa è fatta una dashboard: una fila di blocchi (23/12/2026).
 *
 * Le quattro del Cruscotto e quelle create da chi le usa sono la stessa cosa: riquadri e numeri già
 * pronti delle aree, più numeri, grafici e tabelle costruiti dalle metriche. Qui si leggono dal
 * database e si riscrivono, sempre come `widgets` di `dashboards`: un blocco di un'area è un widget di
 * testo con scritto da quale area viene, così non servono tabelle né regole di accesso in più.
 */
import { NUMERI, PANNELLI, type DefPannello, type IdScheda } from "@/lib/cruscotto/pannelli";
import type { DashboardWidget, WidgetType } from "@/lib/dashboardBuilder/types";

export type VoceNumero = { id: string; area: IdScheda; numero: string } | { id: string; widget: DashboardWidget };

interface Comune {
  id: string;
  /** Allargato a tutta la riga da chi l'ha messo. */
  largo?: boolean;
}
export type Blocco =
  | (Comune & { tipo: "numeri"; titolo: string; voci: VoceNumero[] })
  | (Comune & { tipo: "area"; area: IdScheda; riquadro: string })
  | (Comune & { tipo: "widget"; widget: DashboardWidget })
  | (Comune & { tipo: "titolo"; titolo: string });

/** Quanti numeri stanno in un riquadro prima di aprirne un altro. */
export const MASSIMO_NUMERI = 8;
/** Il database rifiuta una dashboard con più widget di così. */
export const MASSIMO_WIDGET = 50;

/** Diverse apposta: «Scaduto» e «Appuntamenti» sono sia un numero sia un riquadro, e stanno nella stessa dashboard. */
export const chiaveNumero = (area: IdScheda, numero: string) => `numero:${area}:${numero}`;
export const chiaveRiquadro = (area: IdScheda, riquadro: string) => `${area}:${riquadro}`;
const DI_NUMERO: ReadonlySet<WidgetType> = new Set<WidgetType>(["kpi_card", "stat_tile", "progress", "gauge"]);
const eArea = (x: unknown): x is IdScheda => typeof x === "string" && Object.prototype.hasOwnProperty.call(PANNELLI, x);

export const definizioneRiquadro = (area: IdScheda, id: string) => PANNELLI[area].find((d) => d.id === id);
export const definizioneNumero = (area: IdScheda, id: string) => NUMERI[area].find((n) => n.id === id);

// ───────────────────────── Leggere ─────────────────────────

type Letto = { voce: VoceNumero } | { blocco: Blocco } | { sezione: string; id: string } | null;

function leggiWidget(w: DashboardWidget): Letto {
  const cfg = w.config ?? {};
  if (w.type === "divider") return { sezione: cfg.title?.trim() ?? "", id: w.id };
  if (cfg.area !== undefined) {
    if (!eArea(cfg.area)) return null;
    if (cfg.numero !== undefined) return definizioneNumero(cfg.area, cfg.numero) ? { voce: { id: chiaveNumero(cfg.area, cfg.numero), area: cfg.area, numero: cfg.numero } } : null;
    if (!cfg.riquadro || !definizioneRiquadro(cfg.area, cfg.riquadro)) return null;
    return { blocco: { tipo: "area", id: chiaveRiquadro(cfg.area, cfg.riquadro), area: cfg.area, riquadro: cfg.riquadro, ...(w.w > 7 ? { largo: true } : {}) } };
  }
  if (DI_NUMERO.has(w.type)) return { voce: { id: w.id, widget: w } };
  return { blocco: { tipo: "widget", id: w.id, widget: w, ...(w.w > 7 ? { largo: true } : {}) } };
}

/** I widget salvati come fila di blocchi: i numeri vicini fanno un riquadro solo, col titolo della sezione che li precede. */
export function leggiBlocchi(widgets: readonly DashboardWidget[] | null | undefined): Blocco[] {
  const buoni = (Array.isArray(widgets) ? widgets : []).filter((w) => typeof w?.id === "string" && typeof w.type === "string");
  const inFila = [...buoni].sort((a, b) => (a.y ?? 0) - (b.y ?? 0) || (a.x ?? 0) - (b.x ?? 0));
  const blocchi: Blocco[] = [];
  const messi = new Set<string>();
  let sezione: { sezione: string; id: string } | null = null;
  const chiudiSezione = () => {
    if (sezione?.sezione) blocchi.push({ tipo: "titolo", id: sezione.id, titolo: sezione.sezione });
    sezione = null;
  };
  for (const w of inFila) {
    const letto = leggiWidget(w);
    if (!letto) continue;
    if ("sezione" in letto) {
      chiudiSezione();
      sezione = letto;
      continue;
    }
    const id = "voce" in letto ? letto.voce.id : letto.blocco.id;
    if (messi.has(id)) continue;
    messi.add(id);
    if ("blocco" in letto) {
      chiudiSezione();
      blocchi.push(letto.blocco);
      continue;
    }
    const aperto = blocchi[blocchi.length - 1];
    if (!sezione && aperto?.tipo === "numeri") aperto.voci.push(letto.voce);
    else {
      const testata = sezione as { sezione: string; id: string } | null;
      blocchi.push({ tipo: "numeri", id: testata?.id ?? `numeri-${id}`, titolo: testata?.sezione ?? "", voci: [letto.voce] });
      sezione = null;
    }
  }
  chiudiSezione();
  return blocchi;
}

// ───────────────────────── Scrivere ─────────────────────────

/** I blocchi come widget da salvare. Le caselle seguono l'ordine: dodici colonne, senza buchi né sovrapposizioni. */
export function scriviBlocchi(blocchi: readonly Blocco[]): DashboardWidget[] {
  const widgets: DashboardWidget[] = [];
  let [x, y, alta] = [0, 0, 0];
  const aCapo = () => { if (x > 0) { y += alta; x = 0; alta = 0; } };
  const metti = (w: Pick<DashboardWidget, "id" | "type" | "config">, largo: number, alto: number) => {
    if (x + largo > 12) aCapo();
    widgets.push({ ...w, x, y, w: largo, h: alto });
    x += largo;
    alta = Math.max(alta, alto);
  };
  for (const b of blocchi) {
    if (b.tipo === "titolo") {
      if (!b.titolo.trim()) continue;
      aCapo();
      metti({ id: b.id, type: "divider", config: { title: b.titolo.trim() } }, 12, 1);
    } else if (b.tipo === "numeri") {
      if (b.voci.length === 0) continue;
      // Una sezione anche senza titolo: dice dove comincia il riquadro.
      aCapo();
      metti({ id: b.id, type: "divider", config: { title: b.titolo.trim() } }, 12, 1);
      for (const v of b.voci) {
        if ("widget" in v) metti({ id: v.id, type: v.widget.type, config: v.widget.config }, 3, 2);
        else metti({ id: v.id, type: "text_markdown", config: { title: definizioneNumero(v.area, v.numero)?.nome ?? v.numero, area: v.area, numero: v.numero } }, 3, 2);
      }
      aCapo();
    } else if (b.tipo === "area") {
      metti({ id: b.id, type: "text_markdown", config: { title: definizioneRiquadro(b.area, b.riquadro)?.nome ?? b.riquadro, area: b.area, riquadro: b.riquadro } }, b.largo ? 12 : 6, 4);
    } else {
      metti({ id: b.id, type: b.widget.type, config: b.widget.config }, b.largo ? 12 : 6, 4);
    }
  }
  return widgets;
}

export const contaWidget = (blocchi: readonly Blocco[]) => scriviBlocchi(blocchi).length;

/** Le aree di cui servono i dati. */
export function areeDeiBlocchi(blocchi: readonly Blocco[]): Set<IdScheda> {
  const aree = new Set<IdScheda>();
  for (const b of blocchi) {
    if (b.tipo === "area") aree.add(b.area);
    if (b.tipo === "numeri") for (const v of b.voci) if ("area" in v) aree.add(v.area);
  }
  return aree;
}

/** I widget che chiedono un calcolo al database: quelli dei blocchi e quelli in mostra prima di aggiungerli. */
export function widgetDeiBlocchi(blocchi: readonly Blocco[], inPiu: readonly DashboardWidget[] = []): DashboardWidget[] {
  const tutti = [...blocchi.flatMap((b) => (b.tipo === "widget" ? [b.widget] : b.tipo === "numeri" ? b.voci.flatMap((v) => ("widget" in v ? [v.widget] : [])) : [])), ...inPiu];
  return [...new Map(tutti.filter((w) => w.config?.metric || w.config?.formula).map((w) => [w.id, w] as const)).values()];
}

/** Metriche che fotografano oggi, le stesse del registro (`metricRegistry`): scritte qui per non caricarlo con la cornice. */
export const METRICHE_A_OGGI: ReadonlySet<string> = new Set([
  "orders_open", "orders_by_status", "customers_total", "overdue_receivables", "installments_overdue", "cashflow_forecast_30d",
  "cash_balance", "opportunities_open", "pipeline_value", "stock_low",
]);
/** Un andamento mostra sempre dodici mesi: su «Ultimi 7 giorni» sarebbe una barra sola. */
export const eAndamento = ({ config }: DashboardWidget) => ["month", "week", "day"].includes(config?.breakdown ?? "");
const widgetSegueIlPeriodo = (w: DashboardWidget) => w.type !== "text_markdown" && w.type !== "divider"
  && !w.config?.filter?.lockPeriod && !eAndamento(w) && !METRICHE_A_OGGI.has(w.config?.metric ?? "");

/** Il comando del periodo c'è solo se almeno un numero o un riquadro cambia con lui. */
export const seguonoIlPeriodo = (blocchi: readonly Blocco[]) => blocchi.some((b) => {
  if (b.tipo === "area") return !definizioneRiquadro(b.area, b.riquadro)?.aOggi;
  if (b.tipo === "widget") return widgetSegueIlPeriodo(b.widget);
  return b.tipo === "numeri" && b.voci.some((v) => ("widget" in v ? widgetSegueIlPeriodo(v.widget) : !definizioneNumero(v.area, v.numero)?.aOggi));
});

/** Come sta un blocco nella pagina. `quanti` = i numeri che si vedono davvero. */
export function formaBlocco(b: Blocco, quanti = b.tipo === "numeri" ? b.voci.length : 0): DefPannello {
  if (b.tipo === "titolo") return { id: b.id, nome: b.titolo, largo: true };
  if (b.tipo === "numeri") {
    const area = b.id === "sintesi" && b.voci[0] && "area" in b.voci[0] ? b.voci[0].area : null;
    return { id: b.id, nome: b.titolo, largo: !!b.largo || quanti > 4, stira: area ? !!definizioneRiquadro(area, "sintesi")?.stira : quanti > 2, basso: quanti <= 2 };
  }
  if (b.tipo === "area") {
    const d = definizioneRiquadro(b.area, b.riquadro)!;
    return { ...d, id: b.id, largo: !!d.largo || !!b.largo };
  }
  return { id: b.id, nome: b.widget.config?.title ?? "", largo: !!b.largo, stira: b.widget.type.startsWith("chart_") };
}

// ───────────────────────── Le quattro del Cruscotto ─────────────────────────

const bloccoDi = (scheda: IdScheda, d: DefPannello): Blocco => (d.id === "sintesi"
  ? { tipo: "numeri", id: "sintesi", titolo: "", voci: NUMERI[scheda].filter((n) => n.sintesi).map((n) => ({ id: chiaveNumero(scheda, n.id), area: scheda, numero: n.id })) }
  : { tipo: "area", id: chiaveRiquadro(scheda, d.id), area: scheda, riquadro: d.id });

/** Una scheda come nasce, prima che qualcuno la cambi. */
export const blocchiStandard = (scheda: IdScheda): Blocco[] => PANNELLI[scheda].filter((d) => !d.spento).map((d) => bloccoDi(scheda, d));

/** Quelli nati dopo il salvataggio entrano subito dopo il vicino che li precede nel registro, non in fondo alla pagina. */
export function conNovita(scheda: IdScheda, salvati: readonly Blocco[], visti: readonly string[]): Blocco[] {
  const blocchi = [...salvati];
  const gia = new Set(visti);
  let dopo = 0;
  for (const d of PANNELLI[scheda]) {
    const suo = bloccoDi(scheda, d);
    const dove = blocchi.findIndex((b) => b.id === suo.id);
    if (dove >= 0) dopo = dove + 1;
    else if (!d.spento && !gia.has(d.id)) blocchi.splice(dopo++, 0, suo);
  }
  return blocchi;
}

/** Il segno che una riga di `dashboards` è la disposizione di una scheda del Cruscotto, non una dashboard creata. */
export const ICONA_STANDARD = "standard:";
export const eDashboardStandard = (d: { icon?: string | null }) => !!d.icon?.startsWith(ICONA_STANDARD);

export interface RigaStandard {
  id: string;
  icon: string | null;
  scope: string;
  owner_id: string;
  updated_at: string;
  dashboard_versions: Array<{ layout: unknown }> | null;
}
/** Per scheda: i blocchi che valgono e dove sono scritti (i miei, quelli di tutta l'azienda). */
export type RigheStandard = Partial<Record<IdScheda, { blocchi: Blocco[]; personale: string | null; azienda: string | null }>>;

/** Quello che si salva di una scheda. `visti` = i riquadri che c'erano: uno che manca è stato tolto apposta. */
export const disegnoStandard = (scheda: IdScheda, blocchi: readonly Blocco[]) =>
  ({ widgets: scriviBlocchi(blocchi), globalFilters: { pannelli: { visti: PANNELLI[scheda].map((d) => d.id) } } });

export function leggiRigheStandard(righe: readonly RigaStandard[], userId: string): RigheStandard {
  const esito: RigheStandard = {};
  // Dalla più recente: se due amministratori salvano insieme, vale l'ultimo.
  for (const r of [...righe].sort((a, b) => b.updated_at.localeCompare(a.updated_at))) {
    const scheda = r.icon?.slice(ICONA_STANDARD.length);
    const disegno = r.dashboard_versions?.[0]?.layout as { widgets?: DashboardWidget[]; globalFilters?: { pannelli?: { visti?: unknown } } } | undefined;
    const visti = disegno?.globalFilters?.pannelli?.visti;
    if (!eDashboardStandard(r) || !eArea(scheda) || !Array.isArray(visti)) continue;
    const personale = r.scope === "personal" && r.owner_id === userId;
    if (!personale && r.scope !== "company") continue;
    const blocchi = conNovita(scheda, leggiBlocchi(disegno?.widgets), visti.map(String));
    const gia = esito[scheda];
    if (!gia) esito[scheda] = { blocchi, personale: personale ? r.id : null, azienda: personale ? null : r.id };
    else if (personale && !gia.personale) esito[scheda] = { blocchi, personale: r.id, azienda: gia.azienda };
    else if (!personale && !gia.azienda) esito[scheda] = { ...gia, azienda: r.id };
  }
  return esito;
}

// ───────────────────────── Cambiarla ─────────────────────────

export const haVoce = (blocchi: readonly Blocco[], id: string) => blocchi.some((b) => b.tipo === "numeri" && b.voci.some((v) => v.id === id));

/** Un numero va nel primo riquadro di numeri con un posto; se sono pieni ne nasce uno sotto l'ultimo, se non ce ne sono in cima. */
export function aggiungiNumero(blocchi: readonly Blocco[], voce: VoceNumero): Blocco[] {
  if (haVoce(blocchi, voce.id)) return [...blocchi];
  const conPosto = blocchi.findIndex((b) => b.tipo === "numeri" && b.voci.length < MASSIMO_NUMERI);
  if (conPosto >= 0) return blocchi.map((b, i) => (i === conPosto && b.tipo === "numeri" ? { ...b, voci: [...b.voci, voce] } : b));
  const ultimo = blocchi.reduce((trovato, b, i) => (b.tipo === "numeri" ? i : trovato), -1);
  const nuovo: Blocco = { tipo: "numeri", id: `numeri-${voce.id}`, titolo: ultimo >= 0 ? "Altri numeri" : "", voci: [voce] };
  return [...blocchi.slice(0, ultimo + 1), nuovo, ...blocchi.slice(ultimo + 1)];
}

export function aggiungiRiquadro(blocchi: readonly Blocco[], area: IdScheda, riquadro: string): Blocco[] {
  const id = chiaveRiquadro(area, riquadro);
  return blocchi.some((b) => b.id === id) ? [...blocchi] : [...blocchi, { tipo: "area", id, area, riquadro }];
}
