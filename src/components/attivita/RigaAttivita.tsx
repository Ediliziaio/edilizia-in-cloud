import type { ReactNode } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { Field } from "@/lib/attivita/editSubtask";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import { getTaskStatusDefinition, isTaskDoneStatus, type TaskStatusDefinition } from "@/lib/taskStatuses";
import { cn } from "@/lib/utils";
import { CampoRapido, type Option } from "./CampoRapido";
import { ArrowDown, ArrowUp, MessageSquare } from "lucide-react";
import { CellaPriorita, CellaScadenza, CellaStato, Iniziali } from "./CelleAttivita";
import { CellaTesto, COLONNE, type ChiaveColonna } from "./colonneAttivita";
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
type Colonne = {
  senzaPersona?: boolean; conCommessa?: boolean;
  /** Le colonne scelte da chi guarda, nell'ordine scelto: comandano loro sulle due qui sopra. */
  colonne?: readonly ChiaveColonna[];
};
const diSerie = ({ senzaPersona, conCommessa, colonne }: Colonne): readonly ChiaveColonna[] => colonne
  ?? ["scadenza", ...(conCommessa ? ["commessa" as const] : []), ...(senzaPersona ? [] : ["persona" as const]), "stato", "priorita"];

export function PulsanteMessaggi({ row, apri, className }: { row: DashboardTask; apri: RigaLavoro["apri"]; className?: string }) {
  const t = useT();
  return <button type="button" onClick={e => { e.stopPropagation(); apri(row, true); }} aria-label={t("Messaggi") + " · " + row.title} title={t("Messaggi")}
    className={cn("tap-compact grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}>
    <MessageSquare aria-hidden className="size-4" />
  </button>;
}

export function TestataAttivita({ className, prima, ordine, ordina, fine, ...quali }: Colonne & {
  className?: string;
  /** Lo spazio dei comandi prima del titolo, largo quanto nelle righe. */
  prima?: ReactNode;
  /** «due» o «-due»: la colonna che ordina l'elenco. Senza `ordina` la testata dice solo i nomi. */
  ordine?: string; ordina?: (ordine: string) => void;
  /** In fondo, sopra i comandi della riga: la scelta delle colonne. */
  fine?: ReactNode;
}) {
  const t = useT();
  const viva = !!ordina || !!fine;
  const nome = (etichetta: string, chiave?: string) => {
    if (!ordina || !chiave) return <span className="block truncate">{t(etichetta)}</span>;
    const attiva = ordine === chiave || ordine === "-" + chiave, Freccia = ordine?.startsWith("-") ? ArrowDown : ArrowUp;
    // Clic: crescente, poi al contrario, poi si torna all'ordine di partenza.
    return <button type="button" aria-pressed={attiva} title={t("Ordina per") + " · " + t(etichetta)}
      onClick={() => ordina(ordine === chiave ? "-" + chiave : ordine === "-" + chiave ? "" : chiave)}
      className={cn("tap-compact inline-flex !min-h-0 max-w-full items-center gap-1 rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", attiva && "font-semibold text-foreground")}>
      <span className="truncate">{t(etichetta)}</span>{attiva && <Freccia aria-hidden className="size-3 shrink-0" />}</button>;
  };
  return <div {...(viva ? { role: "group", "aria-label": t("Ordina per") } : { "aria-hidden": true })}
    className={cn("riga-attivita testata-righe flex min-h-9 items-center gap-3 border-b px-3 text-xs font-medium text-muted-foreground", className)}>
    {prima}
    <span className="riga-attivita-titolo min-w-0">{nome("Attività", "title")}</span>
    {diSerie(quali).map(chiave => <span key={chiave} className={cn("shrink-0", COLONNE[chiave].classe)}>{nome(COLONNE[chiave].nome, COLONNE[chiave].ordina)}</span>)}
    <span className="flex w-7 shrink-0 justify-end">{fine}</span>
  </div>;
}

/** La stessa riga in ogni elenco: una riga sola, da telefono le colonne che non ci stanno passano sotto il titolo (task-rows.css). */
export function RigaAttivita({ row, riga, senzaPersona, conCommessa, colonne, commessa, nota, prima, scelta }: Colonne & {
  row: DashboardTask; riga: RigaLavoro; commessa?: string; nota?: ReactNode;
  /** Il comando prima del titolo: completare, oppure scegliere più righe. */
  prima?: ReactNode; scelta?: boolean;
}) {
  const t = useT();
  const fatta = isTaskDoneStatus(row.status, riga.statuses), puo = riga.gestibile(row);
  const stato = getTaskStatusDefinition(row.status, riga.statuses);
  const cambia = (field: Field, value: string) => riga.cambia(row, field, value);
  const nome = riga.persona(row) || t(row.assigned_to ? "Responsabile assegnato" : "Da assegnare");
  return <div onClick={() => riga.apri(row)} className={cn("riga-attivita flex min-h-10 cursor-pointer items-center gap-3 px-3 py-1 text-sm", scelta && "riga-scelta", fatta && "text-muted-foreground")}>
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
    {diSerie({ senzaPersona, conCommessa, colonne }).map(chiave => {
      const classe = cn("flex shrink-0", COLONNE[chiave].classe);
      if (chiave === "scadenza") return <span key={chiave} className={classe}><CellaScadenza task={row} statuses={riga.statuses} attivo={puo && !fatta && riga.dataModificabile(row)} cambia={cambia} inRiga /></span>;
      if (chiave === "commessa") return <span key={chiave} className={cn("shrink-0 truncate text-xs text-muted-foreground", COLONNE.commessa.classe)} title={commessa}>{commessa || "—"}</span>;
      if (chiave === "persona") return <span key={chiave} className={cn(classe, "text-xs")}>
        <CampoRapido field="assigned_to" titolo={row.title} valore={row.assigned_to ?? ""} opzioni={riga.persone} attivo={puo && !fatta && !!riga.persone && !!riga.personaModificabile?.(row)}
          salva={value => cambia("assigned_to", value)} className="flex min-w-0 max-w-full items-center gap-2">
          {row.assigned_to && <span aria-hidden><Iniziali nome={nome} /></span>}<span className="truncate" title={nome}>{nome}</span>
        </CampoRapido></span>;
      if (chiave === "stato") return <span key={chiave} className={classe}><CellaStato task={row} statuses={riga.statuses} attivo={puo} cambia={cambia} /></span>;
      if (chiave === "priorita") return <span key={chiave} className={classe}><CellaPriorita task={row} attivo={puo && !fatta} cambia={cambia} /></span>;
      return <CellaTesto key={chiave} chiave={chiave} row={row} />;
    })}
    <PulsanteMessaggi row={row} apri={riga.apri} />
  </div>;
}
