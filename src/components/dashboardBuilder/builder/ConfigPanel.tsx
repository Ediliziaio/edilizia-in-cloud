/**
 * ConfigPanel — pannello configurazione widget nel builder.
 * Mostra nome amichevole, icona colorata, tab Configura/Avanzate
 * e sezioni raggruppate per categoria.
 */
import { useEffect } from "react";
import {
  ArrowLeft,
  Copy,
  Trash2,
  Hash,
  LineChart,
  BarChart3,
  AreaChart,
  PieChart,
  Table2,
  CircleDot,
  Gauge,
  Type,
  Minus,
  Square,
  AlertTriangle,
} from "lucide-react";
import type {
  Aggregation,
  BreakdownDim,
  DashboardWidget,
  MetricCatalogItem,
  PeriodPreset,
  WidgetTone,
} from "@/lib/dashboardBuilder/types";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { nomeMetrica } from "@/lib/dashboardBuilder/metricRegistry";
import { BloccoPeriodo, NotaConfronto, OrigineValore } from "./ConfigCalcoli";
import { ConfigSoglie } from "./ConfigSoglie";

// ── Widget metadata ──────────────────────────────────────────────
const WIDGET_META: Record<
  string,
  {
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    iconBg: string;
    iconColor: string;
  }
> = {
  kpi_card: { label: "Scheda KPI", icon: Hash, iconBg: "bg-blue-100", iconColor: "text-blue-600" },
  chart_line: { label: "Grafico linea", icon: LineChart, iconBg: "bg-violet-100", iconColor: "text-violet-600" },
  chart_bar: { label: "Grafico barre", icon: BarChart3, iconBg: "bg-orange-100", iconColor: "text-orange-600" },
  chart_area: { label: "Grafico area", icon: AreaChart, iconBg: "bg-teal-100", iconColor: "text-teal-600" },
  chart_pie: { label: "Grafico torta", icon: PieChart, iconBg: "bg-pink-100", iconColor: "text-pink-600" },
  table: { label: "Tabella dati", icon: Table2, iconBg: "bg-slate-100", iconColor: "text-slate-600" },
  progress: { label: "Barra progresso", icon: CircleDot, iconBg: "bg-green-100", iconColor: "text-green-600" },
  gauge: { label: "Indicatore", icon: Gauge, iconBg: "bg-amber-100", iconColor: "text-amber-600" },
  text_markdown: { label: "Testo libero", icon: Type, iconBg: "bg-zinc-100", iconColor: "text-zinc-600" },
  divider: { label: "Intestazione sezione", icon: Minus, iconBg: "bg-zinc-100", iconColor: "text-zinc-400" },
  stat_tile: { label: "Tile di stato", icon: Square, iconBg: "bg-emerald-100", iconColor: "text-emerald-600" },
  alert_list: { label: "Lista alert", icon: AlertTriangle, iconBg: "bg-rose-100", iconColor: "text-rose-600" },
};

// ── Tone labels ──────────────────────────────────────────────────
const TONE_LABELS: Record<string, string> = {
  auto: "Automatico (in base ai dati)",
  success: "Successo (verde)",
  warning: "Attenzione (arancione)",
  danger: "Critico (rosso)",
  info: "Informativo (azzurro)",
  neutral: "Neutro",
};

// ── Aggregation labels ───────────────────────────────────────────
const AGG_LABELS: Record<string, string> = {
  sum: "Somma",
  avg: "Media",
  count: "Conteggio",
  min: "Minimo",
  max: "Massimo",
  none: "Nessuna",
};

// ── Dimension labels ─────────────────────────────────────────────
const DIM_LABELS: Record<string, string> = {
  none: "Nessuna scomposizione",
  month: "Per mese",
  week: "Per settimana",
  day: "Per giorno",
  customer: "Per cliente",
  order_status: "Per stato ordine",
  payment_method: "Per metodo pagamento",
  category: "Per categoria",
  supplier: "Per fornitore",
  team: "Per team",
  member: "Per membro",
  assigned_to: "Per assegnatario",
  bucket: "Per fascia",
  source: "Per fonte",
};

