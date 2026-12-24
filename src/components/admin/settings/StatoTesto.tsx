/** Uno stato scritto come testo con la sua icona: niente pillole. Rosso solo per ciò che non funziona. */
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const TONI = {
  attenzione: "font-medium text-orange-700 dark:text-orange-300",
  errore: "font-medium text-destructive",
};

export function StatoTesto({ icona: Icona, tono, children }: { icona?: LucideIcon; tono?: keyof typeof TONI; children: ReactNode }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs", tono ? TONI[tono] : "text-muted-foreground")}>
      {Icona && <Icona aria-hidden="true" className="h-3.5 w-3.5" />}{children}
    </span>
  );
}
