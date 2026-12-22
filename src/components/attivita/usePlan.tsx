import { italianHolidays, isoDay } from "@/lib/personale/calendarioLavorativo";
import { useState, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogHeader,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { edges, movePlan } from "@/lib/attivita/operazioni";
import {
  absorbDelay,
  planDates,
  overlaps,
  type DragMode,
} from "@/lib/attivita/piano";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import { useAuth } from "@/contexts/AuthContext";
function calendarNotice(value?:string|null) {
  if(!value) return "";
  const year=Number(value.slice(0,4));
  if(year<1900 || year>2199) return "";
  const holiday=italianHolidays(year).find(h=>h.data===value);
  return holiday?.descrizione || (isoDay(value).getUTCDay()%6===0?"fine settimana":"");
}
type Draft = { id: string; delta: number; mode: DragMode };
export function usePlan(
  company: string,
  all: DashboardTask[],
  allowed: boolean,
  locked: (r: DashboardTask) => boolean,
  visible: DashboardTask[],
) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ["tasks", "edges", company, user?.id],
    queryFn: () => edges(company),
    retry: false,
  });
  const [draft, set] = useState<Draft>();
  const [smart, setSmart] = useState(false);
  const [cascade, include] = useState(false);
  const drag = useRef<(Draft & { x: number; step: number }) | null>(null);
  const lookup = new Map(all.map((r) => [r.id, r]));
  const conflict = overlaps(all.filter((r) => !locked(r)));
  const visibleIds = new Set(visible.map((r) => r.id));
  const parents = new Map<string, string[]>();
  for (const [a, b] of q.data ?? []) {
    const item = lookup.get(a);
    if (item) parents.set(b, [...(parents.get(b) || []), item.title]);
  }
  const propose = (d: Draft) => {
    include(false);
    setSmart(false);
    set(d);
  };
  const start =
    (r: DashboardTask, mode: DragMode) => (event: React.DragEvent) => {
      event.stopPropagation();
      const cell = event.currentTarget
        .closest("[data-plan-row]")
        ?.querySelector("[data-day]");
      if (!allowed || locked(r) || !cell) {
        event.preventDefault();
        return;
      }
      drag.current = {
        id: r.id,
        delta: 0,
        mode,
        x: event.clientX,
        step: cell.getBoundingClientRect().width,
      };
      event.dataTransfer.setData("text/plain", r.title);
      event.dataTransfer.effectAllowed = "move";
    };
  const drop = (e: React.DragEvent) => {
    if (!drag.current) return;
    e.preventDefault();
    const d = drag.current;
    drag.current = null;
    const delta = Math.round((e.clientX - d.x) / d.step);
    if (delta) propose({ ...d, delta });
  };
  let changes: ReturnType<typeof planDates> = [];
  let warning = "";
  if (draft)
    try {
      changes =
        smart && draft.mode !== "start" && draft.delta > 0
          ? absorbDelay(all, q.data ?? [], draft.id, draft.delta, draft.mode)
          : planDates(
              all,
              q.data ?? [],
              draft.id,
              draft.delta,
              draft.mode,
              cascade,
            );
      if (changes.some((x) => locked(lookup.get(x.id)!)))
        warning = "Il piano comprende attività chiuse o bloccate.";
    } catch (error) {
      warning = (error as Error).message;
    }
  const save = useMutation({
    mutationFn: () =>
      movePlan(
        company,
        changes.map(({ id, start, end, version }) => ({
          id,
          start,
          end,
          version,
        })),
      ),
    onSuccess: () => {
      set(undefined);
      toast.success("Piano aggiornato");
    },
    onError: () => {
      toast.error(
        "Piano non aggiornato. Ricontrolla le versioni delle attività.",
      );
      set(undefined);
    },
    onSettled: () => invalidateOfficeWorkspace(qc),
  });
  const dialog = (
    <Dialog
      open={!!draft}
      onOpenChange={(v) => {
        if (!v && !save.isPending) set(undefined);
      }}
    >
      <DialogContent struttura="scorrevole">
        <DialogHeader>
          <DialogTitle>Ripianifica attività</DialogTitle>
        </DialogHeader>
        {draft && (
          <fieldset disabled={save.isPending} className="space-y-3 text-sm">
            <label className="block">
              Modifica{" "}
              <select
                className="rounded border bg-background p-2"
                value={draft.mode}
                onChange={(e) => {
                  include(false);
                  setSmart(false);
                  set({ ...draft, mode: e.target.value as DragMode });
                }}
              >
                <option value="move">Periodo intero</option>
                <option value="start">Solo inizio</option>
                <option value="end">Solo scadenza</option>
              </select>
            </label>
            <label className="block">
              Giorni di spostamento{" "}
              <input
                className="w-24 rounded border bg-background p-2"
                type="number"
                min="-365"
                max="365"
                value={draft.delta}
                onChange={(e) =>
                  set({ ...draft, delta: Number(e.target.value) })
                }
              />
            </label>
            {draft.mode === "move" && q.data?.some(([a]) => a === draft.id) && (
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={cascade}
                  onChange={(e) => {
                    include(e.target.checked);
                    setSmart(false);
                  }}
                />
                Sposta anche le attività successive, incluse quelle fuori filtro
              </label>
            )}
            {draft.mode !== "start" &&
              draft.delta > 0 &&
              q.data?.some(([a]) => a === draft.id) && (
                <label className="flex items-start gap-2 rounded-lg bg-muted p-3">
                  <input
                    type="checkbox"
                    checked={smart}
                    onChange={(e) => {
                      setSmart(e.target.checked);
                      include(false);
                    }}
                  />
                  <span>
                    Usa il margine disponibile. Sposta solo le attività che
                    devono iniziare dopo la fine delle precedenti, anche fuori
                    filtro.
                  </span>
                </label>
              )}
            {warning && <p role="alert">{warning}</p>}
            {changes.length>0 && <p className="text-sm font-medium">Attività da aggiornare · {changes.length} · Fuori filtro · {changes.filter(x=>!visibleIds.has(x.id)).length}</p>}
            {changes.map((x) => {
              const row = lookup.get(x.id)!;
              const notices=[...new Set([x.start,x.end].filter(Boolean))].map(d=>({d,label:calendarNotice(d)})).filter(n=>n.label);
              const owner = [row.assignee?.first_name, row.assignee?.last_name]
                .filter(Boolean)
                .join(" ");
              return (
                <div className="border-t py-2" key={x.id}>
                  {x.title} ·{" "}
                  {owner || (row.assigned_to ? "Assegnata" : "Da assegnare")}
                  {!visibleIds.has(x.id) && <strong> · Fuori filtro</strong>}
                  <div className="text-muted-foreground">
                    Prima {row.planned_start?.slice(0, 10) || "—"} /{" "}
                    {row.due_date?.slice(0, 10) || "—"}
                    <br />
                    Dopo {x.start || "—"} / {x.end || "—"}
                    {notices.map(n=><p key={n.d} className="text-amber-800 dark:text-amber-200">Verifica disponibilità · {n.d} · {n.label}</p>)}
                  </div>
                </div>
              );
            })}
          </fieldset>
        )}
        <DialogFooter>
          <Button
            variant="outline"
            disabled={save.isPending}
            onClick={() => set(undefined)}
          >
            Annulla
          </Button>
          <Button
            disabled={
              !allowed ||
              !q.isSuccess ||
              q.isFetching ||
              !!warning ||
              !draft?.delta ||
              !Number.isInteger(draft.delta) ||
              Math.abs(draft.delta) > 365 ||
              save.isPending ||
              !changes.length
            }
            onClick={() => save.mutate()}
          >
            Conferma spostamento
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
  return {
    edges:q.data,
    start,
    drop,
    parents,
    conflict,
    propose,
    dialog,
    failed: q.isError,
    reset: () => {
      drag.current = null;
    },
  };
}
