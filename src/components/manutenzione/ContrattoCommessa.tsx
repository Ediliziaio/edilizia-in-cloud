// src/components/manutenzione/ContrattoCommessa.tsx
// Il contratto di una commessa «Manutenzioni», con i canoni da fatturare e il conto dell'anno.
// Quello che non c'è non occupa spazio.
import { useState } from "react";
import { FileText, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CanoniDaFatturare } from "@/components/manutenzione/CanoniDaFatturare";
import { RinnovaContrattoDialog } from "@/components/manutenzione/RinnovaContrattoDialog";
import { useCanoniDaFatturare, useCopertura } from "@/hooks/useContrattoManutenzione";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { canoneAllAnno, dataIt, statoRinnovo, type ContoMacro, type ContrattoManutenzione } from "@/lib/manutenzione/contratto";
import { formattaEuro } from "@/lib/orders/commesseGenerali";
import { cn } from "@/lib/utils";

const STATI: Record<string, string> = { sospeso: "Sospeso", terminato: "Cessato" };

export function ContrattoCommessa({ macroId, contratto: c, unaCosa, conto, anno, onModifica }: {
  macroId: string; contratto: ContrattoManutenzione | null;
  /** Una manutenzione qualsiasi della commessa: serve a contare le visite usate. */
  unaCosa: string | null; conto: ContoMacro | null; anno: number; onModifica?: () => void;
}) {
  const t = useT();
  const permissions = usePermissions();
  const oggi = new Date().toLocaleDateString("en-CA");
  const soldi = !!permissions.canViewCosts;
  const { data: canoni = [] } = useCanoniDaFatturare(macroId, !!permissions.canViewBilling);
  const { data: copertura } = useCopertura(unaCosa, !!c && c.stato === "attivo");
  const [rinnova, setRinnova] = useState(false);
  if (!c && canoni.length === 0 && !conto) return null;

  const rinnovo = c ? statoRinnovo(c, oggi) : null;
  // Le cifre si leggono in euro tondi: il margine si fa su quelle, così il conto torna a occhio.
  const margine = conto ? Math.round(conto.canoni) + Math.round(conto.extra) - Math.round(conto.costi) : 0;
  const annuo = c && soldi ? canoneAllAnno(c) : 0;

  return (
    <section aria-labelledby="contratto-manutenzioni" className="generale-panel generale-tinta generale-tinta--verde divide-y overflow-hidden">
      <h2 id="contratto-manutenzioni" className="generale-tinta-testa text-sm font-semibold"><span className="generale-section-icon"><FileText aria-hidden="true" /></span>{t("Contratto")}</h2>
      {c && (
        <div className="flex items-center gap-2 px-4 py-2.5 max-sm:px-3">
          <div className="min-w-0 flex-1 text-sm">
            <p className="truncate font-semibold">{c.nome_contratto}{STATI[c.stato ?? ""] && <span className="font-normal text-muted-foreground"> · {t(STATI[c.stato!])}</span>}</p>
            <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
              {annuo > 0 && <span>{t("{importo} all'anno", { importo: formattaEuro(annuo) })}</span>}
              {c.data_scadenza && <span className={cn(rinnovo === "scaduto" && "font-medium text-red-700", rinnovo === "vicino" && "font-medium text-amber-700")}>
                {rinnovo === "scaduto" ? t("Scaduto il {data}", { data: dataIt(c.data_scadenza) }) : t("Fino al {data}", { data: dataIt(c.data_scadenza) })}
              </span>}
              {copertura && copertura.contratto_id === c.id && (copertura.comprese === null
                ? copertura.usate > 0 && <span>{copertura.usate === 1 ? t("1 visita compresa fatta quest'anno") : t("{n} visite comprese fatte quest'anno", { n: copertura.usate })}</span>
                : <span className={copertura.compreso ? undefined : "font-medium text-amber-700"}>{t("Visite comprese: {usate} usate su {comprese}", { usate: copertura.usate, comprese: copertura.comprese })}</span>)}
            </p>
          </div>
          {onModifica && rinnovo && soldi && <Button size="sm" variant="outline" className="h-8 shrink-0" onClick={() => setRinnova(true)}>{t("Rinnova")}</Button>}
          {onModifica && <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label={t("Modifica contratto")} onClick={onModifica}><Pencil className="h-4 w-4" aria-hidden="true" /></Button>}
        </div>
      )}
      <CanoniDaFatturare canoni={canoni} />
      {conto && (
        <p className="flex flex-wrap gap-x-4 gap-y-1 px-4 py-2.5 text-sm tabular-nums max-sm:px-3 max-sm:text-xs">
          <span className="text-muted-foreground">{anno}</span>
          <span>{t("Canoni fatturati {importo}", { importo: formattaEuro(conto.canoni) })}</span>
          {conto.extra > 0 && <span>{t("Interventi a pagamento {importo}", { importo: formattaEuro(conto.extra) })}</span>}
          <span>{t("Costi {importo}", { importo: formattaEuro(conto.costi) })}</span>
          <span className={cn("font-semibold", margine < 0 && "text-red-700")}>{t("Margine {importo}", { importo: formattaEuro(margine) })}</span>
        </p>
      )}
      {rinnova && c && <RinnovaContrattoDialog contratto={c} onClose={() => setRinnova(false)} />}
    </section>
  );
}
