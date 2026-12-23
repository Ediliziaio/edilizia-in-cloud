import type { ReactNode } from "react";

/** Riquadro della finestra utente: stesso titolo e stesso bordo per ogni gruppo di dati. */
export function Riquadro({ titolo, azione, children }: { titolo: string; azione?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-lg border bg-card p-3 sm:p-4">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">{titolo}</h3>
        {azione}
      </div>
      {children}
    </section>
  );
}
