import type { ReactNode } from "react";
import { MessageSquare } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { Field } from "@/lib/attivita/editSubtask";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import { getTaskStatusDefinition, isTaskDoneStatus, type TaskStatusDefinition } from "@/lib/taskStatuses";
import { cn } from "@/lib/utils";
import { CampoRapido, type Option } from "./CampoRapido";
import { CellaPriorita, CellaScadenza, CellaStato, Iniziali } from "./CelleAttivita";
import "./task-rows.css";

/** Cosa serve a ogni elenco per mostrare una riga e cambiarla sul posto. */
export type RigaLavoro = {
  statuses: TaskStatusDefinition[];
  persona: (row: DashboardTask) => string;
  gestibile: (row: DashboardTask) => boolean;
  dataModificabile: (row: DashboardTask) => boolean;
  cambia: (row: DashboardTask, field: Field, value: string) => void;
  apri: (row: DashboardTask, messaggi?: boolean) => void;
  /** Le persone fra cui scegliere, dove il responsabile si cambia dalla riga. */
  persone?: Option[];
  personaModificabile?: (row: DashboardTask) => boolean;
};
/** Colonne facoltative: il responsabile manca dove l'elenco è già di una persona, la commessa dove l'elenco è già suo. */
type Colonne = { senzaPersona?: boolean; conCommessa?: boolean };

export function PulsanteMessaggi({ row, apri, className }: { row: DashboardTask; apri: RigaLavoro["apri"]; className?: string }) {
  const t = useT();
  return <button type="button" onClick={e => { e.stopPropagation(); apri(row, true); }} aria-label={t("Messaggi") + " · " + row.title} title={t("Messaggi")}
    className={cn("tap-compact grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}>
    <MessageSquare aria-hidden className="size-4" />
  </button>;
}

export function TestataAttivita({ senzaPersona, conCommessa, className }: Colonne & { className?: string }) {
  const t = useT();
  return <div aria-hidden className={cn("riga-attivita testata-righe flex items-center gap-3 border-b bg-muted px-3 py-2 text-xs font-medium text-muted-foreground", className)}>
    <span className="riga-attivita-titolo min-w-0">{t("Attività")}</span>
    <span className="w-24 shrink-0">{t("Scadenza")}</span>
    {conCommessa && <span className="task-col-order w-40 shrink-0">{t("Commessa")}</span>}
    {!senzaPersona && <span className="task-col-person w-44 shrink-0">{t("Responsabile")}</span>}
    <span className="task-col-status w-24 shrink-0">{t("Stato")}</span>
    <span className="task-col-priority w-20 shrink-0"><span>{t("Priorità")}</span></span>
    <span className="w-7 shrink-0" />
  </div>;
}

/** La stessa riga in ogni elenco: una riga sola, da telefono le colonne che non ci stanno passano sotto il titolo (task-rows.css). */
export function RigaAttivita({ row, riga, senzaPersona, conCommessa, commessa, nota, prima, scelta }: Colonne & {
  row: DashboardTask; riga: RigaLavoro; commessa?: string; nota?: ReactNode;
  /** Il comando prima del titolo: completare, oppure scegliere più righe. */
  prima?: ReactNode; scelta?: boolean;
}) {
  const t = useT();
  const fatta = isTaskDoneStatus(row.status, riga.statuses), puo = riga.gestibile(row);
  const stato = getTaskStatusDefinition(row.status, riga.statuses);
  const cambia = (field: Field, value: string) => riga.cambia(row, field, value);
  const nome = riga.persona(row) || t(row.assigned_to ? "Responsabile assegnato" : "Da assegnare");
  return <div onClick={() => riga.apri(row)} className={cn("riga-attivita flex min-h-10 cursor-pointer items-center gap-3 px-3 py-1 text-sm", scelta ? "bg-primary/5" : "hover:bg-muted/40", fatta && "text-muted-foreground")}>
    {prima}
    <div className="riga-attivita-titolo min-w-0 sm:flex sm:items-center sm:gap-2">
      <button type="button" dir="auto" title={row.title} className={cn("!min-h-0 min-w-0 rounded max-sm:line-clamp-2 max-sm:w-full sm:truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring break-words text-start leading-snug hover:text-primary", fatta && "line-through")}>{row.title}</button>
      <div className="flex min-w-0 gap-x-2 text-xs text-muted-foreground empty:hidden max-sm:flex-wrap sm:max-w-[55%] sm:shrink-0 sm:whitespace-nowrap">
        {/* Commessa e persona su una riga sola: chi non ci sta si accorcia. */}
        <span className="flex min-w-0 max-w-full gap-x-2 empty:hidden">
          {conCommessa && commessa && <span className="task-under-order min-w-0 truncate">{commessa}</span>}
          {!senzaPersona && <span className="task-under-person min-w-0 truncate" title={nome}>{nome}</span>}
        </span>
        {stato.stage !== "todo" && <span className="task-under-status">{t(stato.label)}</span>}
        {nota}
      </div>
    </div>
    <span className="flex w-24 shrink-0"><CellaScadenza task={row} statuses={riga.statuses} attivo={puo && !fatta && riga.dataModificabile(row)} cambia={cambia} inRiga /></span>
    {conCommessa && <span className="task-col-order w-40 shrink-0 truncate text-xs text-muted-foreground" title={commessa}>{commessa || "—"}</span>}
    {!senzaPersona && <span className="task-col-person flex w-44 shrink-0 text-xs">
      <CampoRapido field="assigned_to" titolo={row.title} valore={row.assigned_to ?? ""} opzioni={riga.persone} attivo={puo && !fatta && !!riga.persone && !!riga.personaModificabile?.(row)}
        salva={value => cambia("assigned_to", value)} className="flex min-w-0 max-w-full items-center gap-2">
        {row.assigned_to && <span aria-hidden><Iniziali nome={nome} /></span>}<span className="truncate" title={nome}>{nome}</span>
      </CampoRapido></span>}
    <span className="task-col-status flex w-24 shrink-0"><CellaStato task={row} statuses={riga.statuses} attivo={puo} cambia={cambia} /></span>
    <span className="task-col-priority flex w-20 shrink-0"><CellaPriorita task={row} attivo={puo && !fatta} cambia={cambia} /></span>
    <PulsanteMessaggi row={row} apri={riga.apri} />
  </div>;
}
