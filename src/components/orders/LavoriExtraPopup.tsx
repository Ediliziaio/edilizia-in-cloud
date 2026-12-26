/**
 * «Lavori extra e varianti» accanto ad «Assegna» nelle Lavorazioni (06/11/2026, Florin): un popup al posto del
 * salto a Economia → Documenti. Dentro c'è la stessa sezione delle varianti (bozza, PDF, link di firma, stato);
 * quando il cliente accetta, il lavoro extra diventa una fase con le sue sottofasi (variante_crea_lavori).
 */
import { AperturaFaseExtra } from "./aperturaFaseExtra";
import { useState, useContext } from "react";
import { GitBranch } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { OdVSection } from "./OdVSection";
import type { VariationContext } from "./VariationEditor";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function LavoriExtraPopup({ orderId, companyId, context, onArea, onOpenDocuments, className }: {
  orderId: string;
  companyId: string;
  context?: VariationContext;
  onArea?: (area:"sal"|"fatture"|"cronoprogramma")=>void;
  onOpenDocuments?: () => void;
  className?: string;
}) {
  const t = useT();
  const apriFase = useContext(AperturaFaseExtra);
  const [aperto, setAperto] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" className={className ?? "min-h-9 font-semibold"} onClick={() => setAperto(true)}>
        <GitBranch className="mr-1 h-4 w-4" />{t("Lavori extra")}
      </Button>
      <Dialog open={aperto} onOpenChange={setAperto}>
        <DialogContent onInteractOutside={event => event.preventDefault()} className="flex max-h-[94dvh] flex-col gap-0 overflow-hidden p-0 sm:w-[96vw] sm:max-w-[1440px]">
          <DialogHeader className="shrink-0 border-b px-5 py-3 pr-12 text-left">
            <DialogTitle>{t("Lavori extra della commessa")}</DialogTitle>
            <DialogDescription>
              {t("Scrivi il lavoro extra, fallo firmare e segui la sua fase in cantiere.")}
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-5">
          {aperto && <OdVSection onArea={onArea ? area=>{setAperto(false);onArea(area);} : undefined} onFase={apriFase ? id => { setAperto(false); apriFase(id); } : undefined} key={orderId} orderId={orderId} companyId={companyId} context={context} onOpenDocuments={onOpenDocuments ? () => { setAperto(false); onOpenDocuments(); } : undefined} />}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
