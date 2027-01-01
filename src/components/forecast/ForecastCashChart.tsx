import { VisteElenco } from "@/components/orders/BarraElenco";
import { useId, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ArrowDownLeft, ArrowUpRight, ChevronDown, Table2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/formatters";
import { calendarDate } from "@/lib/finance/forecastLedger";
import { cashChartScale } from "@/lib/finance/forecastChart";
import { defsGrafico } from "@/components/charts/grafici/comune";
import { usePreferisceMenoMovimento } from "@/hooks/usePreferisceMenoMovimento";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

export interface CashChartPoint {
  start: string;
  end: string;
  label: string;
  income: number;
  expense: number;
  balance: number | null;
  withoutEstimates: number | null;
}
const money = (cents: number | null) =>
  cents === null ? "Non disponibile" : formatCurrency(cents / 100);
const dateLabel = (date: string) =>
  calendarDate(date).toLocaleDateString(intlCampo(), {
    day: "numeric",
    month: "short",
  });
const compact = (cents: number) =>
  new Intl.NumberFormat(intlCampo(), {
    notation: "compact",
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  }).format(cents / 100);
const blue = "hsl(var(--primary))";
// L'arancio delle uscite e della soglia è quello del tema (--chart-3).
const orange = "hsl(var(--chart-3))";

export function CashChartTooltip({
  active,
  point,
  comparison,
  threshold,
}: {
  active?: boolean;
  point?: CashChartPoint;
  comparison: boolean;
  threshold: number;
}) {
  const t = useT();
  if (!active || !point) return null;
  return (
    <div className="min-w-[220px] rounded-2xl border border-border/60 bg-popover/95 p-4 text-popover-foreground shadow-xl backdrop-blur-md">
      <p className="text-xs text-muted-foreground">
        {dateLabel(point.start)}
        {point.end !== point.start ? ` – ${dateLabel(point.end)}` : ""}
      </p>
      <p className="mt-1 text-xs font-medium">
        {point.start === point.end ? t("Saldo a fine giornata") : t("Saldo a fine settimana")}
      </p>
      <p
        className={cn(
          "mt-0.5 text-xl font-semibold tracking-tight tabular-nums",
          point.balance !== null && point.balance < threshold
            ? "text-destructive"
            : "text-primary",
        )}
      >
        {money(point.balance)}
      </p>
      {comparison && (
        <div className="mt-2 flex justify-between gap-4 text-xs text-muted-foreground">
          <span>{t("Senza stime")}</span>
          <span className="tabular-nums">{money(point.withoutEstimates)}</span>
        </div>
      )}
      <div className="mt-3 space-y-1.5 border-t pt-3 text-xs">
        <div className="flex justify-between gap-4">
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-primary" />
            {t("Entrate")}
          </span>
          <span className="tabular-nums">{money(point.income)}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-orange-500" />
            {t("Uscite")}
          </span>
          <span className="tabular-nums">{money(Math.abs(point.expense))}</span>
        </div>
      </div>
      <p className="mt-3 text-[10px] text-muted-foreground">
        {t("Seleziona il periodo per aprire i movimenti")}
      </p>
    </div>
  );
}

export function ForecastCashChart({
  rows,
  opening,
  closing,
  minimum,
  minimumDate,
  income,
  expense,
  threshold,
  hasEstimates,
  granularity,
  onGranularity,
  onPeriod,
  onTable,
}: {
  rows: CashChartPoint[];
  opening: number | null;
  closing: number | null;
  minimum: number | null;
  minimumDate: string | null;
  income: number;
  expense: number;
  threshold: number;
  hasEstimates: boolean;
  granularity: "giorni" | "settimane";
  onGranularity: (value: "giorni" | "settimane") => void;
  onPeriod: (period: { start: string; end: string }) => void;
  onTable: () => void;
}) {
  const t = useT();
  const [showFlows, setShowFlows] = useState(false);
  const [compare, setCompare] = useState(false);
  const comparison = compare && hasEstimates;
  const id = useId().replace(/:/g, "");
  const fermo = usePreferisceMenoMovimento();
  // Punto più alto e più basso del grafico, per la riga sopra e i due pallini.
  const estremi = useMemo(() => {
    const conSaldo = rows.filter((r) => r.balance !== null);
    if (conSaldo.length === 0) return null;
    const alto = conSaldo.reduce((a, b) => ((b.balance ?? 0) > (a.balance ?? 0) ? b : a));
    const bassoRighe = conSaldo.reduce((a, b) => ((b.balance ?? 0) < (a.balance ?? 0) ? b : a));
    // 15/11/2026: le righe sono saldi di fine giornata; il minimo della previsione conta anche la
    // disponibilità di stamattina. Prima «Più basso» diceva 122.419 € il 16/11 e, sotto, «Minimo
    // previsto» −48.514 € il 15/11: si prende il più basso dei due.
    const basso =
      minimum !== null && minimumDate && minimum < (bassoRighe.balance ?? Infinity)
        ? { ...bassoRighe, balance: minimum, start: minimumDate, end: minimumDate }
        : bassoRighe;
    return { alto, basso };
  }, [rows, minimum, minimumDate]);
  const scale = useMemo(
    () =>
      cashChartScale([
        opening,
        minimum,
        threshold,
        ...rows.flatMap((r) => [
          r.balance,
          ...(comparison ? [r.withoutEstimates] : []),
        ]),
      ]),
    [rows, opening, minimum, threshold, comparison],
  );
  const minimumRow = rows.find(
    (r) => minimumDate && r.start <= minimumDate && minimumDate <= r.end,
  );
  const flowScale = useMemo(
    () => cashChartScale(rows.flatMap((r) => [r.income, r.expense])),
    [rows],
  );
  const selectPoint = (state: unknown) => {
    const index = (state as { activeTooltipIndex?: number | string } | null)
      ?.activeTooltipIndex;
    if (index == null || index === "") return;
    const point = rows[Number(index)];
    if (point) onPeriod({ start: point.start, end: point.end });
  };
  const tooltip = (
    <Tooltip
      cursor={{
        stroke: "hsl(var(--muted-foreground))",
        strokeDasharray: "3 4",
        strokeOpacity: 0.4,
      }}
      content={({ active, payload }) => (
        <CashChartTooltip
          active={active}
          point={payload?.[0]?.payload as CashChartPoint | undefined}
          comparison={comparison}
          threshold={threshold}
        />
      )}
    />
  );
  return (
    <section
      aria-label={t("Andamento della cassa")}
      className="flex flex-col overflow-hidden rounded-xl border bg-card text-card-foreground"
    >
      <div className="flex flex-col gap-2 px-3 pt-3 sm:flex-row sm:items-start sm:justify-between sm:px-4 sm:pt-4">
        <div>
          <h2 className="text-sm font-semibold text-[color:var(--blu)] dark:text-foreground">
            {t("Andamento della cassa")}
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {rows.length
              ? `${dateLabel(rows[0].start)} – ${dateLabel(rows[rows.length - 1].end)} · `
              : ""}
            {t("Saldi previsti, non incassi garantiti")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          <VisteElenco
            label={t("Dettaglio temporale del grafico")}
            valore={granularity}
            onCambia={(v) => onGranularity(v as "giorni" | "settimane")}
            viste={[{ id: "giorni", nome: t("Per giorno") }, { id: "settimane", nome: t("Per settimana") }]}
          />
          {hasEstimates && (
            <button
              type="button"
              aria-pressed={comparison}
              onClick={() => setCompare((v) => !v)}
              className={cn(
                "h-8 rounded-md border px-3 text-xs transition-colors",
                comparison
                  ? "border-primary/30 bg-primary/5 text-primary"
                  : "border-border/70 text-muted-foreground hover:bg-muted/50",
              )}
            >
              {t("Confronta senza stime")}
            </button>
          )}
        </div>
      </div>
      {opening === null ? (
        <div className="flex min-h-[280px] flex-col items-center justify-center gap-3 px-6 text-center">
          <p className="text-xs text-muted-foreground">
            {t("Saldo a fine periodo")} <strong className="font-semibold text-foreground">{money(closing)}</strong>
          </p>
          <p className="text-sm text-muted-foreground">
            {t("Il grafico del saldo richiede una disponibilità iniziale.")}
          </p>
          <Button asChild variant="outline" size="sm">
            <Link to="/azienda/tesoreria">{t("Completa in Tesoreria")}</Link>
          </Button>
        </div>
      ) : (
        <>
          {/* Il giorno più basso è la risposta: per primo, evidenziato, e si apre. Gli altri due sono contorno, in riga. */}
          <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1.5 px-3 text-xs sm:px-4">
            {minimum !== null && minimumDate && (
              <button
                type="button"
                onClick={() =>
                  onPeriod({
                    start: minimumRow?.start ?? minimumDate,
                    end: minimumRow?.end ?? minimumDate,
                  })
                }
                className={cn(
                  "inline-flex min-h-8 flex-wrap items-center gap-x-2 rounded-lg px-2.5 py-1 transition-colors",
                  minimum < threshold
                    ? "bg-red-50 text-red-900 hover:bg-red-100 dark:bg-red-500/15 dark:text-red-200"
                    : "bg-muted/60 hover:bg-muted",
                )}
              >
                <span className="size-2 rounded-full bg-orange-500" />
                {t("Minimo previsto")}{" "}
                <strong className="text-sm font-semibold tabular-nums">{money(minimum)}</strong>
                <span>· {dateLabel(minimumDate)}</span>
              </button>
            )}
            {estremi && (
              <span className="text-muted-foreground">
                {t("Più alto")} <strong className="font-semibold text-foreground tabular-nums">{money(estremi.alto.balance)}</strong> · {dateLabel(estremi.alto.start)}
              </span>
            )}
            {closing !== null && (
              <span className="text-muted-foreground">
                {t("Rispetto a oggi")}{" "}
                <strong className={cn("font-semibold tabular-nums", closing >= opening ? "text-success" : "text-destructive")}>
                  {closing - opening > 0 ? "+" : ""}{money(closing - opening)}
                </strong>{" "}
                {t("a fine periodo")}
              </span>
            )}
          </div>
          <div
            className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 px-3 text-[11px] text-muted-foreground sm:px-4"
            aria-label={t("Legenda del grafico")}
          >
            <span className="inline-flex items-center gap-2">
              <span className="h-0.5 w-4 rounded-full bg-primary" />
              {t("Saldo previsto")}{hasEstimates ? ` ${t("· con stime")}` : ""}
            </span>
            {comparison && (
              <span className="inline-flex items-center gap-2">
                <span className="w-4 border-t border-dashed border-muted-foreground" />
                {t("Senza stime")}
              </span>
            )}
            <span className="inline-flex items-center gap-2">
              <span className="w-4 border-t border-dashed border-orange-400" />
              {t("Soglia {importo}", { importo: money(threshold) })}
            </span>
            <button
              type="button"
              onClick={onTable}
              className="ml-auto inline-flex min-h-8 items-center gap-1.5 text-xs transition-colors hover:text-primary"
            >
              <Table2 className="h-3.5 w-3.5" />
              {t("Tabella settimanale")}
            </button>
          </div>
          <div
            role="group"
            className="mt-1 h-[260px] w-full grow px-1 sm:h-[340px] sm:px-3"
            aria-label={t("Grafico saldo con entrate e uscite")}
          >
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={rows}
                margin={{ top: 20, right: 24, left: 0, bottom: 8 }}
                syncId={id}
                onClick={selectPoint}
              >
                {defsGrafico(id, { entrate: blue, uscite: orange })}
                <defs>
                  <linearGradient id={`${id}-cash`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={blue} stopOpacity={0.3} />
                    <stop offset="70%" stopColor={blue} stopOpacity={0.06} />
                    <stop offset="100%" stopColor={blue} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  vertical={false}
                  stroke="hsl(var(--border))"
                  strokeOpacity={0.7}
                  strokeDasharray="4 6"
                />
                <XAxis
                  dataKey="label"
                  interval="preserveStartEnd"
                  minTickGap={72}
                  tickMargin={12}
                  tickLine={false}
                  axisLine={false}
                  fontSize={11}
                  stroke="hsl(var(--muted-foreground))"
                />
                <YAxis
                  domain={scale.domain}
                  ticks={scale.ticks}
                  width={76}
                  tickMargin={10}
                  tickFormatter={compact}
                  tickLine={false}
                  axisLine={false}
                  fontSize={11}
                  stroke="hsl(var(--muted-foreground))"
                />
                {tooltip}
                <ReferenceLine
                  y={threshold}
                  stroke={orange}
                  strokeOpacity={0.7}
                  strokeDasharray="4 5"
                />
                <ReferenceLine
                  y={0}
                  stroke="hsl(var(--muted-foreground))"
                  strokeOpacity={0.2}
                />
                <Area
                  type="monotoneX" strokeLinejoin="round" strokeLinecap="round"
                  dataKey="balance"
                  stroke={blue}
                  strokeWidth={2.5}
                  fill={`url(#${id}-cash)`}
                  filter={`url(#${id}-ombra)`}
                  dot={false}
                  activeDot={{
                    r: 5,
                    stroke: "hsl(var(--card))",
                    strokeWidth: 3,
                  }}
                  isAnimationActive={!fermo}
                  animationDuration={900}
                />
                {comparison && (
                  <Line
                    type="monotoneX" strokeLinejoin="round" strokeLinecap="round"
                    dataKey="withoutEstimates"
                    stroke="hsl(var(--muted-foreground))"
                    strokeDasharray="4 5"
                    strokeWidth={1.5}
                    strokeOpacity={0.65}
                    dot={false}
                    isAnimationActive={false}
                  />
                )}
                {estremi && estremi.alto.balance !== null && estremi.alto !== estremi.basso && (
                  <ReferenceDot
                    x={estremi.alto.label}
                    y={estremi.alto.balance}
                    r={4.5}
                    fill="hsl(var(--card))"
                    stroke={blue}
                    strokeWidth={2.5}
                  />
                )}
                {granularity === "giorni" &&
                  minimumRow &&
                  minimum !== null &&
                  minimumRow.balance === minimum && (
                    <ReferenceDot
                      x={minimumRow.label}
                      y={minimum}
                      r={5}
                      fill={orange}
                      stroke="hsl(var(--card))"
                      strokeWidth={2.5}
                    />
                  )}
                {/* La riga verticale sul giorno più basso: si trova a colpo d'occhio anche sul telefono. */}
                {minimumRow && minimum !== null && minimum < threshold && (
                    <ReferenceLine
                      x={minimumRow.label}
                      stroke={orange}
                      strokeDasharray="3 4"
                      label={{ value: dateLabel(minimumDate!), position: "insideTopRight", fontSize: 11, fontWeight: 600, fill: "hsl(var(--foreground))" }}
                    />
                  )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="border-t px-3 py-1.5 sm:px-4">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                <ArrowDownLeft className="size-3.5 text-success" />
                <span>{t("Entrate del periodo")}</span>
                <strong className="font-semibold text-foreground tabular-nums">{money(income)}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                <ArrowUpRight className="size-3.5 text-destructive" />
                <span>{t("Uscite del periodo")}</span>
                <strong className="font-semibold text-foreground tabular-nums">{money(expense)}</strong>
              </span>
              <button
                type="button"
                aria-expanded={showFlows}
                aria-controls={`${id}-flows`}
                onClick={() => setShowFlows((v) => !v)}
                className="ml-auto inline-flex min-h-8 items-center gap-2 rounded-lg px-2 text-xs text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
              >
                {showFlows ? t("Nascondi flussi") : t("Mostra entrate e uscite")}
                <ChevronDown
                  className={cn(
                    "h-3.5 w-3.5 transition-transform motion-reduce:transition-none",
                    showFlows && "rotate-180",
                  )}
                />
              </button>
            </div>
            {showFlows && (
              <div
                id={`${id}-flows`}
                className="mt-1 h-[110px] motion-safe:animate-in motion-safe:fade-in"
                aria-label={t("Grafico dettagliato entrate e uscite")}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={rows}
                    margin={{ top: 4, right: 24, left: 0, bottom: 4 }}
                    stackOffset="sign"
                    syncId={id}
                    onClick={selectPoint}
                  >
                    <XAxis dataKey="label" hide />
                    <YAxis
                      width={76}
                      domain={flowScale.domain}
                      ticks={[
                        ...new Set([
                          flowScale.domain[0],
                          0,
                          flowScale.domain[1],
                        ]),
                      ]}
                      tickFormatter={compact}
                      tickLine={false}
                      axisLine={false}
                      fontSize={10}
                      stroke="hsl(var(--muted-foreground))"
                      tickCount={3}
                    />
                    {tooltip}
                    <ReferenceLine y={0} stroke="hsl(var(--border))" />
                    <Bar
                      dataKey="income"
                      stackId="flows"
                      fill={`url(#${id}-barra-entrate)`}
                      radius={[3, 3, 0, 0]}
                      isAnimationActive={!fermo}
                      animationDuration={600}
                      cursor="pointer"
                    />
                    <Bar
                      dataKey="expense"
                      stackId="flows"
                      fill={`url(#${id}-barra-uscite)`}
                      radius={[0, 0, 3, 3]}
                      isAnimationActive={!fermo}
                      animationDuration={600}
                      cursor="pointer"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
