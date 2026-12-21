import type { TaskReport } from "@/lib/attivita/serverPage";
import { useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { format, subDays, startOfDay, isSameDay, differenceInHours } from "date-fns";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  Cell, PieChart, Pie,
} from "recharts";
import { CheckCircle2, Clock, TrendingUp, ListTodo } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import { TASK_STATUS_TONE_CLASSES, isTaskDoneStatus } from "@/lib/taskStatuses";
import { TASK_CATEGORY_LABELS as CATEGORY_LABELS } from "@/lib/taskCategories";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
const PRIORITY_COLORS: Record<string, string> = {
  bassa:   "#94a3b8",
  normale: "#3b82f6",
  alta:    "#f97316",
  urgente: "#ef4444",
};

interface StatsTask {
  id: string;
  status: string;
  priority: string;
  category?: string;
  created_at?: string;
  completed_at?: string;
}

interface TaskStatsViewProps {
  tasks: StatsTask[];
  report?: TaskReport | null;
}

function StatCard({ icon: Icon, label, value, sub }: {
  icon: React.ElementType;
  label: string;
  value: string | number;
  sub?: string;
}) {
  return (
    <Card>
      <CardContent className="flex items-center gap-4 p-4">
        <div className="rounded-lg p-2 bg-muted text-primary">
          <Icon className="h-5 w-5" />
        </div>
        <div>
          <p className="text-2xl font-bold">{value}</p>
          <p className="text-xs text-muted-foreground">{label}</p>
          {sub && <p className="text-[10px] text-muted-foreground/60">{sub}</p>}
        </div>
      </CardContent>
    </Card>
  );
}

function HorizontalBar({ label, count, total, color }: {
  label: string;
  count: number;
  total: number;
  color: string;
}) {
  const pct = total > 0 ? Math.round((count / total) * 100) : 0;
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium">{count} <span className="text-muted-foreground">({pct}%)</span></span>
      </div>
      <div className="h-2 rounded-full bg-muted overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${pct}%`, backgroundColor: color }}
        />
      </div>
    </div>
  );
}

