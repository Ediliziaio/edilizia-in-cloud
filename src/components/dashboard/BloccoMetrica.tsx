/**
 * Un numero o un grafico calcolato dal database (23/12/2026), con lo stesso aspetto dei riquadri delle
 * quattro pagine. Il dato arriva già letto da `MotoreMetriche`; qui si decide solo come si vede.
 */
import { useId, type ReactNode } from "react";
import { StickyNote } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { defsGrafico, euroAsse, idSvg, TESTO_ASSE } from "@/components/charts/grafici/comune";
import { TrendTooltip } from "@/components/charts/TrendTooltip";
import { AnelloParti, useTinteStabili } from "@/components/dashboard/AnelloParti";
import { Attesa, BarreConfronto, DatoNonLetto, NumeroChiave, Pannello, Vuoto, type TonoCifra } from "@/components/dashboard/PezziCruscotti";
import { ComeSiCalcola } from "@/components/dashboardBuilder/widgets/SpiegazioneMetrica";
import { formatValue, importiNascosti } from "@/components/dashboardBuilder/formatValue";
import { fmt } from "@/components/marketing/dashboard/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { usePermissions } from "@/hooks/usePermissions";
import { usePreferisceMenoMovimento } from "@/hooks/usePreferisceMenoMovimento";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatEuroRiquadro } from "@/lib/controlloGestione/formatCG";
import { eAndamento } from "@/lib/cruscotto/blocchi";
import { aspettoMetrica, mesiPieni, notaIva, urlMetrica, type MeseMetrica } from "@/lib/cruscotto/misure";
import { intervalloInParole, usePeriodoCruscotti } from "@/lib/cruscotto/periodoCruscotti";
import { coloreTinta, GRIGIO_ALTRE, GRIGIO_SENZA } from "@/lib/cruscotto/tinte";
import { renderMarkdown } from "@/lib/dashboardBuilder/markdown";
import { confrontabile, definizioneMetrica, nomeMetrica, seguePeriodo } from "@/lib/dashboardBuilder/metricRegistry";
import { intervalloDelFiltro } from "@/lib/dashboardBuilder/periodi";
import { esitoSoglie, type Fascia } from "@/lib/dashboardBuilder/soglie";
import type { BreakdownRow, DashboardWidget, ResolvedWidget } from "@/lib/dashboardBuilder/types";
import { variazionePercentuale } from "@/lib/kpi/definizioniComuni";

interface Props {
  widget: DashboardWidget;
  /** Assente finché il database non ha risposto. */
  esito: ResolvedWidget | undefined;
}

const inArrivo = (r: ResolvedWidget | undefined) => !r || (r.status === "skipped" && r.reason === "loading");
const nomeWidget = ({ config }: DashboardWidget) => config?.title?.trim() || nomeMetrica(config?.metric);

/** La cifra di una metrica: euro, giorni o un conto. Un formato scelto a mano, o una formula, vince. */
function scrivi(widget: DashboardWidget, valore: number | null | undefined, giorni: (n: string) => string): string {
  if (valore == null || !Number.isFinite(valore)) return "—";
  const cfg = widget.config ?? {};
  const unita = definizioneMetrica(cfg.metric)?.unita;
  const aMano = cfg.format && (cfg.format.prefix || cfg.format.suffix || cfg.format.decimals !== undefined);
  if (!unita || (aMano && unita !== "euro")) return formatValue(valore, cfg);
  if (unita === "euro") return formatEuroRiquadro(valore);
  return unita === "giorni" ? giorni(fmt(Math.round(valore))) : fmt(valore);
}

/** A cosa si riferisce: il periodo scelto, oggi, dodici mesi, o un periodo fissato sul riquadro. */
function usePeriodoDelWidget(widget: DashboardWidget): string {
  const t = useT();
  const { preset, da, a, nome } = usePeriodoCruscotti();
  const cfg = widget.config ?? {};
  if (cfg.metric && !seguePeriodo(cfg.metric)) return t("a oggi");
  if (cfg.filter?.lockPeriod) {
    const fisso = intervalloDelFiltro(cfg.filter);
    return intervalloInParole(fisso.from, fisso.to);
  }
  if (eAndamento(widget)) return t("ultimi 12 mesi");
  return preset === "custom" ? intervalloInParole(da, a) : t(nome);
}
const maiuscola = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Rilegge solo quello che non è arrivato. */
function useRiprova() {
  const client = useQueryClient();
  return (): void => { void client.refetchQueries({ queryKey: ["dashboard-builder", "richiesta"], predicate: (q) => q.state.status === "error" }); };
}

