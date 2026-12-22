import { TaskRowAssignee } from "./TaskRowAssignee";
import { compactTitle } from "@/lib/attivita/compactTitle";
import { linkContatto, linkOpportunita } from "@/lib/marketing/linkCrm";
import { useMarketingRoutePrefix } from "@/hooks/useMarketingRoutePrefix";
import { Fragment, useState } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  GripVertical, CheckCircle2, Circle, ExternalLink, ChevronDown, MoreHorizontal, Check,
  UserPlus, CalendarClock, Copy, Trash2, Eye,
} from "lucide-react";
import { TableRow, TableCell } from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Link } from "react-router-dom";
import { format, parseISO, addDays } from "date-fns";
import { cn } from "@/lib/utils";
import { TaskStatusBadge } from "@/components/tasks/TaskStatusBadge";
import {
  type TaskStatusDefinition,
  TASK_STATUS_TONE_CLASSES,
  DEFAULT_TASK_STATUS_DEFINITIONS,
  getNextTaskStatusForQuickAction,
  isTaskDoneStatus, isTaskBlockedStatus,
} from "@/lib/taskStatuses";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

import { PRIORITY_CONFIG, PRIORITY_ORDER } from "@/lib/taskPriorities";
import { TASK_CATEGORY_LABELS as ALL_CATEGORY_LABELS } from "@/lib/taskCategories";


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
  readOnly?: boolean;
  onToggleSelect: () => void;
  onSelect: () => void;
  onToggleComplete: () => void;
  dragDisabled?: boolean;
  statusOptions?: TaskStatusDefinition[];
  azioni?: AzioniRiga;
  /**
   * Le colonne scelte, nell'ordine scelto (07/12/2026). Senza, tutte nell'ordine di sempre.
   * Maniglia e casella restano sempre in testa, il menu sempre in fondo.
   */
  colonne?: readonly string[];
}

export const COLONNE_ATTIVITA = ["titolo", "assegnatario", "collegamento", "categoria", "priorita", "scadenza", "stato"] as const;

