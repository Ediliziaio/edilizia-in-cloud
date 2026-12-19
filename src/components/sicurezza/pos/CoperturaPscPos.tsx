import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { CoperturaPsc } from "../../../../supabase/functions/_shared/posCoperturaPsc";

/** Dice quali pagine del PSC sono entrate nell'analisi e quali vanno ancora guardate. */
export function CoperturaPscPos({ copertura: c }: { copertura: CoperturaPsc }) {
  const t = useT();
  return <div className="space-y-1">
    <p className="font-medium">{t("PSC · revisione {revisione}", { revisione: c.revisione })}</p>
    <p className="break-words">{c.escluse
      ? t("Analizzate le pagine {usate}; non analizzate: {escluse}.", { usate: c.usate, escluse: c.escluse })
      : t("Analizzate le pagine {usate}.", { usate: c.usate })}</p>
    {c.parziali && <p className="break-words">{t("Analizzate solo in parte: {parziali}.", { parziali: c.parziali })}</p>}
    {(c.escluse || c.parziali) && <p>{t("Controlla queste pagine sull’originale.")}</p>}
  </div>;
}