// ───────────────────────── Un numero ─────────────────────────

const TONO_FASCIA: Record<Fascia, TonoCifra> = { bene: "buono", attenzione: "attenzione", male: "male" };

function RiprovaNumero() {
  const t = useT();
  const riprova = useRiprova();
  return <button type="button" onClick={riprova} className="tap-compact font-semibold underline underline-offset-2 hover:text-foreground">{t("Non letto. Riprova")}</button>;
}

export function NumeroMetrica({ widget, esito }: Props) {
  const t = useT();
  const permessi = usePermissions();
  const periodo = usePeriodoDelWidget(widget);
  const cfg = widget.config ?? {};
  const aspetto = aspettoMetrica(cfg.metric);
  const letto = esito?.status === "ok";
  const valore = letto ? esito.value : null;
  const cifra = (n: number | null | undefined) => scrivi(widget, n, (g) => t("{n} g", { n: g }));
  const iva = notaIva(cfg.metric);
  const soglie = esitoSoglie(valore, cfg);
  const prima = letto ? esito.meta?.previous_value : undefined;
  const direzione = definizioneMetrica(cfg.metric)?.direzione;

  return (
    <NumeroChiave
      icona={aspetto.icona} tinta={aspetto.tinta} nome={t(nomeWidget(widget))} attesa={inArrivo(esito)}
      valore={cifra(valore)}
      tono={soglie.fascia ? TONO_FASCIA[soglie.fascia] : "neutro"}
      to={letto ? urlMetrica(cfg.metric, permessi) : undefined}
      nota={!letto ? <RiprovaNumero /> : esito.nonDisponibile ? t(esito.nonDisponibile) : valore == null ? t("Importi non visibili con i tuoi permessi") : [maiuscola(periodo), iva && t(iva)].filter(Boolean).join(" · ")}
      variazione={prima != null && cfg.compareTo && direzione !== "neutra" && (!cfg.metric || confrontabile(cfg.metric))
        ? { pct: variazionePercentuale(valore, prima), piuEMeglio: direzione !== "su_male", nota: cfg.compareTo === "prev_year" ? t("Rispetto all'anno prima") : t("Rispetto al periodo prima") }
        : undefined}
    >
      {soglie.percentuale !== null && (
        <span className="mt-1.5 block">
          <span
            role="progressbar" aria-label={t("Obiettivo")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(soglie.barra ?? 0)}
            className="block h-1.5 overflow-hidden rounded-full bg-muted"
          >
            <span className="block h-full rounded-full" style={{ width: `${soglie.barra}%`, background: coloreTinta(aspetto.tinta) }} />
          </span>
          <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">{t("{pct}% di {obiettivo}", { pct: Math.round(soglie.percentuale), obiettivo: cifra(soglie.obiettivo) })}</span>
        </span>
      )}
    </NumeroChiave>
  );
}

// ───────────────────────── Un grafico ─────────────────────────

/** Quante voci si leggono in un colpo d'occhio: le altre stanno insieme nell'ultima. */
const VOCI_ANELLO = 5;
const VOCI_BARRE = 8;

const SENZA_NOME: Record<string, string> = {
  customer: "Senza cliente", source: "Senza fonte", category: "Senza categoria", order_status: "Senza stato", assigned_to: "Non assegnato",
};
/** Così il database chiama chi non ha un nome: stessa voce, stesso grigio. */
const NOMI_VUOTI = new Set(["senza fonte", "senza categoria", "senza stato", "non assegnato", "nessuna fase"]);

interface Voce { id: string; nome: string; valore: number; senza?: boolean; altre?: number }

function vociDi(righe: readonly BreakdownRow[], dimensione: string, quante: number): Voce[] {
  const tutte = righe
    .map((r): Voce => {
      const senza = r.key == null || r.key === "" || NOMI_VUOTI.has(r.label.trim().toLowerCase());
      return { id: r.key || "senza", nome: senza ? SENZA_NOME[dimensione] ?? maiuscola(r.label) : r.label.trim(), valore: Number(r.value) || 0, senza };
    })
    .filter((v) => v.valore !== 0)
    .sort((a, b) => b.valore - a.valore);
  if (tutte.length <= quante + 1) return tutte;
  const resto = tutte.slice(quante);
  return [...tutte.slice(0, quante), { id: "altre", nome: "", valore: resto.reduce((s, v) => s + v.valore, 0), altre: resto.length }];
}

