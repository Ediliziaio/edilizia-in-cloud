import { AlertCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
export interface CompanyReadIssue { id: string; label: string; error: unknown; fetching?: boolean; retry: () => unknown }
export function CompanyReadNotice({ sources, legacyUsers = false }: { sources: CompanyReadIssue[]; legacyUsers?: boolean }) {
  const failed = sources.filter(source => source.error);
  if (!failed.length && !legacyUsers) return null;
  const retrySources = failed.length ? failed : sources.filter(source => source.id === "users");
  return <div role="status" aria-label="Disponibilità dei dati aziende" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/50 px-4 py-3 dark:bg-amber-950/20">
    <div className="flex min-w-0 items-start gap-2 text-sm">
      <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
      <div>{failed.length > 0 && <p>Dati non disponibili: {failed.map(source => source.label).join(", ")}.</p>}
        <p className="text-xs text-muted-foreground">{legacyUsers ? "È disponibile solo il totale utenti: staff e clienti non sono separati." : "N/D indica un dato non disponibile, non un valore pari a zero."}</p>
      </div>
    </div>
    <Button type="button" size="sm" variant="outline" disabled={retrySources.some(source => source.fetching)} onClick={() => retrySources.forEach(source => { void source.retry(); })} aria-label="Riprova dati aziende non disponibili"><RefreshCw className="mr-2 h-3.5 w-3.5" aria-hidden="true" />Riprova</Button>
  </div>;
}
