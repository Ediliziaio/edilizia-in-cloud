/**
 * La scheda di un collegamento personale (Google, Outlook, Apple, caselle email): un solo aspetto per tutti.
 *
 * Fino al 22/12/2026 nel profilo ogni servizio aveva il suo: tre etichette diverse per dire «non collegato»,
 * pulsanti larghi o stretti, istruzioni sempre aperte. Qui: icona, nome, stato e un'azione a destra; il resto
 * (dettagli, moduli) sta sotto solo quando serve.
 */
import { Children, type ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export type TonoStato = "attivo" | "attenzione" | "spento";

const TONI: Record<TonoStato, { riquadro: string; punto: string }> = {
  attivo: {
    riquadro: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300",
    punto: "bg-emerald-600",
  },
  attenzione: {
    riquadro: "border-orange-300 bg-orange-50 text-orange-900 dark:border-orange-800 dark:bg-orange-950/40 dark:text-orange-200",
    punto: "bg-orange-600",
  },
  spento: { riquadro: "border-border bg-muted/50 text-foreground/75", punto: "bg-muted-foreground/60" },
};

/** Lo stato in parole, con un punto colorato: mai solo il colore. */
export function EtichettaStato({ tono, children }: { tono: TonoStato; children: ReactNode }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium", TONI[tono].riquadro)}>
      <span aria-hidden="true" className={cn("size-1.5 rounded-full", TONI[tono].punto)} />
      {children}
    </span>
  );
}

/** Un problema da sistemare: cosa è successo e il pulsante per rimediare. */
export function AvvisoDaSistemare({ titolo, children, azione }: { titolo: ReactNode; children?: ReactNode; azione?: ReactNode }) {
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-orange-300 bg-orange-50 p-3 text-orange-950 dark:border-orange-800 dark:bg-orange-950/30 dark:text-orange-100">
      <div className="min-w-0 flex-1 basis-56">
        <p className="text-sm font-medium">{titolo}</p>
        {children && <p className="mt-0.5 text-sm opacity-90">{children}</p>}
      </div>
      {azione}
    </div>
  );
}

export function SchedaCollegamento({ icona, titolo, descrizione, stato, azione, caricamento, children }: {
  icona: ReactNode;
  titolo: string;
  descrizione: ReactNode;
  stato?: ReactNode;
  azione?: ReactNode;
  caricamento?: boolean;
  children?: ReactNode;
}) {
  // Un figlio spento (`condizione && …`) non deve lasciare una striscia vuota.
  const haDettagli = Children.toArray(children).length > 0;
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-1 basis-64 items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg border bg-white">{icona}</span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h3 className="text-base font-semibold leading-6">{titolo}</h3>
              {caricamento ? <Skeleton className="h-5 w-24 rounded-full" /> : stato}
            </div>
            <p className="break-words text-sm text-muted-foreground">{descrizione}</p>
          </div>
        </div>
        {!caricamento && azione && <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:[&>button]:flex-1">{azione}</div>}
      </div>
      {!caricamento && haDettagli && <div className="mt-4 space-y-4 border-t pt-4">{children}</div>}
    </Card>
  );
}
