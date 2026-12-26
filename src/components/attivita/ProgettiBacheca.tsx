import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  DndContext, DragOverlay, MouseSensor, TouchSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors,
} from "@dnd-kit/core";
import { format, parseISO } from "date-fns";
import { ArrowRightLeft, ChevronsLeftRight, ChevronsRightLeft, Plus } from "lucide-react";
import type { Field } from "@/lib/attivita/editSubtask";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import { campoWorkDay, shiftWorkDay } from "@/lib/campo/workDay";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { isTaskDoneStatus, TASK_STATUS_TONE_CLASSES } from "@/lib/taskStatuses";
import { useViewPreference } from "@/hooks/useViewPreference";
import { cn } from "@/lib/utils";
import { CampoRapido, opzioniStato } from "./CampoRapido";
import { CellaPriorita, CellaScadenza, Iniziali } from "./CelleAttivita";
import { PulsanteMessaggi, type RigaLavoro } from "./RigaAttivita";

const PASSO = 20;
/** Oltre agli stati, mentre si trascina si può lasciare la scheda su un giorno, una persona o una commessa. */
type Meta = "day" | "person" | "order";
export type Destinazioni = {
  persone: [string, string][]; commesse: [string, string][];
  pianifica: (row: DashboardTask, meta: Meta, value: string) => void;
  consentita: (row: DashboardTask, meta: Meta) => boolean;
};