// ── Period presets ───────────────────────────────────────────────
const PERIODS: Array<{ value: PeriodPreset; label: string }> = [
  { value: "today", label: "Oggi" },
  { value: "yesterday", label: "Ieri" },
  { value: "this_week", label: "Questa settimana" },
  { value: "this_month", label: "Questo mese" },
  { value: "last_month", label: "Mese scorso" },
  { value: "this_quarter", label: "Trimestre corrente" },
  { value: "last_quarter", label: "Trimestre scorso" },
  { value: "ytd", label: "Anno in corso (YTD)" },
  { value: "last_year", label: "Anno scorso" },
  { value: "last_7_days", label: "Ultimi 7 giorni" },
  { value: "last_30_days", label: "Ultimi 30 giorni" },
  { value: "last_90_days", label: "Ultimi 90 giorni" },
];

// ── Section header ───────────────────────────────────────────────
function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-2">
      {children}
    </p>
  );
}

// ── Compare-to labels ────────────────────────────────────────────
const COMPARE_LABELS: Record<string, string> = {
  none: "Nessun confronto",
  prev_period: "Periodo precedente",
  prev_year: "Anno precedente",
};

// ── Props ────────────────────────────────────────────────────────
interface Props {
  widget: DashboardWidget;
  catalog: MetricCatalogItem[];
  onChange: (patch: Partial<DashboardWidget>) => void;
  onDelete: () => void;
  onDuplicate?: () => void;
  onBack?: () => void;
}

