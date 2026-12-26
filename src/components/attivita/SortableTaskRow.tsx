import { Fragment, useState } from "react";
import { Link } from "react-router-dom";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CalendarClock, CheckCircle, Circle, Copy, Eye, GripVertical, MoreHorizontal, Repeat, Trash2, UserPlus } from "lucide-react";
import { TableRow, TableCell } from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { compactTitle } from "@/lib/attivita/compactTitle";
import type { Field } from "@/lib/attivita/editSubtask";
import { linkContatto, linkOpportunita } from "@/lib/marketing/linkCrm";
import { useMarketingRoutePrefix } from "@/hooks/useMarketingRoutePrefix";
import {
  type TaskStatusDefinition,
  DEFAULT_TASK_STATUS_DEFINITIONS,
  getNextTaskStatusForQuickAction,
  isTaskBlockedStatus,
  isTaskDoneStatus,
} from "@/lib/taskStatuses";
import { TASK_CATEGORY_LABELS } from "@/lib/taskCategories";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import { CellaPriorita, CellaScadenza, CellaStato, Iniziali } from "./CelleAttivita";
import { TaskRowAssignee } from "./TaskRowAssignee";

/**
 * Azioni che la riga può chiedere al genitore. La riga non parla col DB:
 * espone solo i menu; chi la usa decide come applicare (e come annullare).
 */
export interface AzioniRiga {
  onChangeStatus: (status: string) => void;
  onChangePriority: (priority: string) => void;
  onChangeDueDate: (date: string | null) => void;
  /** undefined quando l'attività è già dell'utente corrente */
  onAssign?: (id: string) => Promise<void>;
  onAssignToMe?: () => void;
  onDuplicate: () => void;
  onPostpone: (giorni: number) => void;
  onDelete: () => void;
}

interface SortableTaskRowProps {
  branch?: React.ReactNode;
  compact?: boolean;
  task: any;
  isSelected: boolean;
  /** Si sta già scegliendo: le caselle si vedono su tutte le righe, non solo su quella sotto il mouse. */
  scegliendo?: boolean;
  readOnly?: boolean;
  onToggleSelect: () => void;
  onSelect: () => void;
  onToggleComplete: () => void;
  dragDisabled?: boolean;
  statusOptions?: TaskStatusDefinition[];
  azioni?: AzioniRiga;
  /**
   * Le colonne scelte, nell'ordine scelto (07/12/2026). Senza, tutte nell'ordine di sempre.
   * La casella resta sempre in testa, il menu sempre in fondo.
   */
  colonne?: readonly string[];
}

export const COLONNE_ATTIVITA = ["titolo", "scadenza", "collegamento", "assegnatario", "stato", "priorita", "categoria", "creatore", "note"] as const;

