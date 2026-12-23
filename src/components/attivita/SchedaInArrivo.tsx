import { Button } from "@/components/ui/button";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { FinestraLavoro } from "./FinestraLavoro";
import { TaskWorkspaceDialog } from "./TaskWorkspaceDialog";

const barra = "animate-pulse rounded bg-muted";

/** La scheda si apre subito, già della sua misura: mentre legge mostra la sagoma, e se non ci riesce lo dice in una finestra piccola. */
export function SchedaInArrivo({ errore, riprova, occupato, chiudi }: { errore?: string; riprova?: () => void; occupato?: boolean; chiudi: () => void }) {
  const t = useT();
  if (errore) return <FinestraLavoro stretta titolo={t("Dettagli attività")} chiudi={chiudi}>
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 px-4 py-5 text-sm">
      <p>{errore}</p>
      {riprova && <Button type="button" size="sm" variant="outline" disabled={occupato} onClick={riprova}>{t("Riprova")}</Button>}
    </div>
  </FinestraLavoro>;
  return <TaskWorkspaceDialog open expanded={false} chat={false} onOpenChange={aperta => { if (!aperta) chiudi(); }}>
    <DialogHeader className="sr-only">
      <DialogTitle>{t("Dettagli attività")}</DialogTitle>
      <DialogDescription>{t("Caricamento…")}</DialogDescription>
    </DialogHeader>
    <div role="status" aria-label={t("Caricamento…")} data-scheda-attesa className="grid gap-x-8 gap-y-6 px-6 pb-6 pt-16 lg:grid-cols-[minmax(0,1fr)_38%]">
      <div className="space-y-6">
        <div className={barra + " h-7 w-2/3"} />
        <div className="grid gap-4 sm:grid-cols-2">{[1, 2, 3, 4].map(n => <div key={n} className={barra + " h-5 w-4/5"} />)}</div>
        <div className={barra + " h-20"} />
      </div>
      <div className="space-y-4 max-lg:hidden">{[1, 2, 3].map(n => <div key={n} className={barra + " h-12"} />)}</div>
    </div>
  </TaskWorkspaceDialog>;
}