export function TaskStatsView({ tasks, report }: TaskStatsViewProps) {
  const tr = useT();
  const { effectiveCompany } = useAuth();
  const observedStatuses = useMemo(() => report ? Object.keys(report.statuses) : Array.from(new Set(tasks.map((task) => task.status).filter(Boolean))), [tasks, report]);
  const { statuses: statusOptions } = useTaskStatuses(effectiveCompany?.id, observedStatuses);

  const stats = useMemo(() => {
    const total = report?.total ?? tasks.length;
    const completed = report?.completed ?? tasks.filter((t) => isTaskDoneStatus(t.status, statusOptions)).length;
    const completionRate = total > 0 ? Math.round((completed / total) * 100) : 0;

    // Avg hours to complete (only completed tasks with both created_at and completed_at)
    const completionTimes = tasks
      .filter((t) => isTaskDoneStatus(t.status, statusOptions) && t.created_at && t.completed_at)
      .map((t) => differenceInHours(new Date(t.completed_at!), new Date(t.created_at!)));
    const avgHours = report ? report.avgHours : completionTimes.length > 0
      ? Math.round(completionTimes.reduce((s, h) => s + h, 0) / completionTimes.length)
      : null;

    // Last 14 days completions
    const last14 = Array.from({ length: 14 }, (_, i) => {
      const day = subDays(startOfDay(new Date()), 13 - i);
      const count = report ? report.days[format(day, "yyyy-MM-dd")] ?? 0 : tasks.filter(
        (t) => isTaskDoneStatus(t.status, statusOptions) && t.completed_at && isSameDay(new Date(t.completed_at), day)
      ).length;
      return { day: format(day, "dd/MM"), count };
    });

    // By status
    const byStatus = statusOptions.map((status) => ({
      name: tr(status.label),
      value: report ? report.statuses[status.value] ?? 0 : tasks.filter((t) => t.status === status.value).length,
      color: TASK_STATUS_TONE_CLASSES[status.tone]?.chart || "#64748b",
    })).filter((e) => e.value > 0);

    // By priority
    const byPriority = Object.entries(PRIORITY_COLORS).map(([p, color]) => ({
      key: p,
      label: tr(p.charAt(0).toUpperCase() + p.slice(1)),
      count: report ? report.priorities[p] ?? 0 : tasks.filter((t) => t.priority === p).length,
      color,
    }));

    // By category (top 6)
    const catMap = new Map<string, number>(Object.entries(report?.categories ?? {}));
    for (const t of report ? [] : tasks) {
      const cat = t.category ?? "generale";
      catMap.set(cat, (catMap.get(cat) ?? 0) + 1);
    }
    const byCategory = Array.from(catMap.entries())
      .sort(([, a], [, b]) => b - a)
      .slice(0, 6)
      .map(([cat, count]) => ({ label: CATEGORY_LABELS[cat] ? tr(CATEGORY_LABELS[cat]) : cat, count }));

    return { total, completed, completionRate, avgHours, last14, byStatus, byPriority, byCategory };
  }, [tasks, statusOptions, tr, report]);

  return (
    <div className="space-y-6">
      {report && <p className="text-sm text-muted-foreground">{tr("Tutti gli stati · Intero risultato dei filtri e della ricerca. Il tasso indica le completate sul totale.")}</p>}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={ListTodo}      label={tr("Totale attività")}       value={stats.total} />
        <StatCard icon={CheckCircle2}  label={tr("Completate")}            value={stats.completed} sub={stats.total ? tr("{n}% del totale", { n: stats.completionRate }) : tr("nessun dato")} />
        <StatCard icon={TrendingUp}    label={tr("Tasso completamento")}   value={stats.total ? `${stats.completionRate}%` : "—"} />
        <StatCard
          icon={Clock}
          label={tr("Tempo medio chiusura")}
          value={stats.avgHours != null
            ? stats.avgHours < 24
              ? `${stats.avgHours}h`
              : tr("{n}g", { n: Math.round(stats.avgHours / 24) })
            : "—"}
          sub={stats.avgHours != null ? report ? tr("dalla creazione · {n} attività", { n: report.sample }) : tr("dalla creazione") : tr("nessun dato")}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Completions trend */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">{tr("Completamenti — ultimi 14 giorni")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={180}>
              <BarChart data={stats.last14} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="day" tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" />
                <YAxis allowDecimals={false} tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" />
                <Tooltip
                  contentStyle={{ fontSize: 12, borderRadius: 6, border: "1px solid hsl(var(--border))" }}
                  formatter={(v: number) => [v, tr("Completate")]}
                />
                <Bar dataKey="count" fill="hsl(var(--primary))" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Status pie */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">{tr("Distribuzione per stato")}</CardTitle>
          </CardHeader>
          <CardContent>
            {stats.total === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">{tr("Nessuna attività")}</p>
            ) : (
              <div className="flex items-center gap-4">
                <ResponsiveContainer width={140} height={140}>
                  <PieChart>
                    <Pie
                      data={stats.byStatus}
                      cx="50%"
                      cy="50%"
                      innerRadius={42}
                      outerRadius={65}
                      dataKey="value"
                      strokeWidth={2}
                    >
                      {stats.byStatus.map((e, i) => (
                        <Cell key={i} fill={e.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{ fontSize: 12, borderRadius: 6, border: "1px solid hsl(var(--border))" }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="flex-1 space-y-2">
                  {stats.byStatus.map((e) => (
                    <div key={e.name} className="flex items-center gap-2 text-xs">
                      <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: e.color }} />
                      <span className="flex-1 text-muted-foreground">{e.name}</span>
                      <span className="font-medium">{e.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* By priority */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">{tr("Distribuzione per priorità")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {stats.byPriority.map((p) => (
              <HorizontalBar key={p.key} label={p.label} count={p.count} total={stats.total} color={p.color} />
            ))}
          </CardContent>
        </Card>

        {/* By category */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">{tr("Distribuzione per categoria")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {stats.byCategory.length === 0
              ? <p className="text-sm text-muted-foreground">{tr("Nessun dato")}</p>
              : stats.byCategory.map((c) => (
                  <HorizontalBar
                    key={c.label}
                    label={c.label}
                    count={c.count}
                    total={stats.total}
                    color="hsl(var(--primary))"
                  />
                ))
            }
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
