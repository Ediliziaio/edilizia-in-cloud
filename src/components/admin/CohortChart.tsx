import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import { Skeleton } from "@/components/ui/skeleton";
import { BarChart3 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCohortData, toCohortMatrix } from "@/hooks/superadmin/useCohortData";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { cn } from "@/lib/utils";
import type { CohortMatrixEntry, CohortRow } from "@/hooks/superadmin/useCohortData";

// ─── Costanti ────────────────────────────────────────────

/** Numero massimo di periodi (mesi) visualizzati nella matrice */
const MAX_PERIODS = 12;

// ─── Helpers colore cella heatmap ────────────────────────

interface CellStyle {
  bg: string;
  text: string;
}

/** Restituisce le classi Tailwind per il colore di sfondo in base alla retention */
function retentionCellStyle(retention: number): CellStyle {
  if (retention >= 80) return { bg: "bg-green-800", text: "text-white" };
  if (retention >= 60) return { bg: "bg-green-600", text: "text-white" };
  if (retention >= 40) return { bg: "bg-orange-200", text: "text-orange-950" };
  if (retention >= 20) return { bg: "bg-orange-600", text: "text-white" };
  return { bg: "bg-red-600", text: "text-white" };
}

// ─── Tooltip personalizzato per il grafico churn ─────────

interface TooltipProps {
  active?: boolean;
  payload?: Array<{ value: number }>;
  label?: string | number;
}

function ChurnTooltip({ active, payload, label }: TooltipProps) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-background border rounded-lg p-3 shadow-lg text-xs">
      <p className="font-semibold mb-1">Mese {label}</p>
      <p className="text-muted-foreground">
        Retention media: <span className="font-medium text-foreground">{payload[0].value}%</span>
      </p>
    </div>
  );
}

// ─── Tab 1: Matrice Heatmap ───────────────────────────────

interface CohortMatrixProps {
  matrix: CohortMatrixEntry[];
}

