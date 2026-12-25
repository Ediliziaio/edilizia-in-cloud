// Il margine accanto ai totali, sempre in vista per chi ha i permessi «Costi» e «Margini» (25/12/2026).
// È lo stesso conto del passo Economia: qui non si calcola niente di nuovo.
import { useDeferredValue, useMemo } from "react";
import { useAnalisiCostiPreventivo } from "@/hooks/useAnalisiCostiPreventivo";
import { formatEuro } from "@/lib/computo/computoStrutturato";
import { analizzaEconomia } from "@/lib/computo/economiaComputo";
import type { BozzaComputo } from "@/lib/computo/editorNativo";
import type { AnalisiCosti } from "@/lib/preventivi/analisiCosti";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

type Props = { bozza: BozzaComputo; ambito?: { companyId: string; draftId: string } };

/** Si monta solo per chi vede i margini: senza permesso i costi non si leggono nemmeno. */
export function MargineDocumento({ bozza, ambito }: Props) {
  return ambito ? <ConAnalisi bozza={bozza} ambito={ambito} /> : <Valore bozza={bozza} />;
}

function ConAnalisi({ bozza, ambito }: Required<Props>) {
  const dati = useAnalisiCostiPreventivo({ companyId: ambito.companyId, tipo: "computo", id: ambito.draftId });
  return <Valore bozza={bozza} analisiCosti={dati.analisi} pronta={!dati.attesa && !dati.errore} />;
}

function Valore({ bozza, analisiCosti, pronta = true }: { bozza: BozzaComputo; analisiCosti?: AnalisiCosti; pronta?: boolean }) {
  const t = useT();
  // Con centinaia di voci il conto segue la scrittura, non la rallenta.
  const ferma = useDeferredValue(bozza);
  const { margine, marginePerc, vociSenzaCosto } = useMemo(() => analizzaEconomia(ferma, analisiCosti), [ferma, analisiCosti]);
  const noto = pronta && margine != null;
  const motivo = vociSenzaCosto ? t("Voci senza costo: {n}. Il margine compare quando i costi ci sono tutti.", { n: vociSenzaCosto }) : t("Il margine compare quando prezzi e costi ci sono tutti.");
  return <div className="flex min-w-0 items-baseline gap-1.5 max-sm:flex-col max-sm:gap-0" title={noto ? t("Margine su tutto il computo, costi compresi quelli del passo Economia") : pronta ? motivo : undefined}>
    <dt className="text-[11px] text-muted-foreground">{t("Margine")}</dt>
    <dd className={cn("whitespace-nowrap text-sm font-medium", !noto ? "font-normal text-muted-foreground"
      : (marginePerc ?? 0) < 10 ? "text-red-700 dark:text-red-400" : (marginePerc ?? 0) < 20 ? "text-orange-800 dark:text-orange-300" : "text-emerald-700 dark:text-emerald-400")}>
      {!pronta ? "…" : !noto ? t("non disponibile")
        : <>{formatEuro(margine)} €{marginePerc != null && ` · ${marginePerc.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%`}</>}
    </dd>
  </div>;
}
