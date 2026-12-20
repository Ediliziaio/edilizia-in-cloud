import { useState, useMemo } from "react";
import {
  format,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  addDays,
  addMonths,
  subMonths,
  isSameMonth,
  isToday,
} from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import { isTaskDoneStatus } from "@/lib/taskStatuses";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

// ─── Priority colors ──────────────────────────────────────────────────────────
const PRIORITY_DOT: Record<string, string> = {
  urgente: "bg-destructive",
  alta: "bg-warning",
  normale: "bg-primary",
  bassa: "bg-muted-foreground",
};

// ─── Types ────────────────────────────────────────────────────────────────────
interface TaskCalendarViewProps {
  tasks: any[];
  currentMonth: Date;
  setCurrentMonth: (date: Date) => void;
  readOnly: boolean;
  onTaskSelect: (task: any) => void;
  onNewTaskForDate: (date: Date) => void;
}

// ─── Component ────────────────────────────────────────────────────────────────
export function TaskCalendarView({ currentMonth, setCurrentMonth, readOnly, tasks, onTaskSelect, onNewTaskForDate }: TaskCalendarViewProps) {
  const tr = useT();
  const [expanded, setExpanded] = useState<string | null>(null);
  const { effectiveCompany } = useAuth();
  const observedStatuses = useMemo(() => Array.from(new Set(tasks.map((task) => task.status).filter(Boolean))), [tasks]);
  const { statuses: statusOptions } = useTaskStatuses(effectiveCompany?.id, observedStatuses);

  // Raggruppa tasks per due_date (chiave: 'yyyy-MM-dd')
  const tasksByDate = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const t of tasks) {
      if (t.due_date) {
        const key = t.due_date.slice(0, 10); // normalizza anche timestamp
        if (!map.has(key)) map.set(key, []);
        map.get(key)!.push(t);
      }
    }
    return map;
  }, [tasks]);

  // Genera le celle del calendario (sempre da lunedì a domenica, 6 settimane max)
  const calendarDays = useMemo(() => {
    const monthStart = startOfMonth(currentMonth);
    const monthEnd = endOfMonth(currentMonth);
    const gridStart = startOfWeek(monthStart, { weekStartsOn: 1 });
    const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 1 });

    const days: Date[] = [];
    let day = gridStart;
    while (day <= gridEnd) {
      days.push(day);
      day = addDays(day, 1);
    }
    return days;
  }, [currentMonth]);

  const WEEK_DAYS = ["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"];

  return (
    <div className="space-y-3">
      {/* Header navigazione */}
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold capitalize">
          {format(currentMonth, "MMMM yyyy", { locale: dateFnsCampo() })}
        </h2>
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setCurrentMonth(new Date())}
            className="text-xs h-8 px-2"
          >
            {tr("Oggi")}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={() => setCurrentMonth(subMonths(currentMonth, 1))}
            aria-label={tr("Mese precedente")}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={() => setCurrentMonth(addMonths(currentMonth, 1))}
            aria-label={tr("Mese successivo")}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Griglia */}
      <div className="border rounded-lg overflow-hidden">
        {/* Intestazioni giorni */}
        <div className="grid grid-cols-7 bg-muted/50">
          {WEEK_DAYS.map((d) => (
            <div key={d} className="text-center text-xs font-medium text-muted-foreground py-2">
              {tr(d)}
            </div>
          ))}
        </div>

        {/* Celle giorni */}
        <div className="grid grid-cols-7 divide-x divide-y border-t">
          {calendarDays.map((day) => {
            const key = format(day, "yyyy-MM-dd");
            const dayTasks = tasksByDate.get(key) || [];
            const isCurrentMonth = isSameMonth(day, currentMonth);
            const isCurrentDay = isToday(day);
            const MAX_VISIBLE = expanded === format(day, "yyyy-MM-dd") ? dayTasks.length : 3;

            return (
              <div
                key={key}
                className={cn(
                  "min-h-[90px] p-1 cursor-pointer transition-colors hover:bg-muted/30 group",
                  !isCurrentMonth && "bg-muted/10",
                )}
                onClick={() => !readOnly && onNewTaskForDate(day)}
              >
                {/* Numero giorno */}
                <div
                  className={cn(
                    "text-xs font-medium w-6 h-6 flex items-center justify-center rounded-full mb-1",
                    isCurrentDay
                      ? "bg-primary text-primary-foreground"
                      : isCurrentMonth
                      ? "text-foreground"
                      : "text-muted-foreground/50",
                  )}
                >
                  {format(day, "d")}
                </div>

                {/* Task del giorno */}
                <div className="space-y-0.5">
                  {dayTasks.slice(0, MAX_VISIBLE).map((task) => (
                    <button
                      key={task.id}
                      className={cn(
                        "w-full text-left text-[10px] leading-tight px-1 py-0.5 rounded truncate flex items-center gap-1",
                        "hover:opacity-80 transition-opacity",
                        isTaskDoneStatus(task.status, statusOptions)
                          ? "line-through text-muted-foreground bg-muted/40"
                          : "bg-primary/10 text-primary",
                      )}
                      onClick={(e) => {
                        e.stopPropagation();
                        onTaskSelect(task);
                      }}
                      title={task.title}
                    >
                      <span
                        className={cn(
                          "shrink-0 w-1.5 h-1.5 rounded-full",
                          isTaskDoneStatus(task.status, statusOptions)
                            ? "bg-muted-foreground/40"
                            : (PRIORITY_DOT[task.priority] ?? "bg-primary"),
                        )}
                      />
                      <span dir="auto" className="truncate">{task.title}</span>
                    </button>
                  ))}
                  {dayTasks.length > MAX_VISIBLE && (
                    <button type="button" className="text-xs underline" onClick={e => { e.stopPropagation(); setExpanded(format(day, "yyyy-MM-dd")); }}>
                      {tr("+{n} altri", { n: dayTasks.length - MAX_VISIBLE })}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Legenda priorità */}
      <div className="flex flex-wrap gap-3 text-xs text-muted-foreground pt-1">
        {Object.entries(PRIORITY_DOT).map(([p, cls]) => (
          <span key={p} className="flex items-center gap-1">
            <span className={cn("w-2 h-2 rounded-full", cls)} />
            {tr(p.charAt(0).toUpperCase() + p.slice(1))}
          </span>
        ))}
      </div>
    </div>
  );
}
