import { useState, type ReactNode } from "react";
import { DndContext, DragOverlay, MouseSensor, TouchSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors } from "@dnd-kit/core";
import { addDays, addMonths, endOfMonth, endOfWeek, format, isSameMonth, parseISO, startOfMonth, startOfWeek } from "date-fns";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import { taskToday } from "@/lib/attivita/workspace";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { isTaskBlockedStatus, isTaskDoneStatus } from "@/lib/taskStatuses";
import { cn } from "@/lib/utils";
import { PRIORITY_DOT } from "./CampoRapido";
import { FinestraLavoro } from "./FinestraLavoro";
import { RigaAttivita, TestataAttivita, type RigaLavoro } from "./RigaAttivita";

const SETTIMANA = ["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"];
/** Oltre queste, la cella dice quante ne restano e apre l'elenco del giorno. */
const IN_CELLA = 4;

function Giorno({ id, className, children }: { id: string; className: string; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return <div ref={setNodeRef} role="gridcell" className={cn(className, isOver && "bg-primary/10 ring-2 ring-inset ring-primary/40")}>{children}</div>;
}
function Voce({ id, ferma, children }: { id: string; ferma: boolean; children: ReactNode }) {
  const { setNodeRef, listeners, isDragging } = useDraggable({ id, disabled: ferma });
  return <div ref={setNodeRef} {...listeners} className={cn("min-w-0", isDragging && "opacity-40")}>{children}</div>;
}

/** Il mese del team: ogni attività nel giorno in cui scade. Trascinandola su un altro giorno cambia la scadenza. */
export function TaskCalendarView({ mese, cambiaMese, righe, riga, commessa, aggiungi }: {
  mese: Date; cambiaMese: (mese: Date) => void; righe: DashboardTask[]; riga: RigaLavoro;
  commessa: (row: DashboardTask) => string;
  /** Manca a chi può solo leggere. */
  aggiungi?: (giorno: string) => void;
}) {
  const t = useT();
  const oggi = taskToday(), locale = dateFnsCampo();
  const [aperto, setAperto] = useState("");
  const [presa, setPresa] = useState("");
  const sensori = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 230, tolerance: 7 } }),
  );
  const perGiorno = new Map<string, DashboardTask[]>();
  for (const row of righe) if (row.due_date) perGiorno.set(row.due_date.slice(0, 10), [...(perGiorno.get(row.due_date.slice(0, 10)) ?? []), row]);
  const inizio = startOfWeek(startOfMonth(mese), { weekStartsOn: 1 }), fine = endOfWeek(endOfMonth(mese), { weekStartsOn: 1 });
  const settimane: Date[][] = [];
  for (let lunedi = inizio; lunedi <= fine; lunedi = addDays(lunedi, 7)) settimane.push(Array.from({ length: 7 }, (_, i) => addDays(lunedi, i)));
  const trascinata = righe.find(row => row.id === presa);
  const spostabile = (row: DashboardTask) => riga.gestibile(row) && riga.dataModificabile(row) && !isTaskDoneStatus(row.status, riga.statuses);
  const delGiorno = perGiorno.get(aperto) ?? [];
  const nelMese = righe.filter(row => row.due_date && isSameMonth(parseISO(row.due_date), mese)).length;
  return <section aria-label={t("Calendario")} className="space-y-2">
    <div className="flex items-center gap-1">
      <h3 className="min-w-0 flex-1 truncate text-sm font-semibold first-letter:uppercase" aria-live="polite">{format(mese, "MMMM yyyy", { locale })}
        <span className="ms-2 text-xs font-normal text-muted-foreground">{t("{n} attività", { n: nelMese })}</span></h3>
      <Button size="icon" variant="ghost" className="size-8" aria-label={t("Mese precedente")} onClick={() => cambiaMese(addMonths(mese, -1))}><ChevronLeft className="size-4 rtl:rotate-180" /></Button>
      <Button size="sm" variant="ghost" className="h-8 px-2 text-xs" onClick={() => cambiaMese(parseISO(taskToday()))}>{t("Oggi")}</Button>
      <Button size="icon" variant="ghost" className="size-8" aria-label={t("Mese successivo")} onClick={() => cambiaMese(addMonths(mese, 1))}><ChevronRight className="size-4 rtl:rotate-180" /></Button>
    </div>
    <DndContext sensors={sensori} collisionDetection={pointerWithin} onDragStart={({ active }) => setPresa(String(active.id))} onDragCancel={() => setPresa("")}
      onDragEnd={({ active, over }) => {
        setPresa("");
        const row = righe.find(r => r.id === active.id);
        if (row && over && spostabile(row) && row.due_date?.slice(0, 10) !== over.id) riga.cambia(row, "due_date", String(over.id));
      }}>
      <div role="grid" aria-label={format(mese, "MMMM yyyy", { locale })} className="overflow-hidden rounded-xl border bg-card">
        <div role="row" className="grid grid-cols-7 border-b bg-muted">
          {SETTIMANA.map(giorno => <span key={giorno} role="columnheader" className="py-2 text-center text-xs font-medium text-muted-foreground">{t(giorno)}</span>)}
        </div>
        {settimane.map(giorni => <div key={giorni[0].getTime()} role="row" className="grid grid-cols-7 divide-x border-b last:border-b-0 rtl:divide-x-reverse">
          {giorni.map(data => {
            const giorno = format(data, "yyyy-MM-dd"), tutte = perGiorno.get(giorno) ?? [];
            const visibili = tutte.length > IN_CELLA ? tutte.slice(0, IN_CELLA - 1) : tutte;
            const nome = format(data, "EEEE d MMMM", { locale });
            return <Giorno key={giorno} id={giorno} className={cn("group flex min-h-28 min-w-0 flex-col gap-0.5 p-1", data.getDay() % 6 === 0 && "bg-muted/30", !isSameMonth(data, mese) && "bg-muted/50")}>
              <div className="flex h-6 items-center">
                <span aria-label={nome} aria-current={giorno === oggi ? "date" : undefined} className={cn("grid size-6 place-items-center rounded-full text-xs font-medium tabular-nums",
                  giorno === oggi ? "bg-primary text-primary-foreground" : !isSameMonth(data, mese) && "text-muted-foreground")}>{format(data, "d")}</span>
                {/* Col mouse compare passando sul giorno; senza mouse si vede sempre. */}
                {aggiungi && <button type="button" onClick={() => aggiungi(giorno)} aria-label={t("Nuova attività") + " · " + nome} title={t("Nuova attività")}
                  className="tap-compact ms-auto grid size-6 !min-h-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100 [@media(hover:hover)]:opacity-0"><Plus aria-hidden className="size-3.5" /></button>}
              </div>
              {visibili.map(row => {
                const fatta = isTaskDoneStatus(row.status, riga.statuses);
                const scaduta = giorno < oggi && !fatta && !isTaskBlockedStatus(row.status, riga.statuses);
                const chi = riga.persona(row);
                return <Voce key={row.id} id={row.id} ferma={!spostabile(row)}>
                  <button type="button" onClick={() => riga.apri(row)} title={[row.title, chi].filter(Boolean).join(" · ")}
                    className={cn("tap-compact flex h-6 !min-h-0 w-full min-w-0 items-center gap-1.5 rounded-md px-1.5 text-start text-xs hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      fatta ? "text-muted-foreground line-through" : scaduta && "text-destructive")}>
                    <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", PRIORITY_DOT[row.priority ?? "normale"] ?? PRIORITY_DOT.normale, fatta && "opacity-40")} />
                    <span dir="auto" className="truncate">{row.title}</span>
                    {chi && <span className="sr-only"> · {chi}</span>}
                  </button>
                </Voce>;
              })}
              {tutte.length > visibili.length && <button type="button" onClick={() => setAperto(giorno)} aria-label={t("+{n} altre", { n: tutte.length - visibili.length }) + " · " + nome}
                className="tap-compact h-6 !min-h-0 rounded-md px-1.5 text-start text-xs font-medium text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t("+{n} altre", { n: tutte.length - visibili.length })}</button>}
            </Giorno>;
          })}
        </div>)}
      </div>
      <DragOverlay dropAnimation={null}>
        {trascinata && <div className="truncate rounded-md border border-primary/50 bg-card px-2 py-1 text-xs font-medium shadow-lg">{trascinata.title}</div>}
      </DragOverlay>
    </DndContext>
    {aperto && <FinestraLavoro stretta titolo={format(parseISO(aperto), "EEEE d MMMM yyyy", { locale }).replace(/^./, c => c.toUpperCase()) + " · " + delGiorno.length} chiudi={() => setAperto("")}
      comandi={aggiungi && <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => { setAperto(""); aggiungi(aperto); }}><Plus aria-hidden className="size-3.5" />{t("Nuova attività")}</Button>}>
      <div className="task-rows">
        <TestataAttivita conCommessa />
        <div className="divide-y">{delGiorno.map(row => <RigaAttivita key={row.id} row={row} riga={riga} conCommessa commessa={commessa(row)} />)}</div>
        {!delGiorno.length && <p className="p-4 text-sm text-muted-foreground">{t("Nessuna attività")}</p>}
      </div>
    </FinestraLavoro>}
  </section>;
}
