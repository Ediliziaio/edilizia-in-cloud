import type { ReactNode } from "react";

/** Il titolo dei riquadri di nuova commessa e modifica: lo stesso di `QuoteCard`, per le schede che hanno una testata loro. */
export function TitoloRiquadro({ id, icona, children }: { id?: string; icona: ReactNode; children: ReactNode }) {
  return (
    <h3 id={id} className="flex min-w-0 items-center gap-2.5 text-[15px] font-bold text-slate-900 dark:text-foreground">
      <span data-ui="card-barra" aria-hidden="true" className="block h-4 w-1 shrink-0 rounded-sm bg-gradient-to-b from-orange-500 to-eic-amber" />
      <span aria-hidden="true" className="shrink-0 text-orange-500">{icona}</span>
      {children}
    </h3>
  );
}
