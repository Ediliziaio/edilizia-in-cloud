import React from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Trash2, LifeBuoy, Lock, ArrowUp, ArrowDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { IconPicker } from "./IconPicker";
import { ColorPicker } from "./ColorPicker";
import type { OrderStatus } from "@/components/orders/OrderProgressTracker";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface StatusItemProps {
  status: OrderStatus;
  onUpdate: (id: string, updates: Partial<OrderStatus>) => void;
  onDelete: (id: string) => void;
  canDelete: boolean;
  disabled?: boolean;
  usedBy?: number;
  deletionBlocked?: string;
  onMove?: (id: string, direction: -1 | 1) => void;
  isFirst?: boolean;
  isLast?: boolean;
  mostraIcona?: boolean;
  maxNameLength?: number;
}

export function StatusItem({ status, onUpdate, onDelete, canDelete, disabled = false, usedBy, deletionBlocked, onMove, isFirst, isLast, mostraIcona = true, maxNameLength = 50 }: StatusItemProps) {
  const t = useT();
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: status.id, disabled });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const isSupportPhase = status.is_support_phase === true;
  // Lo stato Assistenza non è eliminabile mai.
  const deleteEnabled = canDelete && !isSupportPhase && !deletionBlocked && !disabled;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        // Da computer tutto su una riga (25/11/2026): il cestino andava a capo e ogni fase occupava due righe.
        "flex flex-wrap items-center gap-x-1 gap-y-2 rounded-lg border bg-card p-3 sm:flex-nowrap sm:gap-x-2 sm:px-2.5 sm:py-2",
        isDragging && "shadow-lg opacity-90 z-50",
        isSupportPhase && "border-orange-200 bg-orange-50/40 dark:border-orange-500/40 dark:bg-orange-500/10"
      )}
    >
      {/* Drag handle */}
      <button
        type="button"
        disabled={disabled}
        aria-label={t("Trascina per riordinare")}
        className="cursor-grab active:cursor-grabbing text-muted-foreground hover:text-foreground transition-colors"
        {...attributes}
        {...listeners}
      >
        <GripVertical className="h-5 w-5" />
      </button>

      {/* Position badge */}
      <div
        className="w-8 h-8 rounded-full flex items-center justify-center text-white text-sm font-medium shrink-0"
        style={{ backgroundColor: status.color }}
      >
        {(status.position ?? 0) + 1}
      </div>

      {/* Status name input */}
      <Input
        disabled={disabled}
        value={status.name}
        onChange={(e) => onUpdate(status.id, { name: e.target.value })}
        className="min-w-[8rem] flex-1 basis-32 sm:min-w-0 sm:basis-40"
        placeholder={t("Nome stato")}
        aria-label={t("Nome dello stato {n}", { n: (status.position ?? 0) + 1 })}
        maxLength={maxNameLength}
      />

      {usedBy != null && <Badge variant="secondary" className="shrink-0 whitespace-nowrap text-[11px] font-normal">{usedBy} {usedBy === 1 ? t("commessa") : t("commesse")}</Badge>}

      {onMove && <div className="flex items-center gap-0.5">
        <Button size="icon" variant="ghost" className="h-8 w-8" disabled={disabled || isFirst} onClick={() => onMove(status.id, -1)} aria-label={t("Sposta su {name}", { name: String(status.name ?? "") })}><ArrowUp className="h-3.5 w-3.5" /></Button>
        <Button size="icon" variant="ghost" className="h-8 w-8" disabled={disabled || isLast} onClick={() => onMove(status.id, 1)} aria-label={t("Sposta giù {name}", { name: String(status.name ?? "") })}><ArrowDown className="h-3.5 w-3.5" /></Button>
      </div>}

      {isSupportPhase && (
        <TooltipProvider delayDuration={150}>
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge
                variant="outline"
                className="shrink-0 gap-1 whitespace-nowrap border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300"
              >
                <LifeBuoy className="h-3 w-3" />
                {t("Stato Assistenza")}
              </Badge>
            </TooltipTrigger>
            <TooltipContent side="top" className="max-w-xs">
              {t("Quando apri un ticket di assistenza per una commessa, la commessa passa da sola a questo stato. Puoi rinominarlo, non eliminarlo.")}
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )}

      {/* Icon picker */}
      {mostraIcona && <IconPicker
        value={status.icon ?? "Circle"}
        onChange={(icon) => onUpdate(status.id, { icon })}
        color={status.color}
      />}

      {/* Color picker */}
      <ColorPicker
        value={status.color}
        onChange={(color) => onUpdate(status.id, { color })}
      />

      {/* Delete button */}
      <TooltipProvider delayDuration={150}>
        <Tooltip>
          <TooltipTrigger asChild>
            <span>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => deleteEnabled && onDelete(status.id)}
                disabled={!deleteEnabled}
              aria-label={isSupportPhase ? t("Lo stato Assistenza non si può eliminare") : t("Elimina lo stato {name}", { name: String(status.name ?? "") })}
                className={cn(
                  "h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive",
                  !deleteEnabled && "opacity-50 cursor-not-allowed"
                )}
              >
                {isSupportPhase ? <Lock className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
              </Button>
            </span>
          </TooltipTrigger>
          {!deleteEnabled && (
            <TooltipContent side="top">
              {isSupportPhase
                ? t("Lo stato Assistenza è obbligatorio e non si può eliminare")
                : deletionBlocked || t("Servono almeno 2 stati")}
            </TooltipContent>
          )}
        </Tooltip>
      </TooltipProvider>
    </div>
  );
}
