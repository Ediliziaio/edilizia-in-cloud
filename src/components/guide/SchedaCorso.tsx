import type { ReactNode } from "react";
import { ArrowRight, type LucideIcon } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

/** La scheda di un corso: copertina a tinta piena, titolo, di cosa parla, a che punto sei. */
export function SchedaCorso({ titolo, testo, tinta, icona: Icona, dettagli, avanzamento, invito, onApri }: {
  titolo: string; testo?: string; tinta: string; icona: LucideIcon; dettagli: ReactNode; avanzamento: number; invito: string; onApri: () => void;
}) {
  return (
    <button type="button" onClick={onApri} className="group flex h-full w-full flex-col overflow-hidden rounded-2xl border bg-card text-left shadow-sm transition hover:border-primary hover:shadow-md">
      <span className={cn("relative flex min-h-24 w-full items-end gap-3 overflow-hidden p-4 text-white", tinta)}>
        <Icona aria-hidden className="absolute -right-3 -top-3 h-28 w-28 opacity-15" />
        <Icona aria-hidden className="h-7 w-7 shrink-0" />
        <h3 className="relative text-lg font-bold leading-tight">{titolo}</h3>
      </span>
      <span className="flex w-full flex-1 flex-col gap-1.5 p-4">
        {testo && <span className="line-clamp-2 text-sm text-muted-foreground">{testo}</span>}
        <span className="text-xs text-muted-foreground">{dettagli}</span>
        <span className="mt-auto flex items-center justify-end gap-2 pt-2">
          {avanzamento > 0 && <Progress value={avanzamento} className="h-1.5 flex-1" aria-label={`Avanzamento: ${titolo}`} />}
          <span className="inline-flex items-center gap-1 text-sm font-semibold text-orange-700 dark:text-orange-300">{invito}<ArrowRight aria-hidden className="h-4 w-4" /></span>
        </span>
      </span>
    </button>
  );
}
