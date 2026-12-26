import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface VoceLinguetta<T extends string> {
  id: T;
  nome: string;
  icona?: ReactNode;
  /** Quanti ce ne sono: si vede anche a zero, così si sa che lì non c'è niente. */
  quanti?: number;
}

/**
 * I filtri a linguette coi conteggi, come nel SAL (`.sal-viste`): si vede subito quanti ce ne sono per ogni
 * voce, senza aprire una tendina. Se sono tante vanno a capo, non si nascondono.
 */
export function LinguetteFiltro<T extends string>({ label, voci, scelta, onScegli, className }: {
  label: string;
  voci: readonly VoceLinguetta<NoInfer<T>>[];
  scelta: T;
  onScegli: (id: NoInfer<T>) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn("flex w-fit max-w-full flex-wrap gap-0.5 rounded-lg bg-muted p-0.5", className)}>
      {voci.map((v) => {
        const attiva = v.id === scelta;
        return (
          <button key={v.id} type="button" aria-pressed={attiva} onClick={() => onScegli(v.id)}
            className={cn(
              "tap-compact inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:px-2.5",
              attiva ? "bg-background font-semibold text-foreground shadow-sm" : "font-medium text-muted-foreground hover:text-foreground",
            )}>
            {v.icona}
            {v.nome}
            {v.quanti != null && <span className="tabular-nums">{v.quanti}</span>}
          </button>
        );
      })}
    </div>
  );
}
