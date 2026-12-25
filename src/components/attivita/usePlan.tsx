import { italianHolidays, isoDay } from "@/lib/personale/calendarioLavorativo";
import { useState, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogHeader,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { format, parseISO } from "date-fns";
import { Minus, Plus } from "lucide-react";
import { toast } from "sonner";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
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
import { useDialogFocusReturn } from "@/hooks/useDialogFocusReturn";
import { tendina } from "./taskViewStyles";
function calendarNotice(value?:string|null) {
  if(!value) return "";
  const year=Number(value.slice(0,4));
  if(year<1900 || year>2199) return "";
  const holiday=italianHolidays(year).find(h=>h.data===value);
  return holiday?.descrizione || (isoDay(value).getUTCDay()%6===0?"Fine settimana":"");
}
type Draft = { id: string; delta: number; mode: DragMode };
// piano.ts mette in coda il titolo dell'attività: qui diventa una frase traducibile.
const SENZA_DATE = "Imposta prima le date di ";

export function usePlan(
  company: string,
  all: DashboardTask[],
  allowed: boolean,
  locked: (r: DashboardTask) => boolean,
  visible: DashboardTask[],
) {
  const t = useT();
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
  const ritorno = useDialogFocusReturn();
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
      toast.success(t("Piano aggiornato"));
    },
    onError: () => {
      toast.error(t("Piano non aggiornato"), { description: t("Qualcuno ha cambiato una di queste attività. Riprova con le date aggiornate.") });
      set(undefined);
    },
    onSettled: () => invalidateOfficeWorkspace(qc),
  });
  const giorno = (d?: string | null) => d ? format(parseISO(d.slice(0, 10)), "EEE d MMM", { locale: dateFnsCampo() }) : "—";
  const periodo = (a?: string | null, b?: string | null) => a && b && a.slice(0, 10) !== b.slice(0, 10) ? giorno(a) + " → " + giorno(b) : giorno(b || a);
  const successive = !!draft && !!q.data?.some(([a]) => a === draft.id);
  const fuoriElenco = changes.filter(x => !visibleIds.has(x.id)).length;
  const sposta = (delta: number) => draft && set({ ...draft, delta: Math.max(-365, Math.min(365, delta)) });
  const dialog = <Dialog open={!!draft} onOpenChange={v => { if (!v && !save.isPending) set(undefined); }}>
    <DialogContent {...ritorno} ampiezza="modulo" struttura="scorrevole">
      <DialogHeader>
        <DialogTitle>{t("Ripianifica")}{draft && lookup.has(draft.id) && <span className="font-normal text-muted-foreground"> · {lookup.get(draft.id)!.title}</span>}</DialogTitle>
        <DialogDescription className="sr-only">{t("Scegli di quanti giorni spostare l’attività e controlla le nuove date.")}</DialogDescription>
      </DialogHeader>
      {draft && <fieldset disabled={save.isPending} className="space-y-3 text-sm">
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-xs font-medium text-muted-foreground">{t("Cosa spostare")}
            <select className={tendina + " h-9 rounded-md border bg-background px-2 text-sm font-normal text-foreground"} value={draft.mode}
              onChange={e => { include(false); setSmart(false); set({ ...draft, mode: e.target.value as DragMode }); }}>
              <option value="move">{t("Tutto il periodo")}</option><option value="start">{t("Solo l’inizio")}</option><option value="end">{t("Solo la scadenza")}</option>
            </select>
          </label>
          <div className="grid gap-1 text-xs font-medium text-muted-foreground"><label htmlFor="giorni-spostamento">{t("Di quanti giorni")}</label>
            <span className="flex items-center gap-1">
              <Button type="button" variant="outline" size="sm" className="size-9 p-0" aria-label={t("Un giorno prima")} title={t("Un giorno prima")} onClick={() => sposta(draft.delta - 1)}><Minus aria-hidden className="size-4" /></Button>
              <input id="giorni-spostamento" className="h-9 w-16 rounded-md border bg-background px-2 text-center text-sm tabular-nums text-foreground" type="number" min="-365" max="365"
                value={draft.delta} onChange={e => set({ ...draft, delta: Number(e.target.value) })} />
              <Button type="button" variant="outline" size="sm" className="size-9 p-0" aria-label={t("Un giorno dopo")} title={t("Un giorno dopo")} onClick={() => sposta(draft.delta + 1)}><Plus aria-hidden className="size-4" /></Button>
              <Button type="button" variant="ghost" size="sm" className="h-9 px-2 text-xs" onClick={() => sposta(draft.delta + 7)}>{t("+7 giorni")}</Button>
            </span>
          </div>
        </div>
        {draft.mode === "move" && successive && <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={cascade} onChange={e => { include(e.target.checked); setSmart(false); }} />
          <span>{t("Sposta anche le attività che vengono dopo")}</span></label>}
        {draft.mode !== "start" && draft.delta > 0 && successive && <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={smart} onChange={e => { setSmart(e.target.checked); include(false); }} />
          <span>{t("Usa prima il margine libero")}<span className="block text-xs text-muted-foreground">{t("Sposta solo quelle che altrimenti inizierebbero prima della fine di questa.")}</span></span></label>}
        {warning && <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-destructive">{warning.startsWith(SENZA_DATE)
          ? t("Imposta prima le date di «{titolo}».", { titolo: warning.slice(SENZA_DATE.length) }) : t(warning)}</p>}
        {changes.length > 0 && <div className="overflow-hidden rounded-lg border">
          <p className="border-b bg-muted/40 px-3 py-1.5 text-xs font-medium text-muted-foreground">{t("{n} attività da aggiornare", { n: changes.length })}
            {fuoriElenco > 0 && " · " + t("{n} fuori dall’elenco", { n: fuoriElenco })}</p>
          <div className="max-h-64 divide-y overflow-y-auto">{changes.map(x => {
            const row = lookup.get(x.id)!;
            const avvisi = [...new Set([x.start, x.end].filter(Boolean))].map(d => ({ d, label: calendarNotice(d) })).filter(n => n.label);
            const owner = [row.assignee?.first_name, row.assignee?.last_name].filter(Boolean).join(" ") || t(row.assigned_to ? "Responsabile assegnato" : "Da assegnare");
            return <div className="px-3 py-2" key={x.id}>
              <p className="font-medium">{x.title} <span className="font-normal text-muted-foreground">· {owner}</span></p>
              <p className="text-xs"><span className="text-muted-foreground line-through">{periodo(row.planned_start, row.due_date)}</span> <span className="font-medium">{periodo(x.start, x.end)}</span></p>
              {avvisi.map(n => <p key={n.d} className="text-xs text-amber-700 dark:text-amber-400">{giorno(n.d)}: {t(n.label)}</p>)}
            </div>;
          })}</div>
        </div>}
      </fieldset>}
      <DialogFooter>
        <Button variant="outline" disabled={save.isPending} onClick={() => set(undefined)}>{t("Annulla")}</Button>
        <Button disabled={!allowed || !q.isSuccess || q.isFetching || !!warning || !draft?.delta || !Number.isInteger(draft.delta) || Math.abs(draft.delta) > 365 || save.isPending || !changes.length}
          onClick={() => save.mutate()}>{save.isPending ? t("Salvataggio…") : t("Sposta")}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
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
