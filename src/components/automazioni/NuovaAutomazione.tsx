import { CalendarClock, ChevronRight, LayoutTemplate, Sparkles, Workflow, type LucideIcon } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type ModoNuova = "modello" | "parole" | "orario" | "zero";

const MODI: { modo: ModoNuova; icona: LucideIcon; nome: string; spiega: string }[] = [
  { modo: "modello", icona: LayoutTemplate, nome: "Da un modello pronto", spiega: "Scegli, controlla chi riceve cosa e accendi." },
  { modo: "parole", icona: Sparkles, nome: "Descrivila a parole", spiega: "Scrivi cosa ti serve: l'assistente prepara una bozza spenta." },
  { modo: "orario", icona: CalendarClock, nome: "Messaggio a orario fisso", spiega: "Per esempio ogni mattina alle 7, a tutti gli operai." },
  { modo: "zero", icona: Workflow, nome: "Disegnala da zero", spiega: "L'editor completo: partenza, condizioni, attese e azioni." },
];

/** La prima scelta di «Nuova automazione»: come si parte. Niente viene creato finché non si sceglie. */
export function NuovaAutomazione({ aperta, onChiudi, onScelta }: { aperta: boolean; onChiudi: () => void; onScelta: (modo: ModoNuova) => void }) {
  const t = useT();
  return (
    <Dialog open={aperta} onOpenChange={(o) => { if (!o) onChiudi(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("Come vuoi partire?")}</DialogTitle>
          <DialogDescription>{t("Niente parte finché non l'hai controllata.")}</DialogDescription>
        </DialogHeader>
        <div className="-mx-2 divide-y">
          {MODI.map(({ modo, icona: Icona, nome, spiega }) => (
            <button key={modo} type="button" onClick={() => onScelta(modo)}
              className="flex w-full items-center gap-3 rounded-md px-2 py-3 text-left hover:bg-muted/50">
              <Icona aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{t(nome)}</span>
                <span className="block text-[13px] text-muted-foreground">{t(spiega)}</span>
              </span>
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
