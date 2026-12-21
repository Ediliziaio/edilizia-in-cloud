import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { movePlan } from "@/lib/attivita/operazioni";
import { schedulePreview, type ScheduleRow } from "@/lib/attivita/piano";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
import { toast } from "sonner";

export function BulkSchedule({
  company,
  rows,
  clear,
}: {
  company: string;
  rows: ScheduleRow[];
  clear: () => void;
}) {
  const [snapshot, set] = useState<ScheduleRow[]>([]);
  const [date, setDate] = useState("");
  const [delta, shift] = useState(1);
  const changes = schedulePreview(snapshot, date, delta);
  const valid =
    changes.length > 0 &&
    changes.every((c) => c.valid) &&
    changes.some((c) => c.before !== c.end);
  const qc = useQueryClient();
  const save = useMutation({
    retry: false,
    mutationFn: async () => {
      if (
        !valid ||
        !(await movePlan(
          company,
          changes.map(({ id, start, end, version }) => ({
            id,
            start,
            end,
            version,
          })),
        ))
      )
        throw Error();
    },
    onSuccess: () => {
      set([]);
      clear();
      toast.success("Scadenze aggiornate");
    },
    onError: () => {
      set([]);
      toast.error(
        "Piano non modificato. Verifica date, attività chiuse e modifiche recenti.",
      );
    },
    onSettled: () =>
      Promise.all([
        invalidateOfficeWorkspace(qc),
        qc.invalidateQueries({ queryKey: ["task-mail", company] }),
        qc.invalidateQueries({ queryKey: ["task-children"] }),
      ]),
  });
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setDate("");
          shift(1);
          set(rows);
        }}
      >
        Ripianifica
      </Button>
      <Dialog
        open={!!snapshot.length}
        onOpenChange={(open) => {
          if (!open && !save.isPending) set([]);
        }}
      >
        <DialogContent struttura="scorrevole">
          <DialogTitle>Ripianifica · {snapshot.length} attività</DialogTitle>
          <p className="text-sm text-muted-foreground">
            Sposta le scadenze di attività aperte. Le date di inizio restano
            invariate.
          </p>
          <fieldset
            disabled={save.isPending}
            className="flex flex-wrap gap-3 text-sm"
          >
            <label>
              Giorni di spostamento
              <input
                className="block rounded-md border bg-background p-2"
                type="number"
                min={-365}
                max={365}
                value={date ? "" : delta || ""}
                onChange={(e) => {
                  setDate("");
                  shift(Number(e.target.value));
                }}
              />
            </label>
            <label>
              Scadenza comune
              <input
                className="block rounded-md border bg-background p-2"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
          </fieldset>
          <ul className="max-h-64 divide-y overflow-auto text-sm">
            {changes.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap justify-between gap-2 py-2"
              >
                <span className="break-words">{c.title}</span>
                <span className={c.valid ? "tabular-nums" : "text-destructive"}>
                  {c.before || "Senza data"} →{" "}
                  {c.valid ? c.end : "Verifica date e versione"}
                </span>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={save.isPending}
              onClick={() => set([])}
            >
              Annulla
            </Button>
            <Button
              disabled={!valid || save.isPending}
              onClick={() => save.mutate()}
            >
              Applica scadenze
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
