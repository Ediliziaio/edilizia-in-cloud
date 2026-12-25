import type { ReactNode } from "react";

/** Un blocco titolato dei moduli di cantiere: titolo piccolo a sinistra, un dato a destra, il contenuto sotto.
 *  Lo usano il rapportino dell'ufficio e il rendiconto giornaliero, perché le due finestre si leggano uguali. */
export function Blocco({ titolo, destra, forte, children }: { titolo: string; destra?: string; forte?: boolean; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className={forte ? "text-[13px] font-bold text-[color:var(--blu)] dark:text-white" : "text-xs font-medium text-muted-foreground"}>{titolo}</p>
        {destra && <p className={forte ? "text-[13px] font-bold tabular-nums" : "text-xs tabular-nums text-muted-foreground"}>{destra}</p>}
      </div>
      {children}
    </div>
  );
}