export function SortableTaskRow({
  branch, readOnly, compact, task, isSelected, scegliendo = false, onToggleSelect, onSelect, onToggleComplete, dragDisabled = false, statusOptions, azioni,
  colonne = COLONNE_ATTIVITA,
}: SortableTaskRowProps) {
  const [menu,setMenu]=useState(false);
  const prefix = useMarketingRoutePrefix();
  const t = useT();
  const {
    attributes, listeners, setNodeRef, transform, transition, isDragging,
  } = useSortable({ id: task.id, disabled: dragDisabled });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const stati = (statusOptions && statusOptions.length > 0 ? statusOptions : DEFAULT_TASK_STATUS_DEFINITIONS)
    .slice()
    .sort((a, b) => a.order - b.order);
  const fatta = isTaskDoneStatus(task.status, statusOptions);
  const bloccata = isTaskBlockedStatus(task.status, statusOptions);
  const prossimo = t(getNextTaskStatusForQuickAction(task.status, statusOptions).label);
  const passaggio = fatta ? t("Riapri (torna a {stato})", { stato: prossimo }) : bloccata ? t("In attesa dell’attività precedente") : t("Passa a {stato}", { stato: prossimo });
  const persona = [task.assigned_profile?.first_name, task.assigned_profile?.last_name].filter(Boolean).join(" ") || (task.assigned_to ? t("Utente") : "");
  const cambia = (field: Field, value: string) => {
    if (field === "status") azioni?.onChangeStatus(value);
    else if (field === "priority") azioni?.onChangePriority(value);
    else if (field === "due_date") azioni?.onChangeDueDate(value || null);
  };
  // Chi l'ha creata si scrive solo quando è un'altra persona: se no era la stessa riga ripetuta ovunque.
  const creatorName = task.creator_profile && task.created_by !== task.assigned_to
    ? `${task.creator_profile.first_name ?? ""} ${task.creator_profile.last_name ?? ""}`.trim()
    : "";
  const ferma = (e: React.SyntheticEvent) => e.stopPropagation();

  const renderCorrelation = () => {
    if (compact && task.contact_id) {
      const name=[task.contact?.first_name,task.contact?.last_name].filter(Boolean).join(" ") || t("Contatto");
      return <div className="flex items-center gap-2">
        <Link className="truncate text-primary hover:underline" title={name + " · " + t("Apri storico comunicazioni")} onClick={ferma} to={linkContatto(prefix, task.contact_id)}>{name}</Link>
        {task.opportunity_id && <Link className="shrink-0 text-primary hover:underline" title={task.opportunity?.name || t("Apri opportunità")} onClick={ferma} to={linkOpportunita(prefix,task.opportunity_id)}>{t("Opportunità")}</Link>}
      </div>;
    }
    if (task.order && prefix !== "/admin/marketing") {
      return (
        <Link
          to={`/azienda/ordini/${task.order_id}`}
          className="hover:text-primary hover:underline"
          onClick={ferma}
        >
          {task.order.order_code || task.order.description?.slice(0, 20)}
        </Link>
      );
    }
    if (task.contact) {
      return (
        <Link
          to={linkContatto(prefix, task.contact_id)}
          className="hover:text-primary hover:underline"
          onClick={ferma}
        >
          {task.contact.first_name} {task.contact.last_name}
        </Link>
      );
    }
    if (task.opportunity && task.opportunity_id) return <Link className="text-primary hover:underline" onClick={ferma} to={linkOpportunita(prefix, task.opportunity_id)}>{task.opportunity.name}</Link>;
    if (task.stock_item)  return task.stock_item.name;
    if (task.cost)        return task.cost.name;
    return "—";
  };

  // Stato e scadenza si cambiano dalla loro casella: nel menu tornano solo se la colonna è nascosta.
  const senza = (colonna: string) => !colonne.includes(colonna);

  return (
    <TableRow
      ref={setNodeRef}
      style={style}
      className={cn(
        "group cursor-pointer hover:bg-muted/40",
        isDragging && "z-50 bg-muted opacity-50",
        fatta && "text-muted-foreground",
        isSelected && "bg-primary/5 hover:bg-primary/5",
      )}
      onContextMenu={e=>{if(azioni){e.preventDefault();setMenu(true);}}}
      onClick={onSelect}
    >
      {/* A riposo si vede solo il cerchio accanto al titolo, come nell'agenda personale:
          casella e maniglia compaiono passando sulla riga (sul tablet la casella c'è sempre). */}
      <TableCell className="relative w-10 !pe-0" onClick={ferma}>
        {!dragDisabled && <button
          {...attributes}
          {...listeners}
          type="button"
          title={t("Trascina per riordinare")}
          className="absolute inset-y-0 start-0 hidden w-4 cursor-grab place-items-center text-muted-foreground opacity-0 focus-visible:opacity-100 active:cursor-grabbing group-hover:opacity-60 hover:!opacity-100 xl:grid"
        >
          <GripVertical aria-hidden className="size-3.5" />
        </button>}
        {!readOnly && <Checkbox checked={isSelected} onCheckedChange={onToggleSelect} aria-label={t("Seleziona attività") + ": " + task.title}
          className={cn("block transition-opacity", !isSelected && !scegliendo && "opacity-0 focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100")} />}
      </TableCell>

      {colonne.map((k) => <Fragment key={k}>{({
        titolo: (
      <TableCell className="task-grid-title">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            disabled={readOnly || bloccata}
            onClick={e => { e.stopPropagation(); onToggleComplete(); }}
            title={passaggio}
            aria-label={(fatta ? t("Riapri attività") : passaggio) + ": " + task.title}
            className={cn("shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              fatta ? "text-emerald-600" : readOnly || bloccata ? "text-muted-foreground/30" : "text-muted-foreground/60 hover:text-emerald-600")}
          >
            {fatta ? <CheckCircle aria-hidden className="size-4" /> : <Circle aria-hidden className="size-4" />}
          </button>
          {/* Una riga sola (24/12/2026): chi l'ha creata e la nota hanno la loro colonna. Il titolo prende la
              larghezza della colonna senza allargarla: uno lungo si taglia, non spinge fuori le altre. */}
          <div className="flex w-0 min-w-0 flex-1 items-center gap-2">
            <button type="button" title={task.title} dir="auto"
              className={cn("min-w-0 truncate rounded-sm text-start leading-snug hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", fatta && "line-through")}
              onClick={event => { event.stopPropagation(); onSelect(); }}>
              {compact ? compactTitle(task.title) : task.title}
            </button>
            <div className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground empty:hidden">
              {branch}
              {task.is_recurring && <span role="img" aria-label={t("Attività ricorrente")} title={t("Attività ricorrente")} className="shrink-0"><Repeat aria-hidden className="size-3" /></span>}
            </div>
          </div>
        </div>
      </TableCell>
        ),
        assegnatario: (
      <TableCell onClick={azioni?.onAssign ? ferma : undefined} className="max-w-[10rem] truncate whitespace-nowrap text-xs lg:max-w-[13rem]">
        {!readOnly && azioni?.onAssign ? <TaskRowAssignee key={task.updated_at ?? task.assigned_to}
          company={task.company_id} current={task.assigned_to} title={task.title} name={persona}
          onAssign={azioni.onAssign} />
          : persona ? <span className="flex items-center gap-1.5 px-1"><Iniziali nome={persona} /><span aria-hidden className="truncate">{persona}</span></span> : "—"}
      </TableCell>
        ),
        collegamento: (
      <TableCell className={cn("max-w-[210px] truncate whitespace-nowrap text-xs text-muted-foreground")}>{renderCorrelation()}</TableCell>
        ),
        categoria: (
      <TableCell className={cn("whitespace-nowrap text-xs text-muted-foreground", compact && "hidden xl:table-cell")}>
        {TASK_CATEGORY_LABELS[task.category] ? t(TASK_CATEGORY_LABELS[task.category]) : task.category}
      </TableCell>
        ),
        creatore: <TableCell className={cn("max-w-[180px] truncate text-xs text-muted-foreground", compact && "hidden xl:table-cell")}>{creatorName || "—"}</TableCell>,
        note: <TableCell className={cn("max-w-[320px] truncate text-xs text-muted-foreground", compact && "hidden xl:table-cell")} title={task.notes || undefined}>{task.notes || "—"}</TableCell>,
        priorita: <TableCell onClick={ferma}><CellaPriorita task={task} attivo={!!azioni} cambia={cambia} /></TableCell>,
        scadenza: <TableCell onClick={ferma}><CellaScadenza task={task} statuses={stati} attivo={!!azioni} cambia={cambia} inRiga /></TableCell>,
        stato: <TableCell onClick={ferma}><CellaStato task={task} statuses={stati} attivo={!!azioni} cambia={cambia} /></TableCell>,
      } as Record<string, React.ReactNode>)[k]}</Fragment>)}
      <TableCell className="w-10" onClick={ferma}>
        {azioni && (
          <DropdownMenu open={menu} onOpenChange={setMenu}>
            <DropdownMenuTrigger asChild>
              <button type="button" className="tap-compact ms-auto grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={t("Altre azioni")} title={t("Altre azioni")}>
                <MoreHorizontal aria-hidden className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onSelect={onSelect}><Eye className="me-2 size-4" />{t("Apri dettaglio")}</DropdownMenuItem>
              {azioni.onAssignToMe && <DropdownMenuItem onSelect={azioni.onAssignToMe}><UserPlus className="me-2 size-4" />{t("Assegna a me")}</DropdownMenuItem>}
              {senza("stato") && !bloccata && <DropdownMenuSub>
                <DropdownMenuSubTrigger>{t("Sposta in")}</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>{stati.map(s=><DropdownMenuItem key={s.value} disabled={s.value===task.status||s.stage==="blocked"} onSelect={()=>azioni.onChangeStatus(s.value)}>{t(s.label)}</DropdownMenuItem>)}</DropdownMenuSubContent>
              </DropdownMenuSub>}
              {senza("scadenza") && <>
                <DropdownMenuItem onSelect={() => azioni.onPostpone(1)}><CalendarClock className="me-2 size-4" />{t("Rimanda") + " · " + t("A domani")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => azioni.onPostpone(7)}><CalendarClock className="me-2 size-4" />{t("Rimanda") + " · " + t("Di una settimana")}</DropdownMenuItem>
              </>}
              <DropdownMenuItem onSelect={azioni.onDuplicate}><Copy className="me-2 size-4" />{t("Duplica")}</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={azioni.onDelete} className="text-destructive focus:text-destructive"><Trash2 className="me-2 size-4" />{t("Elimina")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </TableCell>
    </TableRow>
  );
}