function PerVoce({ widget, righe }: { widget: DashboardWidget; righe: readonly BreakdownRow[] }) {
  const t = useT();
  const cfg = widget.config ?? {};
  const anello = widget.type === "chart_pie";
  const voci = vociDi(righe, cfg.breakdown ?? "none", anello ? VOCI_ANELLO : VOCI_BARRE);
  const tinta = useTinteStabili(anello ? voci.filter((v) => !v.altre && !v.senza).map((v) => v.id) : []);
  const cifra = (n: number) => scrivi(widget, n, (g) => t("{n} g", { n: g }));
  const nome = (v: Voce) => (v.altre ? t("Altre {n}", { n: v.altre }) : v.senza ? t(v.nome) : v.nome);
  if (voci.length === 0) return <Vuoto>{seguePeriodo(cfg.metric) ? t("Niente da contare in questo periodo.") : t("Ancora niente da contare.")}</Vuoto>;
  if (anello) {
    const totale = voci.reduce((somma, v) => somma + v.valore, 0);
    const inEuro = definizioneMetrica(cfg.metric)?.unita === "euro";
    return (
      <AnelloParti
        centro={inEuro ? euroAsse(totale) : fmt(totale)} etichetta={`${t(nomeWidget(widget))}: ${cifra(totale)}`}
        parti={voci.map((v) => ({ id: v.id, nome: nome(v), valore: v.valore, testo: cifra(v.valore), colore: v.altre ? GRIGIO_ALTRE : v.senza ? GRIGIO_SENZA : tinta(v.id) }))}
      />
    );
  }
  return <BarreConfronto righe={voci.map((v) => ({ id: v.id, nome: nome(v), valore: v.valore, testo: cifra(v.valore), colore: v.altre || v.senza ? GRIGIO_ALTRE : undefined }))} />;
}