// ── Component ────────────────────────────────────────────────────
export function ConfigPanel({
  widget,
  catalog,
  onChange,
  onDelete,
  onDuplicate,
  onBack,
}: Props) {
  const t = useT();
  const cfg = widget.config ?? {};
  const metric = catalog.find((m) => m.id === cfg.metric);
  const isMetricWidget = !["text_markdown", "divider"].includes(widget.type);
  const supportsBreakdown = !["kpi_card", "progress", "gauge", "stat_tile"].includes(widget.type);
  // Widget con tono / descrizione / status label personalizzabili.
  const supportsAppearance = ["stat_tile", "alert_list", "gauge", "progress"].includes(widget.type);

  const meta = WIDGET_META[widget.type] ?? {
    label: widget.type,
    icon: Hash,
    iconBg: "bg-primary/10",
    iconColor: "text-primary",
  };
  const WidgetIcon = meta.icon;

  const setCfg = (patch: Partial<typeof cfg>) =>
    onChange({ config: { ...cfg, ...patch } });

  // ─── Guard rails: l'aggregazione / dimensione salvate in config possono
  // NON essere ammesse dalla nuova metrica (bug tipico: cambi metric ma l'agg
  // resta "sum"). In questi casi il Select mostra il default_aggregation della
  // nuova metrica invece del valore invalido, e salviamo quel default così
  // anche il resolver non rigetta la richiesta.
  const allowedAggs = metric?.allowed_aggregations ?? [
    "sum",
    "avg",
    "count",
    "min",
    "max",
  ];
  const allowedDims = metric?.allowed_dimensions ?? ["none", "month"];

  const currentAgg =
    cfg.aggregation && allowedAggs.includes(cfg.aggregation)
      ? cfg.aggregation
      : metric?.default_aggregation ?? allowedAggs[0] ?? "sum";

  const currentBreakdown =
    cfg.breakdown && allowedDims.includes(cfg.breakdown)
      ? cfg.breakdown
      : (allowedDims.includes("none" as BreakdownDim)
          ? "none"
          : allowedDims[0]) as BreakdownDim;

  /** Self-healing: se il widget era stato salvato con agg/breakdown oggi
   *  non più validi (p.es. la metrica ha cambiato catalogo, o il widget è
   *  stato migrato da un template con agg=sum su una metrica che ora
   *  accetta solo count), sovrascrivo silenziosamente la config con valori
   *  ammessi così il resolver non rigetta la richiesta. */
  useEffect(() => {
    if (!metric || !isMetricWidget) return;
    const patch: Partial<typeof cfg> = {};
    if (cfg.aggregation && !allowedAggs.includes(cfg.aggregation)) {
      patch.aggregation = metric.default_aggregation;
    }
    if (cfg.breakdown && !allowedDims.includes(cfg.breakdown)) {
      patch.breakdown = allowedDims.includes("none") ? "none" : allowedDims[0];
    }
    if (Object.keys(patch).length > 0) {
      setCfg(patch);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg.metric]);

  /** Quando cambia la metrica, se l'aggregation / breakdown salvati non
   *  sono più validi per la nuova metrica li sovrascrivo con i default
   *  della nuova metrica in un unico patch (no flash di valori invalidi). */
  const handleMetricChange = (newMetricId: string) => {
    const nextMetric = catalog.find((m) => m.id === newMetricId);
    if (!nextMetric) {
      setCfg({ metric: newMetricId });
      return;
    }
    const patch: Partial<typeof cfg> = { metric: newMetricId };

    // Aggregazione: se la corrente non è permessa → default della metrica
    if (!cfg.aggregation || !nextMetric.allowed_aggregations.includes(cfg.aggregation)) {
      patch.aggregation = nextMetric.default_aggregation;
    }

    // Breakdown: se la corrente non è nelle dimensioni permesse → "none"
    // se permesso, altrimenti prima dimensione disponibile
    if (cfg.breakdown && !nextMetric.allowed_dimensions.includes(cfg.breakdown)) {
      patch.breakdown = nextMetric.allowed_dimensions.includes("none")
        ? "none"
        : nextMetric.allowed_dimensions[0];
    }

    setCfg(patch);
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* ── Panel header ──────────────────────────────────────── */}
      <div className="px-4 pt-3 pb-3 border-b shrink-0">
        {/* Back + Delete row */}
        <div className="flex items-center justify-between mb-3">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              <ArrowLeft className="h-3 w-3" />
              {t("Widget")}
            </button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-3">
            {onDuplicate && (
              <button
                type="button"
                onClick={onDuplicate}
                className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
                title={t("Duplica widget (⌘D)")}
              >
                <Copy className="h-3 w-3" />
                {t("Duplica")}
              </button>
            )}
            <button
              type="button"
              onClick={onDelete}
              className="flex items-center gap-1 text-xs text-destructive/70 hover:text-destructive transition-colors"
              title={t("Elimina widget (Canc)")}
            >
              <Trash2 className="h-3 w-3" />
              {t("Elimina")}
            </button>
          </div>
        </div>

        {/* Widget identity */}
        <div className="flex items-center gap-3">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${meta.iconBg}`}
          >
            <WidgetIcon className={`h-[18px] w-[18px] ${meta.iconColor}`} />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold leading-tight truncate">{WIDGET_META[widget.type] ? t(meta.label) : meta.label}</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">{t("Configura il widget")}</p>
          </div>
        </div>
      </div>

      {/* ── Tabs ──────────────────────────────────────────────── */}
      <Tabs defaultValue="config" className="flex-1 flex flex-col min-h-0">
        <div className="px-4 pt-2 pb-0 shrink-0">
          <TabsList className="w-full h-8 rounded-lg">
            <TabsTrigger value="config" className="flex-1 text-xs h-6 rounded-md">
              {t("Configura")}
            </TabsTrigger>
            <TabsTrigger value="advanced" className="flex-1 text-xs h-6 rounded-md">
              {t("Avanzate")}
            </TabsTrigger>
          </TabsList>
        </div>

        {/* ── Tab: Configura ──────────────────────────────────── */}
        <TabsContent
          value="config"
          className="flex-1 overflow-auto min-h-0 px-4 py-3 mt-0 space-y-5"
        >
          {/* Sezione: Generale */}
          <section>
            <SectionLabel>{t("Generale")}</SectionLabel>
            <div className="space-y-2">
              <div className="space-y-1">
                <Label className="text-xs">{t("Titolo")}</Label>
                <Input
                  value={cfg.title ?? ""}
                  onChange={(e) => setCfg({ title: e.target.value })}
                  placeholder={t("Titolo del widget")}
                  className="h-8 text-sm"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">{t("Sottotitolo")}</Label>
                <Input
                  value={cfg.subtitle ?? ""}
                  onChange={(e) => setCfg({ subtitle: e.target.value })}
                  placeholder={t("Opzionale")}
                  className="h-8 text-sm"
                />
              </div>
              {widget.type === "text_markdown" && (
                <div className="space-y-1">
                  <Label className="text-xs">{t("Contenuto")}</Label>
                  <Textarea
                    value={cfg.text ?? ""}
                    onChange={(e) => setCfg({ text: e.target.value })}
                    rows={6}
                    placeholder={t("Inserisci il testo…")}
                    className="text-sm resize-none"
                  />
                </div>
              )}
            </div>
          </section>

          {/* Sezione: Dati */}
          {isMetricWidget && (
            <section>
              <SectionLabel>{t("Dati")}</SectionLabel>
              <div className="space-y-2">
                {(widget.type === "kpi_card" || widget.type === "stat_tile") && (
                  <OrigineValore cfg={cfg} catalog={catalog} setCfg={setCfg} />
                )}
                <div className={!cfg.metric && cfg.formula !== undefined ? "hidden" : "space-y-2"}>
                <div className="space-y-1">
                  <Label className="text-xs">{t("Metrica")}</Label>
                  <Select
                    value={cfg.metric ?? ""}
                    onValueChange={handleMetricChange}
                  >
                    <SelectTrigger className="h-8 text-sm">
                      <SelectValue placeholder={t("Seleziona metrica…")} />
                    </SelectTrigger>
                    <SelectContent>
                      {catalog.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {t(nomeMetrica(m.id, m.name))}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {metric?.description && (
                    <p className="text-[11px] text-muted-foreground leading-snug mt-1">
                      {metric.description}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">{t("Aggregazione")}</Label>
                  <Select
                    value={currentAgg}
                    onValueChange={(v) => setCfg({ aggregation: v as Aggregation })}
                    disabled={!metric}
                  >
                    <SelectTrigger className="h-8 text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {allowedAggs.map((a) => (
                        <SelectItem key={a} value={a}>
                          {AGG_LABELS[a] ? t(AGG_LABELS[a]) : a}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {metric && allowedAggs.length === 1 && (
                    <p className="text-[11px] text-muted-foreground/80 mt-1">
                      {t("Questa metrica supporta solo {aggregazione}.", { aggregazione: AGG_LABELS[allowedAggs[0]] ? t(AGG_LABELS[allowedAggs[0]]) : allowedAggs[0] })}
                    </p>
                  )}
                </div>

                {supportsBreakdown && (
                  <div className="space-y-1">
                    <Label className="text-xs">{t("Scomposizione")}</Label>
                    <Select
                      value={currentBreakdown}
                      onValueChange={(v) => setCfg({ breakdown: v as BreakdownDim })}
                      disabled={!metric}
                    >
                      <SelectTrigger className="h-8 text-sm">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {allowedDims.map((d) => (
                          <SelectItem key={d} value={d}>
                            {DIM_LABELS[d] ? t(DIM_LABELS[d]) : d}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                </div>
              </div>
            </section>
          )}

          {/* Sezione: Aspetto (stat_tile / alert_list / progress / gauge) */}
          {supportsAppearance && (
            <section>
              <SectionLabel>{t("Aspetto")}</SectionLabel>
              <div className="space-y-2">
                <div className="space-y-1">
                  <Label className="text-xs">{t("Tono cromatico")}</Label>
                  <Select
                    value={cfg.tone ?? "auto"}
                    onValueChange={(v) =>
                      setCfg({
                        tone:
                          v === "auto" ? undefined : (v as WidgetTone),
                      })
                    }
                  >
                    <SelectTrigger className="h-8 text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(TONE_LABELS).map(([k, v]) => (
                        <SelectItem key={k} value={k}>
                          {t(v)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground leading-snug mt-1">
                    {t("Lasciato su \"Automatico\" il colore deriva dal rapporto valore / target.")}
                  </p>
                </div>
                {(widget.type === "stat_tile" ||
                  widget.type === "gauge" ||
                  widget.type === "progress") && (
                  <div className="space-y-1">
                    <Label className="text-xs">{t("Etichetta stato")}</Label>
                    <Input
                      value={cfg.statusLabel ?? ""}
                      onChange={(e) =>
                        setCfg({ statusLabel: e.target.value || undefined })
                      }
                      placeholder={t("es. \"Eccellente\", \"In linea\"")}
                      className="h-8 text-sm"
                    />
                  </div>
                )}
                <div className="space-y-1">
                  <Label className="text-xs">{t("Descrizione")}</Label>
                  <Textarea
                    value={cfg.description ?? ""}
                    onChange={(e) =>
                      setCfg({ description: e.target.value || undefined })
                    }
                    rows={2}
                    placeholder={t("Breve nota mostrata sotto il valore")}
                    className="text-sm resize-none"
                  />
                </div>
              </div>
            </section>
          )}

          {/* Sezione: Periodo */}
          {isMetricWidget && (
            <section>
              <SectionLabel>{t("Periodo")}</SectionLabel>
              <Select
                value={cfg.filter?.period ?? "none"}
                onValueChange={(v) =>
                  setCfg({
                    filter: {
                      ...(cfg.filter ?? {}),
                      period: v === "none" ? undefined : (v as PeriodPreset),
                    },
                  })
                }
              >
                <SelectTrigger className="h-8 text-sm">
                  <SelectValue placeholder={t("Eredita dalla dashboard")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t("Eredita dalla dashboard")}</SelectItem>
                  {PERIODS.map((p) => (
                    <SelectItem key={p.value} value={p.value}>
                      {t(p.label)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <BloccoPeriodo cfg={cfg} setCfg={setCfg} />
            </section>
          )}
        </TabsContent>

        {/* ── Tab: Avanzate ──────────────────────────────────── */}
        <TabsContent
          value="advanced"
          className="flex-1 overflow-auto min-h-0 px-4 py-3 mt-0 space-y-5"
        >
          {/* Formato numerico */}
          {isMetricWidget && (
            <section>
              <SectionLabel>{t("Formato")}</SectionLabel>
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-xs">{t("Valuta")}</Label>
                    <Select
                      value={cfg.format?.currency ?? "none"}
                      onValueChange={(v) =>
                        setCfg({
                          format: {
                            ...(cfg.format ?? {}),
                            currency: v === "none" ? undefined : (v as "EUR" | "USD"),
                          },
                        })
                      }
                    >
                      <SelectTrigger className="h-8 text-sm">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">{t("Nessuna")}</SelectItem>
                        <SelectItem value="EUR">{t("EUR (€)")}</SelectItem>
                        <SelectItem value="USD">{t("USD ($)")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">{t("Decimali")}</Label>
                    <Input
                      type="number"
                      min={0}
                      max={4}
                      value={cfg.format?.decimals ?? ""}
                      onChange={(e) =>
                        setCfg({
                          format: {
                            ...(cfg.format ?? {}),
                            decimals:
                              e.target.value === "" ? undefined : Number(e.target.value),
                          },
                        })
                      }
                      placeholder={t("auto")}
                      className="h-8 text-sm"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-xs">{t("Prefisso")}</Label>
                    <Input
                      value={cfg.format?.prefix ?? ""}
                      onChange={(e) =>
                        setCfg({
                          format: {
                            ...(cfg.format ?? {}),
                            prefix: e.target.value || undefined,
                          },
                        })
                      }
                      placeholder={t("es. €")}
                      className="h-8 text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">{t("Suffisso")}</Label>
                    <Input
                      value={cfg.format?.suffix ?? ""}
                      onChange={(e) =>
                        setCfg({
                          format: {
                            ...(cfg.format ?? {}),
                            suffix: e.target.value || undefined,
                          },
                        })
                      }
                      placeholder={t("es. %")}
                      className="h-8 text-sm"
                    />
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Obiettivi (progress / gauge) */}
          {(widget.type === "progress" || widget.type === "gauge") && (
            <section>
              <SectionLabel>{t("Obiettivi")}</SectionLabel>
              <div className="space-y-2">
                {widget.type === "gauge" && (
                  <div className="space-y-1">
                    <Label className="text-xs">{t("Valore minimo")}</Label>
                    <Input
                      type="number"
                      value={cfg.min ?? ""}
                      onChange={(e) =>
                        setCfg({
                          min: e.target.value === "" ? undefined : Number(e.target.value),
                        })
                      }
                      className="h-8 text-sm"
                    />
                  </div>
                )}
                <div className="space-y-1">
                  <Label className="text-xs">
                    {widget.type === "gauge" ? t("Valore massimo") : t("Target")}
                  </Label>
                  <Input
                    type="number"
                    value={(widget.type === "gauge" ? cfg.max : cfg.target) ?? ""}
                    onChange={(e) => {
                      const v = e.target.value === "" ? undefined : Number(e.target.value);
                      setCfg(widget.type === "gauge" ? { max: v } : { target: v });
                    }}
                    className="h-8 text-sm"
                  />
                </div>
              </div>
            </section>
          )}

          {/* Confronto (solo widget KPI) */}
          {(widget.type === "kpi_card" || widget.type === "stat_tile") && (
            <section>
              <SectionLabel>{t("Confronto")}</SectionLabel>
              <div className="space-y-1">
                <Label className="text-xs">{t("Mostra variazione rispetto a")}</Label>
                <Select
                  value={cfg.compareTo ?? "none"}
                  onValueChange={(v) =>
                    setCfg({ compareTo: v as "none" | "prev_period" | "prev_year" })
                  }
                >
                  <SelectTrigger className="h-8 text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(COMPARE_LABELS).map(([k, v]) => (
                      <SelectItem key={k} value={k}>
                        {v}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <NotaConfronto cfg={cfg} />
              </div>
            </section>
          )}

          {/* Obiettivo e soglie di colore (solo widget KPI) */}
          {(widget.type === "kpi_card" || widget.type === "stat_tile") && (
            <ConfigSoglie cfg={cfg} setCfg={setCfg} />
          )}

          {/* Colonne personalizzate (solo tabella) */}
          {widget.type === "table" && (
            <section>
              <SectionLabel>{t("Colonne tabella")}</SectionLabel>
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-xs">{t("Intestazione categoria")}</Label>
                    <Input
                      value={cfg.columns?.[0]?.label ?? ""}
                      onChange={(e) =>
                        setCfg({
                          columns: [
                            { key: "label", label: e.target.value || "Categoria" },
                            cfg.columns?.[1] ?? { key: "value", label: "Valore" },
                          ],
                        })
                      }
                      placeholder={t("Categoria")}
                      className="h-8 text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">{t("Intestazione valore")}</Label>
                    <Input
                      value={cfg.columns?.[1]?.label ?? ""}
                      onChange={(e) =>
                        setCfg({
                          columns: [
                            cfg.columns?.[0] ?? { key: "label", label: "Categoria" },
                            { key: "value", label: e.target.value || "Valore" },
                          ],
                        })
                      }
                      placeholder={t("Valore")}
                      className="h-8 text-sm"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground leading-snug">
                  {t("Personalizza le intestazioni delle due colonne della tabella.")}
                </p>
              </div>
            </section>
          )}

          {/* Azione (alert_list) ─────────────────────────────── */}
          {widget.type === "alert_list" && (
            <section>
              <SectionLabel>{t("Link azione")}</SectionLabel>
              <div className="space-y-2">
                <div className="space-y-1">
                  <Label className="text-xs">{t("Etichetta link")}</Label>
                  <Input
                    value={cfg.actionLabel ?? ""}
                    onChange={(e) =>
                      setCfg({ actionLabel: e.target.value || undefined })
                    }
                    placeholder={t("es. \"Vedi tutti gli alert\"")}
                    className="h-8 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">URL</Label>
                  <Input
                    value={cfg.actionHref ?? ""}
                    onChange={(e) =>
                      setCfg({ actionHref: e.target.value || undefined })
                    }
                    placeholder="/azienda/ordini"
                    className="h-8 text-sm"
                  />
                </div>
                <p className="text-[11px] text-muted-foreground leading-snug">
                  {t("Mostrato in fondo al widget. Lascia vuoto per nasconderlo.")}
                </p>
              </div>
            </section>
          )}

          {/* Placeholder per widget senza impostazioni avanzate */}
          {widget.type === "divider" && (
            <div className="py-8 text-center text-xs text-muted-foreground">
              {t("Configura titolo e sottotitolo nella tab \"Configura\". Esempi utili: \"SALES CONTROL\", \"PIPELINE & FORECAST\".")}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

