import type { ReactNode } from "react";
import { AlertCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

/** Each independent read can fail/retry without replacing valid sibling data. */
export function AdminReadPanel({ title, error, fetching, onRetry, children, skeletonClass = "h-24" }: {
  title: string; error: unknown; fetching: boolean; onRetry: () => void;
  children?: ReactNode; skeletonClass?: string;
}) {
  return <>
    {error ? <section role="alert" aria-label={`${title} non disponibile`} className="rounded-lg border border-orange-300 bg-orange-50/60 px-4 py-2.5 dark:border-orange-500/40 dark:bg-orange-500/10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2 text-sm">
          <AlertCircle aria-hidden="true" className="h-4 w-4 mt-0.5 shrink-0 text-orange-700 dark:text-orange-300" />
          <div><p className="font-medium">Impossibile aggiornare {title.toLocaleLowerCase("it-IT")}.</p>
            <p className="text-muted-foreground">{children ? "Sono mostrati gli ultimi dati disponibili." : "I dati non sono disponibili: non sono conteggi pari a zero."}</p>
          </div>
        </div>
        <Button type="button" variant="outline" size="sm" disabled={fetching} onClick={onRetry} aria-label={`Riprova ${title.toLocaleLowerCase("it-IT")}`}>
          <RefreshCw aria-hidden="true" className={`mr-2 h-4 w-4 ${fetching ? "animate-spin" : ""}`} />{fetching ? "Aggiornamento…" : "Riprova"}
        </Button>
      </div>
    </section> : null}
    {children || (!error && <div role="status" aria-label={`Caricamento ${title.toLocaleLowerCase("it-IT")}`}><Skeleton className={`${skeletonClass} w-full`} /></div>)}
  </>;
}
