import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

/** L'elenco sta arrivando: righe alte come quelle vere, così la pagina non salta. `nudo` = dentro un riquadro che ha già la cornice. */
export function ElencoInArrivo({ nudo }: { nudo?: boolean }) {
  const t = useT();
  return <div role="status" aria-label={t("Caricamento attività…")} className={cn("divide-y overflow-hidden", nudo ? "border-t" : "rounded-xl border bg-card")}>
    {Array.from({ length: 6 }, (_, i) => <div key={i} className="flex h-11 items-center px-3"><span className="h-3 w-1/3 animate-pulse rounded bg-muted" /></div>)}
  </div>;
}

export function ErroreElenco({ riprova }: { riprova: () => void }) {
  const t = useT();
  return <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/30 px-4 py-3 text-sm">
    <p>{t("Non riesco a caricare le attività. Non significa che siano assenti.")}</p>
    <Button size="sm" variant="outline" onClick={riprova}>{t("Riprova")}</Button>
  </div>;
}