/** Nel tempo: una linea, o colonne. Il mese in corso non è finito: più chiaro, così non sembra un crollo. */
function NelTempo({ widget, punti }: { widget: DashboardWidget; punti: readonly MeseMetrica[] }) {
  const t = useT();
  const id = idSvg(useId());
  const fermo = usePreferisceMenoMovimento();
  const cfg = widget.config ?? {};
  const nome = t(nomeWidget(widget));
  const colore = coloreTinta(aspettoMetrica(cfg.metric).tinta);
  const inEuro = definizioneMetrica(cfg.metric)?.unita === "euro";
  const cifra = (n: number) => scrivi(widget, n, (g) => t("{n} g", { n: g }));
  const mensile = cfg.breakdown === "month";
  if (punti.every((p) => p.valore === 0)) return <Vuoto>{t("Ancora nessun movimento negli ultimi 12 mesi")}</Vuoto>;

  const linea = widget.type === "chart_line" || widget.type === "chart_area";
  const dati = punti as MeseMetrica[];
  const assi = (
    <>
      <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
      <XAxis dataKey="nome" tickLine={false} axisLine={false} tick={TESTO_ASSE} tickMargin={8} minTickGap={12} />
      <YAxis tickLine={false} axisLine={false} tick={TESTO_ASSE} width={inEuro ? 56 : 34} tickMargin={4} tickFormatter={inEuro ? euroAsse : fmt} allowDecimals={false} />
    </>
  );
  const tooltip = <TrendTooltip data={dati as unknown as Array<Record<string, unknown>>} xKey="nome" series={[{ key: "valore", label: nome, color: colore, formatter: cifra, invertDelta: definizioneMetrica(cfg.metric)?.direzione === "su_male" }]} />;
  const margini = { top: 8, right: 6, left: 0, bottom: 0 };
  return (
    <div className="relative min-h-[200px] flex-1">
      {/* Un posto suo: in una colonna che non si allunga il grafico si schiacciava a zero. */}
      <div className="absolute inset-0"><ResponsiveContainer width="100%" height="100%">
        {linea ? (
          <AreaChart data={dati} margin={margini}>
            {defsGrafico(id, { valore: colore })}
            {assi}
            <Tooltip cursor={{ stroke: "hsl(var(--muted-foreground))", strokeOpacity: 0.4 }} content={tooltip} />
            <Area
              type="monotone" dataKey="valore" name={nome} stroke={colore} strokeWidth={2} fill={`url(#${id}-sfuma-valore)`} fillOpacity={0.5} dot={false}
              activeDot={{ r: 5, strokeWidth: 2, stroke: "hsl(var(--card))" }} isAnimationActive={!fermo} animationDuration={600}
            />
          </AreaChart>
        ) : (
          <BarChart data={dati} margin={margini} barCategoryGap="22%">
            {assi}
            <Tooltip cursor={{ fill: "hsl(var(--muted))", fillOpacity: 0.7 }} content={tooltip} />
            <Bar dataKey="valore" name={nome} fill={colore} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={!fermo} animationDuration={500}>
              {dati.map((p, i) => <Cell key={p.key} fillOpacity={mensile && i === dati.length - 1 ? 0.45 : 1} />)}
            </Bar>
          </BarChart>
        )}
      </ResponsiveContainer></div>
      <table className="sr-only">
        <caption>{nome}</caption>
        <thead><tr><th>{mensile ? t("Mese") : t("Periodo")}</th><th>{nome}</th></tr></thead>
        <tbody>{dati.map((p) => <tr key={p.key}><th>{p.nome}</th><td>{cifra(p.valore)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

function NonLetto() {
  const t = useT();
  return <DatoNonLetto testo={t("Questo riquadro non è stato letto: non vuol dire che sia a zero.")} onRiprova={useRiprova()} />;
}

function Corpo({ widget, esito }: Props) {
  const t = useT();
  const cfg = widget.config ?? {};
  const nelTempo = eAndamento(widget);
  if (inArrivo(esito)) return nelTempo ? <Skeleton className="h-[200px] w-full flex-1 rounded-lg" /> : <Attesa righe={4} />;
  if (esito?.status !== "ok") return <NonLetto />;
  const righe = esito.breakdown ?? [];
  if (importiNascosti(righe)) return <Vuoto>{t("Importi non visibili con i tuoi permessi")}</Vuoto>;
  if (nelTempo) return <NelTempo widget={widget} punti={cfg.breakdown === "month" ? mesiPieni(righe) : righe.map((r) => ({ key: r.key, nome: r.label, valore: Number(r.value) || 0 }))} />;
  if (!cfg.breakdown || cfg.breakdown === "none") {
    return <p className="flex flex-1 items-center text-2xl font-extrabold tabular-nums text-foreground">{scrivi(widget, esito.value, (g) => t("{n} g", { n: g }))}</p>;
  }
  return <PerVoce widget={widget} righe={righe} />;
}

/** Un appunto scritto da chi ha fatto la dashboard. */
function Nota({ widget: { config } }: { widget: DashboardWidget }) {
  const t = useT();
  const testo = config?.markdown ?? config?.text ?? config?.subtitle ?? "";
  return (
    <Pannello icona={StickyNote} tinta="oro" titolo={config?.title?.trim() || t("Nota")}>
      {testo.trim()
        ? <div className="max-w-none break-words text-sm leading-relaxed text-foreground" dangerouslySetInnerHTML={{ __html: renderMarkdown(testo) }} />
        : <Vuoto>{t("Nota vuota.")}</Vuoto>}
    </Pannello>
  );
}

export function RiquadroMetrica({ widget, esito }: Props): ReactNode {
  return widget.type === "text_markdown" ? <Nota widget={widget} /> : <Grafico widget={widget} esito={esito} />;
}

function Grafico({ widget, esito }: Props) {
  const t = useT();
  const periodo = usePeriodoDelWidget(widget);
  const cfg = widget.config ?? {};
  const aspetto = aspettoMetrica(cfg.metric);
  const iva = notaIva(cfg.metric);
  return (
    <Pannello
      icona={aspetto.icona} tinta={aspetto.tinta} titolo={t(nomeWidget(widget))}
      nota={[periodo, iva && t(iva)].filter(Boolean).join(", ")}
      azione={<ComeSiCalcola widget={widget} resolved={esito} />}
    >
      <Corpo widget={widget} esito={esito} />
    </Pannello>
  );
}
