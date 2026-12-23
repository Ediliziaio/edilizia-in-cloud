import { useDraggable } from "@dnd-kit/core";
import { format } from "date-fns";
import { Calendar, FileText, GripVertical, StickyNote, User } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { getDaysUntilPosa, isItemUrgent, isItemCritical, isItemOverdue, getUrgencyLabel, STATUS_CONFIG, clienteDellaMerce } from "@/types/warehouse";
import { formattaQuantitaMovimento } from "@/lib/magazzino/quantitaMovimento";
import type { WarehouseItem } from "@/types/warehouse";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

interface WarehouseKanbanCardProps {
  item: WarehouseItem;
  supplierName?: string | null;
  onSelect?: (item: WarehouseItem) => void;
  isSelected?: boolean;
  onToggleSelection?: (itemId: string) => void;
  readOnly?: boolean;
}

export default function WarehouseKanbanCard({ item, supplierName, onSelect, isSelected = false, onToggleSelection, readOnly = false }: WarehouseKanbanCardProps) {
  const t = useT();
  const {
    attributes,
    listeners,
    setNodeRef,
    isDragging,
  } = useDraggable({ id: item.id, disabled: readOnly });

  const daysUntil = getDaysUntilPosa(item);
  const isUrgent = isItemUrgent(item);
  const isCritical = isItemCritical(item);
  const overdue = isItemOverdue(item);

  const customerName = clienteDellaMerce(item.order);
  const expectedDate = item.order.expected_date || item.order.work_start_date;
  const formattedDate = expectedDate
    ? format(new Date(expectedDate), "d MMM", { locale: dateFnsCampo() })
    : null;

  const config = STATUS_CONFIG[item.status] ?? STATUS_CONFIG.da_ordinare;

  return (
    <Card
      ref={setNodeRef}
      onClick={() => onSelect?.(item)}
      className={cn(
        "cursor-pointer border-l-4 transition-all hover:border-primary/40 hover:bg-slate-50 hover:shadow-sm",
        isDragging && "opacity-50 shadow-lg rotate-1",
        isSelected && "ring-2 ring-primary bg-primary/5",
        isCritical && "border-l-destructive",
        isUrgent && !isCritical && "border-l-amber-500",
        !isUrgent && !isCritical && config.color === "text-amber-600" && "border-l-amber-400",
        !isUrgent && !isCritical && config.color === "text-blue-600" && "border-l-blue-400",
        !isUrgent && !isCritical && config.color === "text-indigo-600" && "border-l-indigo-400",
        !isUrgent && !isCritical && config.color === "text-green-600" && "border-l-green-400",
        !isUrgent && !isCritical && config.color === "text-purple-600" && "border-l-purple-400",
        !isUrgent && !isCritical && config.color === "text-muted-foreground" && "border-l-muted-foreground/40",
      )}
    >
      <CardContent className="space-y-2 p-2.5">
        <div className="flex items-start gap-2">
          {!readOnly && onToggleSelection && (
            <Checkbox
              checked={isSelected}
              onCheckedChange={() => onToggleSelection(item.id)}
              onClick={(e) => e.stopPropagation()}
              className="shrink-0"
            />
          )}
          {!readOnly && (
            <div
              {...attributes}
              {...listeners}
              className="mt-0.5 shrink-0 cursor-grab text-muted-foreground/40 hover:text-muted-foreground active:cursor-grabbing"
              onClick={(e) => e.stopPropagation()}
            >
              <GripVertical className="h-4 w-4" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-sm font-semibold leading-snug" title={item.name}>{item.name}</p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <span className="text-xs tabular-nums text-muted-foreground">
                {[formattaQuantitaMovimento(Number(item.quantity ?? 0)), item.unita_misura || "pz"].join(" ")}
              </span>
              {(isUrgent || isCritical || overdue) && daysUntil !== null && (
                <Badge
                  variant={overdue || isCritical ? "destructive" : "default"}
                  className={cn(
                    "shrink-0 px-1.5 py-0 text-[10px]",
                    !isCritical && !overdue && "bg-amber-500 text-white hover:bg-amber-600"
                  )}
                >
                  {overdue ? t("{valore}g ritardo", { valore: Math.abs(daysUntil) }) : getUrgencyLabel(daysUntil)}
                </Badge>
              )}
              {item.notes && (
                <Badge variant="outline" className="gap-1 px-1.5 py-0 text-[10px] text-amber-700">
                  <StickyNote className="h-3 w-3" aria-hidden="true" />
                  {t("note")}
                </Badge>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-1 text-xs text-muted-foreground">
          {customerName && (
            <span className="flex items-center gap-1.5">
              <User className="h-3 w-3 shrink-0" />
              <span className="truncate font-medium text-foreground/80">{customerName}</span>
            </span>
          )}
          {(item.order.order_code || supplierName) && (
            <span className="flex items-center gap-1.5">
              <FileText className="h-3 w-3 shrink-0" />
              <span className="truncate">
                {item.order.order_code ?? ""}
                {item.order.order_code && supplierName ? " · " : ""}
                {supplierName ?? ""}
              </span>
            </span>
          )}
        </div>

        {formattedDate && (
          <div className="flex items-center justify-between gap-2 border-t pt-2 text-xs">
            <span className="text-muted-foreground">{t("Lavori")}</span>
            <span className={cn("flex items-center gap-1 font-medium", overdue && "text-destructive")}>
              <Calendar className="h-3 w-3" />
              {formattedDate}
            </span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