function CohortMatrix({ matrix }: CohortMatrixProps) {
  if (matrix.length === 0) return <Card><CardContent className="p-0"><StatoVuoto icona={BarChart3} titolo="Nessun dato cohort disponibile" /></CardContent></Card>;

  // Calcola il massimo periodo presente nei dati (fino a MAX_PERIODS)
  const maxPeriod = Math.min(
    Math.max(...matrix.flatMap((c) => c.periods.map((p) => p.period)), 0),
    MAX_PERIODS
  );

  const periodHeaders = Array.from({ length: maxPeriod + 1 }, (_, i) => i);

  return (
    <>
      <Card className="overflow-hidden"><CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow className="whitespace-nowrap">
              <TableHead className="sticky left-0 z-10">Cohort</TableHead>
              <TableHead className="text-right">Aziende</TableHead>
              {periodHeaders.map((m) => <TableHead key={m} className="text-center">Mese {m}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {matrix.map((cohort) => {
              // Indicizza i periodi per lookup rapido
              const periodMap = new Map(cohort.periods.map((p) => [p.period, p]));
              return (
                <TableRow key={cohort.cohortMonth} className="whitespace-nowrap">
                  <TableCell className="sticky left-0 z-10 font-medium">{cohort.cohortMonth}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{cohort.totalUsers}</TableCell>
                  {periodHeaders.map((m) => {
                    const period = periodMap.get(m);
                    if (!period) return <TableCell key={m} className="text-center text-muted-foreground">—</TableCell>;
                    const { bg, text } = retentionCellStyle(period.retention);
                    return (
                      <TableCell key={m} className="px-1 py-1 text-center" title={`${period.active} aziende attive`}>
                        <span className={cn("block rounded px-2 py-1 text-xs font-semibold tabular-nums", bg, text)}>{period.retention}%</span>
                      </TableCell>
                    );
                  })}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent></Card>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-muted-foreground">Aziende rimaste:</span>
        {([["≥ 80%", 80], ["60–79%", 65], ["40–59%", 45], ["20–39%", 25], ["< 20%", 10]] as const).map(([nome, valore]) => {
          const { bg, text } = retentionCellStyle(valore);
          return <span key={nome} className={cn("rounded px-2 py-0.5 font-semibold", bg, text)}>{nome}</span>;
        })}
      </div>
    </>
  );
}

// ─── Tab 2: LineChart churn mensile ──────────────────────

interface ChurnPoint {
  period: number;
  retention: number;
}

/** Calcola la retention media per periodo su tutte le cohort */
function buildChurnData(rows: CohortRow[]): ChurnPoint[] {
  const periodSums = new Map<number, { sum: number; count: number }>();

  for (const row of rows) {
    const existing = periodSums.get(row.period_number) ?? { sum: 0, count: 0 };
    periodSums.set(row.period_number, {
      sum: existing.sum + row.retention_rate,
      count: existing.count + 1,
    });
  }

  return Array.from(periodSums.entries())
    .filter(([period]) => period <= MAX_PERIODS)
    .sort(([a], [b]) => a - b)
    .map(([period, { sum, count }]) => ({
      period,
      retention: Math.round(sum / count),
    }));
}

interface ChurnChartProps {
  rows: CohortRow[];
}

function ChurnLineChart({ rows }: ChurnChartProps) {
  const chartData = buildChurnData(rows);

  if (chartData.length === 0) return <Card><CardContent className="p-0"><StatoVuoto icona={BarChart3} titolo="Nessun dato disponibile per il grafico churn" /></CardContent></Card>;

  return (
    <Card><CardContent className="p-3">
      <h2 className="mb-3 text-sm font-semibold">Retention media tra tutte le cohort per mese di attività</h2>
      <ResponsiveContainer width="100%" height={300}>
        <LineChart data={chartData} margin={{ top: 5, right: 16, left: -8, bottom: 5 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
          <XAxis
            dataKey="period"
            tickFormatter={(v: number) => `M${v}`}
            tick={{ fontSize: 11 }}
            stroke="hsl(var(--muted-foreground))"
            label={{ value: "Mesi dall'iscrizione", position: "insideBottom", offset: -2, fontSize: 11 }}
          />
          <YAxis
            tickFormatter={(v: number) => `${v}%`}
            tick={{ fontSize: 11 }}
            domain={[0, 100]}
            stroke="hsl(var(--muted-foreground))"
          />
          <Tooltip content={<ChurnTooltip />} />
          <Legend
            iconType="circle"
            iconSize={8}
            wrapperStyle={{ fontSize: "11px" }}
          />
          <Line
            type="monotone"
            dataKey="retention"
            name="Retention media (%)"
            stroke="#16A34A"
            strokeWidth={2}
            dot={{ r: 4, fill: "#16A34A" }}
            activeDot={{ r: 6 }}
          />
        </LineChart>
      </ResponsiveContainer>
    </CardContent></Card>
  );
}

// ─── Componente principale CohortChart ───────────────────

export type VistaCohort = "matrice" | "churn";

/** I numeri delle cohort e, sotto, la vista scelta in testata: chi resta mese per mese, oppure l'andamento medio. */
export function CohortChart({ vista }: { vista: VistaCohort }) {
  const { data: rows, isLoading, isError } = useCohortData();
  const matrix = toCohortMatrix(rows ?? []);
  // Riepilogo: quante cohort, quante aziende acquisite e quante ne restano
  // in media dopo 1, 3 e 6 mesi (stessa media del grafico churn).
  const churn = buildChurnData(rows ?? []);
  const retentionAl = (mese: number) => churn.find((p) => p.period === mese)?.retention ?? null;
  const acquisite = (rows ?? []).filter((r) => r.period_number === 0).reduce((t, r) => t + (r.total_users || 0), 0);
  const pct = (v: number | null) => (v == null ? "—" : `${v}%`);
  const tono = (v: number | null) => (v == null ? undefined : v >= 60 ? "buono" as const : v >= 40 ? "attenzione" as const : "critico" as const);

  if (isError) return (
    <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm font-medium text-destructive">
      Impossibile caricare i dati cohort. Riprova più tardi.
    </p>
  );
  return (
    <>
      <NumeriPagina titolo="Cohort" inAttesa={isLoading} numeri={[
        { nome: "Mesi di arrivo", valore: matrix.length },
        { nome: "Aziende acquisite", valore: acquisite, spiega: "In tutte le cohort" },
        { nome: "Restano dopo 1 mese", valore: pct(retentionAl(1)), tono: tono(retentionAl(1)) },
        { nome: "Dopo 3 mesi", valore: pct(retentionAl(3)), tono: tono(retentionAl(3)) },
        { nome: "Dopo 6 mesi", valore: pct(retentionAl(6)), tono: tono(retentionAl(6)) },
      ]} />
      {isLoading ? <Skeleton className="h-72 w-full rounded-xl" /> : vista === "matrice" ? <CohortMatrix matrix={matrix} /> : <ChurnLineChart rows={rows ?? []} />}
    </>
  );
}
