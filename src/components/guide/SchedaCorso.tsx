import type { ReactNode } from "react";
import { ArrowRight, type LucideIcon } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

/** La scheda di un corso: icona colorata, titolo, di cosa parla, a che punto sei. */
export function SchedaCorso({ titolo, testo, tinta, icona: Icona, dettagli, avanzamento, invito, onApri }: {
  titolo: string; testo?: string; tinta: string; icona: LucideIcon; dettagli: ReactNode; avanzamento: number; invito: string; onApri: () => void;
}) {
  return (
    <button type="button" onClick={onApri} className="group flex h-full w-full flex-col overflow-hidden rounded-2xl border bg-card text-left shadow-sm transition hover:border-primary hover:shadow-md">
      <span className="flex w-full items-center gap-3 px-4 pt-4">
        <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl", tinta)}>
          <Icona aria-hidden className="size-6" />
        </span>
        <span className="text-base font-bold leading-tight">{titolo}</span>
      </span>
      <span className="flex w-full flex-1 flex-col gap-3 p-4 pt-3">
        {testo && <span className="line-clamp-2 text-sm text-muted-foreground">{testo}</span>}
        <span className="mt-auto flex items-center flex-wrap justify-between gap-2 border-t pt-3">
          <span className="text-xs text-muted-foreground">{dettagli}</span>
          {avanzamento > 0 && <Progress value={avanzamento} className="h-1.5 flex-1" aria-label={`Avanzamento: ${titolo}`} />}
          <span className="inline-flex items-center gap-1 text-sm font-semibold text-orange-700 dark:text-orange-300">{invito}<ArrowRight aria-hidden className="h-4 w-4" /></span>
        </span>
      </span>
    </button>
  );
}
