import React, { useState } from "react";
import { formattaQuantitaMovimento as fmt } from "@/lib/magazzino/quantitaMovimento";
import type { fabbisognoMateriale } from "@/lib/magazzino/riepiloghiMagazzino";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { MapPin, StickyNote, PackageCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { STATUS_CONFIG, clienteDellaMerce } from "@/types/warehouse";
import type { OrderItemStatus, WarehouseItem } from "@/types/warehouse";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface WarehouseSection {
  id: string;
  name: string;
}

interface WarehouseItemRowProps {
  preparation?: ReturnType<typeof fabbisognoMateriale> | null;
  item: WarehouseItem;
  isSelected: boolean;
  onToggleSelection: (itemId: string) => void;
  onStatusChange: (itemId: string, status: OrderItemStatus) => void;
  onUpdateNotes?: (itemId: string, notes: string | null) => void;
  onSelectItem: (item: WarehouseItem) => void;
  supplierName: string | null;
  stockMatch: { id: string; name: string; quantity: number } | null;
  isUpdating: boolean;
  isSupplierGroup: boolean;
  // M9 — dropdown sezione mobile
  sections?: WarehouseSection[];
  onSectionChange?: (itemId: string, sectionId: string | null) => void;
  readOnly?: boolean;
}

function ItemNotePopover({
  item,
  onUpdateNotes,
}: {
  item: WarehouseItem;
  onUpdateNotes?: (itemId: string, notes: string | null) => void;
}) {
  const t = useT();
  const [noteText, setNoteText] = useState(item.notes || "");
  const [open, setOpen] = useState(false);

  const handleSave = () => {
    onUpdateNotes?.(item.id, noteText.trim() || null);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (o) setNoteText(item.notes || ""); }}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={t("Nota per {nome}", { nome: item.name })} className="size-11 shrink-0 sm:size-6">
          <StickyNote className={cn("size-4", item.notes ? "text-orange-700 dark:text-orange-300" : "text-muted-foreground")} />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-3" align="end">
        <Textarea
          value={noteText}
          onChange={(e) => setNoteText(e.target.value)}
          placeholder={t("Aggiungi nota...")}
          aria-label={t("Nota")} className="min-h-[60px] text-base md:text-sm"
        />
        <div className="flex justify-end gap-2 mt-2">
          {item.notes && (
            <Button variant="ghost" size="sm" className="max-sm:min-h-11" onClick={() => { onUpdateNotes?.(item.id, null); setOpen(false); }}>
              {t("Cancella")}
            </Button>
          )}
          <Button size="sm" className="max-sm:min-h-11" onClick={handleSave}>{t("Salva")}</Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

const WarehouseItemRow = React.memo(function WarehouseItemRow({
  item,
  preparation,
  isSelected,
  onToggleSelection,
  onStatusChange,
  onUpdateNotes,
  onSelectItem,
  supplierName,
  stockMatch,
  isUpdating,
  isSupplierGroup,
  sections = [],
  onSectionChange,
  readOnly = false,
}: WarehouseItemRowProps) {
  const t = useT();
  const statusConfig = STATUS_CONFIG[item.status] ?? STATUS_CONFIG.da_ordinare;
  // Il consiglio serve finché c'è da comprare: a merce arrivata l'articolo di magazzino lo ha già creato la bolla.
  const nota = item.stock_item_id ? t("Quantità da verificare")
    : item.status === "da_ordinare" ? t("Associa un articolo per verificare prenotazioni e prelievi") : null;

  return (
    <div
      className={cn(
        "flex flex-col gap-2 rounded border bg-background p-2.5 cursor-pointer hover:bg-muted/40 transition-colors sm:flex-row sm:items-center sm:justify-between sm:py-1.5",
        isSelected && "ring-1 ring-primary"
      )}
      onClick={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest('[role="checkbox"]') || target.closest('[role="combobox"]') || target.closest('[data-radix-collection-item]')) return;
        onSelectItem(item);
      }}
    >
      <div className="flex items-start gap-2 min-w-0 flex-1 sm:items-center sm:gap-3">
        {!readOnly && (
          <Checkbox
            checked={isSelected}
            onCheckedChange={() => onToggleSelection(item.id)}
            // Mobile no: la selezione multipla è lavoro da scrivania.
            className="mt-0.5 sm:mt-0 max-sm:hidden"
          />
        )}
        <span className="w-[76px] shrink-0 text-right text-sm font-medium leading-snug tabular-nums sm:w-[88px]">
          {fmt(Number(item.quantity ?? 0))} <span className="text-xs font-normal text-muted-foreground">{item.unita_misura ?? ""}</span>
        </span>
        {/* Da 1024px nome, fornitore e quantità della commessa su una riga sola, in colonna fra una riga e l'altra. */}
        <div className="min-w-0 flex-1 lg:grid lg:grid-cols-[minmax(0,1.7fr)_minmax(0,0.9fr)_minmax(0,1.2fr)] lg:items-center lg:gap-4">
          <div className="flex flex-wrap items-center gap-1.5 lg:min-w-0 lg:flex-nowrap">
            <p className="min-w-0 flex-1 text-sm font-semibold leading-snug text-foreground lg:truncate" title={item.name}>
              {item.name}
            </p>
            {stockMatch && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Badge variant="outline" className="bg-green-50 text-green-700 dark:bg-green-900/20 dark:text-green-400 text-xs shrink-0 gap-1">
                    <PackageCheck className="h-3 w-3" />
                    {t("{n} in giacenza", { n: fmt(stockMatch.quantity) })}
                  </Badge>
                </TooltipTrigger>
                <TooltipContent>
                  {t("Giacenza fisica dell’articolo associato: {nome} ({quantita} {unita}). Include le quantità impegnate per altre commesse.", { nome: stockMatch.name, quantita: fmt(stockMatch.quantity), unita: item.unita_misura ?? "" })}
                </TooltipContent>
              </Tooltip>
            )}
          </div>
          {preparation ? <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4 lg:order-3 lg:mt-0 lg:flex lg:min-w-0 lg:flex-wrap lg:gap-x-3 lg:gap-y-0" aria-label={t("Quantità commessa {name}", { name: String(item.name ?? "") })}>
            {[["Previsti", preparation.previsti],["Prenotati",preparation.impegnato],["Fuori deposito",preparation.fuori],["Da coprire",preparation.daCoprire]].map(([label, quantity]) => <div key={label} className="lg:flex lg:items-baseline lg:gap-1 lg:whitespace-nowrap"><dt className="text-muted-foreground">{t(String(label))}</dt><dd className="font-semibold tabular-nums">{fmt(Number(quantity))} {item.unita_misura ?? ""}</dd></div>)}
          </dl> : nota && <p className="mt-1 text-xs text-muted-foreground lg:order-3 lg:mt-0 lg:truncate" title={nota}>{nota}</p>}
          {(supplierName || (isSupplierGroup && item.order.order_code)) && (
            <p className="truncate text-xs text-muted-foreground lg:order-2 lg:min-w-0">
              {isSupplierGroup
                ? [item.order.order_code || t("Ordine"), clienteDellaMerce(item.order)].filter(Boolean).join(" · ")
                : supplierName}
            </p>
          )}
        </div>
      </div>

      {/* Mobile: zona e stato sulla stessa riga (prima due righe, con la zona
          sotto il nome): ogni articolo passava da ~145 a ~90px. */}
      <div className="flex w-full flex-wrap items-center justify-between gap-2 pl-8 sm:flex-nowrap sm:w-auto sm:justify-end sm:pl-0 sm:shrink-0 max-sm:pl-0" onClick={(e) => e.stopPropagation()}>
        {!readOnly && <ItemNotePopover item={item} onUpdateNotes={onUpdateNotes} />}
        {!readOnly && onSectionChange && sections.length > 0 && (
          <Select
            value={item.section_id || "__none__"}
            onValueChange={(val) => onSectionChange(item.id, val === "__none__" ? null : val)}
          >
            <SelectTrigger aria-label={t("Zona")} className="h-11 min-w-0 flex-1 gap-1 border-dashed text-sm sm:hidden">
              <MapPin className="h-3 w-3 shrink-0 text-muted-foreground" />
              <span className="truncate">{sections.find((z) => z.id === item.section_id)?.name ?? t("Zona")}</span>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">{t("Nessuna zona")}</SelectItem>
              {sections.map((z) => (
                <SelectItem key={z.id} value={z.id}>{z.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {readOnly ? (
          <Badge
            variant="outline"
            className={cn(
              "min-w-[132px] justify-center border text-xs font-semibold",
              statusConfig.bgColor,
              statusConfig.color,
            )}
          >
            {t(statusConfig.label)}
          </Badge>
        ) : (
          <Select
            value={item.status}
            onValueChange={(value) => onStatusChange(item.id, value as OrderItemStatus)}
            disabled={isUpdating}
          >
            <SelectTrigger
              aria-label={t("Stato di {nome}", { nome: item.name })}
              className={cn(
                "h-11 min-w-[150px] flex-1 border text-sm font-semibold sm:h-8 sm:w-[156px] sm:flex-none sm:text-xs [&>span]:line-clamp-1",
                onSectionChange && sections.length > 0 && "max-sm:basis-full",
                statusConfig.bgColor,
                statusConfig.color
              )}
            >
              <span className="truncate">{t(statusConfig.label)}</span>
            </SelectTrigger>
            <SelectContent>
              {Object.entries(STATUS_CONFIG).map(([status, config]) => (
                <SelectItem key={status} value={status}>
                  {t(config.label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
    </div>
  );
});

export default WarehouseItemRow;
