import { differenceInCalendarDays, parseISO } from "date-fns";
import { dataBreve } from "@/lib/attivita/dataBreve";
import type { Field } from "@/lib/attivita/editSubtask";
import { taskToday } from "@/lib/attivita/workspace";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { PRIORITY_CONFIG, prioritaNota } from "@/lib/taskPriorities";
import { getTaskStatusDefinition, isTaskBlockedStatus, isTaskDoneStatus, TASK_STATUS_TONE_CLASSES, type TaskStatusDefinition } from "@/lib/taskStatuses";
import { cn } from "@/lib/utils";
import { CampoRapido, PRIORITY_DOT, opzioniPriorita, opzioniStato } from "./CampoRapido";

type Riga = { title: string; status: string; priority?: string | null; due_date?: string | null };
type Cella = { task: Riga; attivo: boolean; cambia: (field: Field, value: string) => void };

/** Le iniziali di chi se ne occupa: il nome intero resta nel suggerimento e per chi legge lo schermo. */
export function Iniziali({ nome, className }: { nome: string; className?: string }) {
  return <span role="img" aria-label={nome} title={nome}
    className={cn("grid size-6 shrink-0 place-items-center rounded-full bg-primary/10 text-[10px] font-semibold uppercase text-primary", className)}>
    {nome.split(" ").filter(Boolean).map(parola => parola[0]).slice(0, 2).join("")}
  </span>;
}

/** Stato, priorità e scadenza di una riga: si leggono e si cambiano nello stesso punto, in ogni elenco. */
export function CellaStato({ task, statuses, attivo, cambia }: Cella & { statuses: TaskStatusDefinition[] }) {
  const t = useT();
  const stato = getTaskStatusDefinition(task.status, statuses);
  return <CampoRapido field="status" titolo={task.title} valore={task.status} opzioni={opzioniStato(statuses, t)} attivo={attivo}
    salva={value => cambia("status", value)} className="max-w-full">
    <span className={cn("block w-fit max-w-full truncate rounded-md border px-2 py-0.5 text-xs", TASK_STATUS_TONE_CLASSES[stato.tone].badge)}>{t(stato.label)}</span>
  </CampoRapido>;
}

export function CellaPriorita({ task, attivo, cambia, soloPallino }: Cella & { /** Il nome si scrive solo per alta e urgente. */ soloPallino?: boolean }) {
  const t = useT();
  const priorita = prioritaNota(task.priority);
  const nome = t(PRIORITY_CONFIG[priorita].label);
  return <CampoRapido field="priority" titolo={task.title} valore={priorita} opzioni={opzioniPriorita(t)} attivo={attivo} hint={nome}
    salva={value => cambia("priority", value)} className="flex items-center gap-1.5 text-xs text-muted-foreground">
    <span aria-hidden className={cn("size-2 shrink-0 rounded-full", PRIORITY_DOT[priorita])} /><span className={cn(soloPallino && (priorita === "normale" || priorita === "bassa") && "sr-only")}>{nome}</span>
  </CampoRapido>;
}

export function CellaScadenza({ task, statuses, attivo, cambia, inRiga }: Cella & { statuses: TaskStatusDefinition[]; inRiga?: boolean }) {
  const t = useT();
  const oggi = taskToday(), giorno = task.due_date?.slice(0, 10) ?? "";
  const aperta = !isTaskDoneStatus(task.status, statuses) && !isTaskBlockedStatus(task.status, statuses);
  const giorni = aperta && giorno && giorno < oggi ? differenceInCalendarDays(parseISO(oggi), parseISO(giorno)) : 0;
  const ritardo = giorni ? t("Giorni di ritardo · {n}", { n: giorni }) : undefined;
  return <CampoRapido field="due_date" titolo={task.title} valore={giorno} hint={ritardo} attivo={attivo} salva={value => cambia("due_date", value)}
    className={cn("min-w-10 whitespace-nowrap text-xs tabular-nums", giorni ? "font-medium text-destructive"
      : aperta && giorno === oggi ? "font-medium text-orange-700 dark:text-orange-400" : "text-muted-foreground")}>
    {!giorno ? "—" : giorno === oggi ? t("Oggi") : dataBreve(giorno, oggi)}
    {ritardo && <span className={cn("text-[11px] font-normal leading-tight", inRiga ? "ms-1" : "block")}>
      <span aria-hidden>−{giorni} {t("gg")}</span><span className="sr-only">{ritardo}</span>
    </span>}
  </CampoRapido>;
}