function Colonna({ id, attiva, vuota, stretta, nascosta, bordo, children, nome }: { id: string; attiva: boolean; vuota: boolean; stretta: boolean; nascosta: boolean; bordo: string; nome: string; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: "stato:" + id, disabled: !attiva });
  return <section ref={setNodeRef} aria-label={nome} className={cn("min-h-40 snap-start rounded-xl border-t-2 bg-muted/50 p-1.5 transition-colors", bordo,
    // Dove lo spazio manca, una colonna vuota si stringe e lascia il posto a quelle piene.
    stretta ? "w-11 flex-none" : vuota ? "w-[8.75rem] flex-none" : "min-w-[12.25rem] flex-1 max-sm:min-w-[74vw]", nascosta && "max-sm:hidden",
    isOver && "bg-primary/10 ring-2 ring-inset ring-primary/40")}>{children}</section>;
}
function Scheda({ id, ferma, apri, children }: { id: string; ferma: boolean; apri: () => void; children: ReactNode }) {
  const { setNodeRef, listeners, isDragging } = useDraggable({ id, disabled: ferma });
  return <article ref={setNodeRef} {...listeners} onClick={apri} className={cn("mb-1.5 cursor-pointer rounded-lg border bg-card p-2.5 last:mb-0 hover:border-primary/40", isDragging ? "opacity-40" : !ferma && "select-none")}>{children}</article>;
}
function Casella({ id, children }: { id: string; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return <span ref={setNodeRef} className={cn("shrink-0 whitespace-nowrap rounded-md border border-dashed px-2.5 py-1.5 text-xs", isOver && "border-solid border-primary bg-primary/10 font-medium text-primary")}>{children}</span>;
}

/** Le stesse attività per stato: si trascinano, oppure si cambiano dai campi di ogni scheda. La usano l'agenda personale e il team. */
export function ProgettiBacheca({ righe, riga, progetto, destinazioni, aggiungi, totali, apriStato, chiuseSettimana }: {
  righe: DashboardTask[]; riga: RigaLavoro; progetto: (row: DashboardTask) => string; destinazioni?: Destinazioni;
  /** Nuova attività già nello stato della colonna. */
  aggiungi?: (stato: string) => void;
  /** Quante ce ne sono in tutto per stato, quando le righe caricate sono solo una parte. */
  totali?: Record<string, number> | null;
  apriStato?: (stato: string) => void;
  /** Le chiuse caricate sono solo quelle della settimana: la colonna lo dice e porta a tutte. */
  chiuseSettimana?: boolean;
}) {
  const t = useT();
  const [presa, setPresa] = useState("");
  const [quante, setQuante] = useState<Record<string, number>>({});
  const sensori = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 230, tolerance: 7 } }),
  );
  const stati = opzioniStato(riga.statuses, t);
  // Le chiuse sono passate: la loro colonna nasce ripiegata, col numero, e resta come la lascia chi guarda.
  const [chiuseAperte, setChiuseAperte] = useViewPreference<boolean>("attivita.bacheca-chiuse", false);
  const trascinata = righe.find(row => row.id === presa);
  const giorni = Array.from({ length: 7 }, (_, i) => shiftWorkDay(campoWorkDay(), i));
  const mete: [Meta, string, [string, string][]][] = !destinazioni ? [] : [
    ["day", "Scadenza", giorni.map((giorno, i) => [giorno, i < 2 ? t(i ? "Domani" : "Oggi") : format(parseISO(giorno), "EEE d MMM", { locale: dateFnsCampo() })])],
    ["person", "Responsabile", destinazioni.persone],
    ["order", "Commessa", destinazioni.commesse],
  ];
  return <DndContext sensors={sensori} collisionDetection={pointerWithin} autoScroll={{ threshold: { x: 0.15, y: 0.02 } }}
    onDragStart={({ active }) => setPresa(String(active.id))} onDragCancel={() => setPresa("")}
    onDragEnd={({ active, over }) => {
      setPresa("");
      const row = righe.find(r => r.id === active.id);
      if (!row || !over || !riga.gestibile(row)) return;
      const [tipo, ...resto] = String(over.id).split(":"), value = resto.join(":");
      if (tipo === "stato") { if (value !== row.status) riga.cambia(row, "status", value); return; }
      const meta = tipo as Meta;
      if (destinazioni?.consentita(row, meta)) destinazioni.pianifica(row, meta, value);
    }}>
    <div className="flex items-stretch gap-2.5 overflow-x-auto pb-3 max-sm:snap-x max-sm:snap-mandatory">
      {riga.statuses.map(stato => {
        const tono = TASK_STATUS_TONE_CLASSES[stato.tone];
        const tutte = righe.filter(row => row.status === stato.value);
        const visibili = tutte.slice(0, quante[stato.value] ?? PASSO), restano = tutte.length - visibili.length;
        const totale = Math.max(tutte.length, totali?.[stato.value] ?? 0);
        const settimana = !!chiuseSettimana && stato.stage === "done";
        const stretta = stato.stage === "done" && !chiuseAperte;
        return <Colonna key={stato.value} stretta={stretta} id={stato.value} nome={t(stato.label)} bordo={tono.column} attiva={stato.stage !== "blocked" && trascinata?.status !== stato.value} vuota={!tutte.length}
          // Sul telefono una colonna vuota compare solo mentre si trascina, per poterci lasciare la scheda.
          nascosta={!tutte.length && !stretta && (!trascinata || stato.stage === "blocked")}>
          {stretta ? <button type="button" aria-expanded={false} onClick={() => setChiuseAperte(true)} title={t("Mostra completate ({n})", { n: totale })} aria-label={t("Mostra completate ({n})", { n: totale })}
            className="flex h-full min-h-40 w-full flex-col items-center gap-2 rounded-lg py-1 text-sm font-semibold text-muted-foreground hover:bg-card hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span aria-hidden className={cn("size-2 shrink-0 rounded-full", tono.dot)} />
            <span className="text-xs tabular-nums">{totale}</span>
            <span className="[writing-mode:vertical-rl]">{t(stato.label)}</span>
            <ChevronsLeftRight aria-hidden className="size-3.5" />
          </button> : <>
          <h3 className="flex items-center gap-2 px-1.5 pb-2 pt-1 text-sm font-semibold">
            <span aria-hidden className={cn("size-2 shrink-0 rounded-full", tono.dot)} />
            <span className="truncate">{t(stato.label)}</span>
            <span className="text-xs font-normal tabular-nums text-muted-foreground">{totale}</span>
            {aggiungi && stato.stage !== "blocked" && !!tutte.length && <button type="button" onClick={() => aggiungi(stato.value)} aria-label={t("Nuova attività") + " · " + t(stato.label)} title={t("Nuova attività")}
              className="tap-compact -my-1 ms-auto grid size-7 !min-h-0 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-card hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Plus aria-hidden className="size-4" /></button>}
            {stato.stage === "done" && <button type="button" aria-expanded onClick={() => setChiuseAperte(false)} aria-label={t("Nascondi completate")} title={t("Nascondi completate")}
              className={cn("tap-compact -my-1 grid size-7 !min-h-0 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-card hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", !(aggiungi && tutte.length) && "ms-auto")}><ChevronsRightLeft aria-hidden className="size-3.5" /></button>}
          </h3>
          {visibili.map(row => {
            const fatta = isTaskDoneStatus(row.status, riga.statuses), puo = riga.gestibile(row);
            const cambia = (field: Field, value: string) => riga.cambia(row, field, value);
            const nome = riga.persona(row), sotto = progetto(row);
            return <Scheda key={row.id} id={row.id} ferma={!puo} apri={() => riga.apri(row)}>
              {/* Il clic arriva alla scheda intera: qui c'è il punto per chi usa la tastiera. */}
              <button type="button" dir="auto" title={row.title} className={cn("line-clamp-3 !min-h-0 w-full rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring break-words text-start text-[13px] font-medium leading-snug hover:text-primary", fatta && "text-muted-foreground line-through")}>{row.title}</button>
              {sotto && <div className="mt-0.5 flex min-h-6 items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={sotto}>{sotto}</span>
                {nome && <Iniziali nome={nome} />}
              </div>}
              <div className="mt-1 flex items-end gap-1">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
                  <CellaPriorita soloPallino task={row} attivo={puo && !fatta} cambia={cambia} />
                  {(row.due_date || (puo && !fatta && riga.dataModificabile(row))) && <CellaScadenza inRiga task={row} statuses={riga.statuses} attivo={puo && !fatta && riga.dataModificabile(row)} cambia={cambia} />}
                </div>
                {!sotto && nome && <Iniziali nome={nome} />}
                {/* Lo stato è già il titolo della colonna: qui c'è solo il modo di cambiarlo senza trascinare. */}
                {puo && <CampoRapido field="status" titolo={row.title} valore={row.status} opzioni={stati} attivo salva={value => cambia("status", value)} hint={t("Cambia stato")}
                  className="mx-0 grid size-7 shrink-0 place-items-center text-muted-foreground"><ArrowRightLeft aria-hidden className="size-3.5" /></CampoRapido>}
                <PulsanteMessaggi row={row} apri={riga.apri} />
              </div>
            </Scheda>;
          })}
          {/* Una colonna vuota è stretta: il titolo resta intero e l'aggiunta sta sotto. */}
          {!tutte.length && !totale && aggiungi && stato.stage !== "blocked"
            ? <button type="button" onClick={() => aggiungi(stato.value)} aria-label={t("Nuova attività") + " · " + t(stato.label)}
              className="flex w-full items-center gap-1 rounded-md px-1.5 py-1.5 text-xs text-muted-foreground hover:bg-card hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Plus aria-hidden className="size-3.5" />{t("Nuova attività")}</button>
            : !tutte.length && <p className="px-1.5 py-2 text-xs text-muted-foreground">{t(totale ? "Attività nelle altre pagine" : "Nessuna attività")}</p>}
          {restano > 0 && <button type="button" className="mt-1 w-full rounded-md px-2 py-1.5 text-xs font-medium text-primary hover:bg-card"
            onClick={() => setQuante(prima => ({ ...prima, [stato.value]: visibili.length + 50 }))}>{t("Mostra altre {n}", { n: Math.min(restano, 50) })}</button>}
          {settimana ? <p className="flex flex-wrap items-center justify-between gap-x-2 px-1.5 pt-1 text-xs text-muted-foreground">{t("Solo questa settimana")}
            {apriStato && <button type="button" className="tap-compact !min-h-0 py-1 font-medium text-primary hover:underline" onClick={() => apriStato(stato.value)}>{t("Vedi tutte")}</button>}</p>
            : !restano && totale > tutte.length && apriStato && <button type="button" className="mt-1 w-full rounded-md px-2 py-1.5 text-xs font-medium text-primary hover:bg-card"
              onClick={() => apriStato(stato.value)}>{t("Vedi {n}", { n: totale })}</button>}
          </>}
        </Colonna>;
      })}
    </div>
    {/* Compare solo mentre si trascina: prima era un riquadro sempre aperto sopra la bacheca. */}
    {trascinata && destinazioni && createPortal(<div data-testid="destinazioni" className="fixed bottom-20 left-1/2 z-50 w-[min(46rem,calc(100vw-1.5rem))] -translate-x-1/2 space-y-1.5 rounded-xl border bg-popover p-2.5 text-popover-foreground shadow-lg md:bottom-16">
      {mete.filter(([meta, , voci]) => voci.length && destinazioni.consentita(trascinata, meta)).map(([meta, titolo, voci]) => <div key={meta} className="flex items-center gap-2">
        <span className="w-24 shrink-0 text-xs font-medium text-muted-foreground">{t(titolo)}</span>
        <div className="flex min-w-0 gap-1.5 overflow-x-auto scrollbar-hide">{voci.map(([value, label]) => <Casella key={value} id={meta + ":" + value}>{label}</Casella>)}</div>
      </div>)}
    </div>, document.body)}
    <DragOverlay dropAnimation={null}>
      {trascinata && <div className="rounded-lg border border-primary/50 bg-card p-2.5 text-[13px] font-medium leading-snug shadow-lg">{trascinata.title}</div>}
    </DragOverlay>
  </DndContext>;
}