function ScadenzaPopover({ value, onChange, children }: { value: string | null; onChange: (d: string | null) => void; children: React.ReactNode }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(value ?? "");
  const oggi = new Date();
  const scegli = (d: string | null) => { onChange(d); setOpen(false); };
  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (o) setData(value ?? ""); }}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" className="w-64 space-y-2 p-3" onClick={(e) => e.stopPropagation()}>
        <p className="text-xs font-medium text-muted-foreground">{t("Scadenza")}</p>
        <div className="flex gap-2">
          <Input type="date" value={data} onChange={(e) => setData(e.target.value)} className="h-8 text-sm" />
          <Button size="sm" className="h-8" onClick={() => scegli(data || null)}>{t("Ok")}</Button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => scegli(format(oggi, "yyyy-MM-dd"))}>{t("Oggi")}</Button>
          <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => scegli(format(addDays(oggi, 1), "yyyy-MM-dd"))}>{t("Domani")}</Button>
          <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => scegli(format(addDays(oggi, 7), "yyyy-MM-dd"))}>{t("+1 settimana")}</Button>
          {value && <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-muted-foreground" onClick={() => scegli(null)}>{t("Nessuna")}</Button>}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function SortableTaskRow({
  branch, readOnly, compact, task, isSelected, onToggleSelect, onSelect, onToggleComplete, dragDisabled = false, statusOptions, azioni,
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

  const now = new Date();
  const day = format(now,"yyyy-MM-dd");
  const stati = (statusOptions && statusOptions.length > 0 ? statusOptions : DEFAULT_TASK_STATUS_DEFINITIONS)
    .slice()
    .sort((a, b) => a.order - b.order);
  const isCompleted = isTaskDoneStatus(task.status, statusOptions);
  const nextStatus = getNextTaskStatusForQuickAction(task.status, statusOptions);
  const due = task.due_date?.slice(0, 10);
  const actionable = !isCompleted && !isTaskBlockedStatus(task.status, statusOptions);
  const isOverdue = actionable && due && due < day;
  const isExpiring = actionable && due && due >= day && due <= format(addDays(now,1),"yyyy-MM-dd");
  const creatorName = task.creator_profile
    ? `${task.creator_profile.first_name ?? ""} ${task.creator_profile.last_name ?? ""}`.trim()
    : "";
  const ferma = (e: React.SyntheticEvent) => e.stopPropagation();

  const renderCorrelation = () => {
    if (compact && task.contact_id) {
      const name=[task.contact?.first_name,task.contact?.last_name].filter(Boolean).join(" ") || "Contatto";
      return <div className="flex items-center gap-2 text-xs">
        <Link className="truncate text-primary hover:underline" title={name+" · Apri storico comunicazioni"} onClick={ferma} to={linkContatto(prefix, task.contact_id)}>{name}</Link>
        {task.opportunity_id && <Link className="shrink-0 text-primary hover:underline" title={task.opportunity?.name || "Apri opportunità"} onClick={ferma} to={linkOpportunita(prefix,task.opportunity_id)}>Opportunità</Link>}
      </div>;
    }
    if (task.order && prefix !== "/admin/marketing") {
      return (
        <Link
          to={`/azienda/ordini/${task.order_id}`}
          className="inline-flex items-center gap-1 text-primary hover:underline text-sm"
          onClick={ferma}
        >
          <ExternalLink className="h-3 w-3" />
          {task.order.order_code || task.order.description?.slice(0, 20)}
        </Link>
      );
    }
    if (task.contact) {
      return (
        <Link
          to={linkContatto(prefix, task.contact_id)}
          className="inline-flex items-center gap-1 text-primary hover:underline text-sm"
          onClick={ferma}
        >
          <ExternalLink className="h-3 w-3" />
          {task.contact.first_name} {task.contact.last_name}
        </Link>
      );
    }
    if (task.opportunity && task.opportunity_id) return <Link className="text-sm text-primary hover:underline" onClick={ferma} to={linkOpportunita(prefix, task.opportunity_id)}>{task.opportunity.name}</Link>;
    if (task.stock_item)  return <span className="text-sm text-muted-foreground">{task.stock_item.name}</span>;
    if (task.cost)        return <span className="text-sm text-muted-foreground">{task.cost.name}</span>;
    return "—";
  };

  const badgePriorita = (
    <Badge className={cn(PRIORITY_CONFIG[task.priority]?.className || "", azioni && "cursor-pointer hover:ring-2 hover:ring-primary/30")}>
      {PRIORITY_CONFIG[task.priority]?.label ? t(PRIORITY_CONFIG[task.priority].label) : task.priority}
      {azioni && <ChevronDown className="ml-1 h-3 w-3 opacity-60" />}
    </Badge>
  );

  const testoScadenza = task.due_date ? (
    <span className={cn(
      "text-sm",
      isOverdue && "text-destructive font-medium",
      isExpiring && "text-warning font-medium",
    )}>
      {format(parseISO(task.due_date.slice(0,10)), "dd/MM/yyyy")}
    </span>
  ) : <span className="text-sm text-muted-foreground">—</span>;

  return (
    <TableRow
      ref={setNodeRef}
      style={style}
      className={cn(
        "cursor-pointer transition-colors group",
        isDragging && "opacity-50 bg-muted z-50",
        isOverdue && "shadow-[inset_3px_0_0_hsl(var(--destructive)/0.55)]",
        isExpiring && "bg-warning/5",
        isCompleted && "opacity-60",
        isSelected && "bg-primary/5",
      )}
      onContextMenu={e=>{if(azioni){e.preventDefault();setMenu(true);}}}
      onClick={onSelect}
    >
      {/* Drag handle: da 1280px (sotto la tabella deve stare nella pagina) */}
      <TableCell className="hidden w-6 px-1 xl:table-cell" onClick={ferma}>
        <button
          {...attributes}
          {...listeners}
          className={cn(
            "p-1 transition-colors",
            dragDisabled
              ? "cursor-not-allowed text-muted-foreground/20"
              : "cursor-grab active:cursor-grabbing text-muted-foreground/40 hover:text-muted-foreground",
          )}
          title={dragDisabled ? t("Rimuovi filtri e ordinamento per riordinare") : t("Trascina per riordinare")}
        >
          <GripVertical className="h-4 w-4" />
        </button>
      </TableCell>

      {/* Checkbox */}
      <TableCell className="w-10" onClick={ferma}>
        <Checkbox disabled={readOnly} checked={isSelected} onCheckedChange={onToggleSelect} aria-label={t("Seleziona attività")} />
      </TableCell>

      {colonne.map((k) => <Fragment key={k}>{({
        titolo: (
      <TableCell className="task-grid-title font-medium">
        <div className="min-w-[160px] xl:min-w-[220px]">
          <div className="flex items-center gap-1.5">
            {branch}
            <button type="button" title={task.title} dir="auto"
              className={cn("line-clamp-1 min-w-0 text-start hover:text-primary hover:underline focus-visible:underline", isCompleted && "line-through")}
              onClick={event => { event.stopPropagation(); onSelect(); }}>
              {compact ? compactTitle(task.title) : task.title}
            </button>
            {task.is_recurring && (
              <span className="text-[10px] text-muted-foreground" title={t("Attività ricorrente")}>↻</span>
            )}
          </div>
          {!compact && (creatorName || task.notes) && <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] font-normal text-muted-foreground">
            {creatorName && <span>{t("Creata da {nome}", { nome: creatorName })}</span>}
            {task.notes && <span className="hidden max-w-[200px] truncate md:inline xl:max-w-[260px]">{task.notes}</span>}
          </div>}
        </div>
      </TableCell>
        ),
        assegnatario: (
      <TableCell onClick={azioni?.onAssign ? ferma : undefined} className="max-w-[176px] truncate whitespace-nowrap text-muted-foreground">
        {!readOnly && azioni?.onAssign ? <TaskRowAssignee key={task.updated_at ?? task.assigned_to}
          company={task.company_id} current={task.assigned_to} title={task.title}
          name={[task.assigned_profile?.first_name, task.assigned_profile?.last_name].filter(Boolean).join(" ") || (task.assigned_to ? t("Utente") : "")}
          onAssign={azioni.onAssign} />
          : [task.assigned_profile?.first_name, task.assigned_profile?.last_name].filter(Boolean).join(" ") || "—"}
      </TableCell>
        ),
        collegamento: (
      <TableCell className={cn("max-w-[210px] truncate whitespace-nowrap",!compact && "hidden xl:table-cell")}>{renderCorrelation()}</TableCell>
        ),
        categoria: (
      <TableCell className="hidden xl:table-cell">
        <span className="text-xs text-muted-foreground">
          {ALL_CATEGORY_LABELS[task.category] ? t(ALL_CATEGORY_LABELS[task.category]) : task.category}
        </span>
      </TableCell>
        ),
        priorita: (
      <TableCell onClick={ferma}>
        {azioni ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label={t("Cambia priorità")}>{badgePriorita}</button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-40">
              <DropdownMenuLabel className="text-xs">{t("Priorità")}</DropdownMenuLabel>
              {PRIORITY_ORDER.map((p) => (
                <DropdownMenuItem key={p} onSelect={() => azioni.onChangePriority(p)} className="text-sm">
                  <span className={cn("mr-2 inline-block h-2 w-2 rounded-full", p === "urgente" ? "bg-destructive" : p === "alta" ? "bg-warning" : p === "normale" ? "bg-primary" : "bg-muted-foreground/50")} />
                  {t(PRIORITY_CONFIG[p].label)}
                  {task.priority === p && <Check className="ml-auto h-3.5 w-3.5" />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : badgePriorita}
      </TableCell>
        ),
        scadenza: (
      <TableCell onClick={ferma}>
        {azioni ? (
          <ScadenzaPopover value={task.due_date ? String(task.due_date).slice(0, 10) : null} onChange={azioni.onChangeDueDate}>
            <button type="button" className="rounded px-1 py-0.5 hover:bg-muted" aria-label={t("Cambia scadenza")}>{testoScadenza}</button>
          </ScadenzaPopover>
        ) : testoScadenza}
      </TableCell>
        ),
        stato: (
      <TableCell onClick={ferma}>
        <div className="flex items-center gap-1 whitespace-nowrap">
          <button
            type="button"
            className="rounded-md p-1 transition-colors hover:bg-muted"
            disabled={readOnly} onClick={onToggleComplete}
            title={isCompleted ? t("Riapri (torna a {stato})", { stato: t(nextStatus.label) }) : t("Segna come {stato}", { stato: t(nextStatus.label) })}
            aria-label={isCompleted ? t("Riapri attività") : t("Segna come {stato}", { stato: t(nextStatus.label) })}
          >
            {isCompleted
              ? <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              : <Circle className="h-4 w-4 text-muted-foreground group-hover:text-primary" />}
          </button>
          {azioni ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 hover:bg-muted" aria-label={t("Scegli lo stato")} title={t("Scegli lo stato")}>
                  <TaskStatusBadge status={task.status} statuses={statusOptions} compact />
                  <ChevronDown className="h-3.5 w-3.5 text-muted-foreground/70" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuLabel className="text-xs">{t("Sposta in")}</DropdownMenuLabel>
                {stati.map((s) => {
                  const tone = TASK_STATUS_TONE_CLASSES[s.tone] || TASK_STATUS_TONE_CLASSES.slate;
                  const corrente = s.value === task.status;
                  return (
                    <DropdownMenuItem key={s.value} disabled={corrente || s.stage === "blocked"} onSelect={() => azioni.onChangeStatus(s.value)} className="text-sm">
                      <span className={cn("mr-2 h-2 w-2 rounded-full", tone.dot)} />
                      {t(s.label)}
                      {corrente && <Check className="ml-auto h-3.5 w-3.5" />}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <TaskStatusBadge status={task.status} statuses={statusOptions} compact />
          )}
        </div>
      </TableCell>
        ),
      } as Record<string, React.ReactNode>)[k]}</Fragment>)}
      {/* Menu azioni riga */}
      <TableCell className="w-10 pr-2" onClick={ferma}>
        {azioni && (
          <DropdownMenu open={menu} onOpenChange={setMenu}>
            <DropdownMenuTrigger asChild>
              <button type="button" className="rounded-md p-1.5 text-muted-foreground opacity-60 transition-opacity hover:bg-muted hover:opacity-100 group-hover:opacity-100" aria-label={t("Altre azioni")} title={t("Altre azioni")}>
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onSelect={onSelect} className="text-sm"><Eye className="mr-2 h-4 w-4" /> {t("Apri dettaglio")}</DropdownMenuItem>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>{t("Sposta in")}</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>{stati.map(s=><DropdownMenuItem key={s.value} disabled={s.value===task.status||s.stage==="blocked"} onSelect={()=>azioni.onChangeStatus(s.value)}>{t(s.label)}</DropdownMenuItem>)}</DropdownMenuSubContent>
              </DropdownMenuSub>
              {azioni.onAssignToMe && (
                <DropdownMenuItem onSelect={azioni.onAssignToMe} className="text-sm"><UserPlus className="mr-2 h-4 w-4" /> {t("Assegna a me")}</DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs">{t("Rimanda")}</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => azioni.onPostpone(1)} className="text-sm"><CalendarClock className="mr-2 h-4 w-4" /> {t("A domani")}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => azioni.onPostpone(7)} className="text-sm"><CalendarClock className="mr-2 h-4 w-4" /> {t("Di una settimana")}</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={azioni.onDuplicate} className="text-sm"><Copy className="mr-2 h-4 w-4" /> {t("Duplica")}</DropdownMenuItem>
              <DropdownMenuItem onSelect={azioni.onDelete} className="text-sm text-destructive focus:text-destructive"><Trash2 className="mr-2 h-4 w-4" /> {t("Elimina")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </TableCell>
    </TableRow>
  );
}

