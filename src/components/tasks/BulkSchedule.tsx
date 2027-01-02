import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { movePlan } from "@/lib/attivita/operazioni";
import { schedulePreview, type ScheduleRow } from "@/lib/attivita/piano";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
import { dataBreve } from "@/lib/attivita/dataBreve";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useDialogFocusReturn } from "@/hooks/useDialogFocusReturn";
import { ArrowRight } from "lucide-react";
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
  const t = useT();
  const [snapshot, set] = useState<ScheduleRow[]>([]);
  const [date, setDate] = useState("");
  const [delta, shift] = useState(1);
  const ritorno = useDialogFocusReturn();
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
      toast.success(t("Scadenze aggiornate"));
    },
    onError: () => {
      set([]);
      toast.error(
        t("Piano non modificato. Verifica date, attività chiuse e modifiche recenti."),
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
        className="h-8 px-3 text-xs"
        onClick={() => {
          setDate("");
          shift(1);
          set(rows);
        }}
      >
        {t("Ripianifica")}
      </Button>
      <Dialog
        open={!!snapshot.length}
        onOpenChange={(open) => {
          if (!open && !save.isPending) set([]);
        }}
      >
        <DialogContent {...ritorno} struttura="scorrevole">
          <DialogTitle>{t("Ripianifica")} · {snapshot.length} {t("attività")}</DialogTitle>
          <DialogDescription>
            {t("Sposta le scadenze delle attività aperte. Le date di inizio restano invariate.")}
          </DialogDescription>
          <fieldset
            disabled={save.isPending}
            className="flex flex-wrap gap-3 text-sm"
          >
            <label>
              {t("Giorni di spostamento")}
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
              {t("Scadenza comune")}
              <input
                className="block rounded-md border bg-background p-2"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
          </fieldset>
          <ul className="max-h-64 divide-y overflow-auto text-sm">
            {changes.map((c) => {
              const cambiaAnno = !!c.before && !!c.end && c.before.slice(0, 4) !== c.end.slice(0, 4);
              return (
                <li
                  key={c.id}
                  className="flex items-baseline justify-between gap-3 py-2"
                >
                  <span className="min-w-0 [overflow-wrap:anywhere]">{c.title}</span>
                  <span className={"inline-flex shrink-0 items-center gap-1.5 " + (c.valid ? "tabular-nums" : "text-destructive")}>
                    <span className="text-muted-foreground">{c.before ? dataBreve(c.before, undefined, cambiaAnno) : t("Senza data")}</span>
                    <ArrowRight size={13} aria-hidden className="text-muted-foreground rtl:rotate-180" />
                    {c.valid && c.end ? dataBreve(c.end, undefined, cambiaAnno) : t("Verifica date e versione")}
                  </span>
                </li>
              );
            })}
          </ul>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={save.isPending}
              onClick={() => set([])}
            >
              {t("Annulla")}
            </Button>
            <Button
              disabled={!valid || save.isPending}
              onClick={() => save.mutate()}
            >
              {t("Applica scadenze")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
