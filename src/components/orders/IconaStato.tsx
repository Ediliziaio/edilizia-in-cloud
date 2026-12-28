/** L'icona dello stato di un documento da controllare: lo stato si riconosce anche senza distinguere i colori. */
import { Ban, CheckCircle2, CircleDashed, Clock, PenLine, RotateCcw, XCircle, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const ICONE: Record<string, LucideIcon> = {
  inviato: Clock, attesa: Clock, ricontrollo: RotateCcw, approvato: CheckCircle2, confermato: CheckCircle2,
  rifiutato: XCircle, annullato: Ban, bozza: CircleDashed, firmata: PenLine,
};

export function IconaStato({ stato, className }: { stato: string; className?: string }) {
  const Icona = ICONE[stato];
  return Icona ? <Icona aria-hidden="true" className={cn("mr-1 h-3 w-3 shrink-0", className)} /> : null;
}
