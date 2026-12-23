import { differenzeLivello, FACOLTA_STUDIO, type AccessMode, type FacoltaStudio } from "@/lib/commercialista/livelliAccesso";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

const tono: Record<FacoltaStudio, string> = {
  "Sì": "text-emerald-700 dark:text-emerald-300",
  Propone: "text-blue-700 dark:text-blue-300",
  No: "text-muted-foreground",
};

/**
 * Prima di salvare una delega: cosa potrà fare lo studio con il livello scelto. Se il livello
 * cambia, solo le differenze rispetto a oggi, con quello che si toglie in evidenza.
 */
export function CosaPuoFareLoStudio({ livello, prima }: { livello: AccessMode; prima?: AccessMode }) {
  const t = useT();
  const cambia = prima && prima !== livello ? differenzeLivello(prima, livello) : null;
  if (prima && !cambia?.length) {
    return <p className="rounded-md border bg-muted/30 p-3 text-sm text-muted-foreground">{t("Nessuna differenza: è il livello di oggi.")}</p>;
  }
  return (
    <section aria-label={cambia ? t("Cosa cambia rispetto a oggi") : t("Cosa potrà fare lo studio")} className="rounded-md border bg-muted/30 p-3">
      <h3 className="mb-2 text-sm font-medium">{cambia ? t("Cosa cambia rispetto a oggi") : t("Cosa potrà fare lo studio")}</h3>
      <ul className="space-y-1.5 text-sm">
        {cambia
          ? cambia.map((d) => (
              <li key={d.chiave} className="flex items-start justify-between gap-3">
                <span className="min-w-0">{t(d.voce)}</span>
                <span className="shrink-0 whitespace-nowrap text-xs">
                  <span className="text-muted-foreground">{t(d.prima)}</span> → <span className={cn("font-medium", d.toglie ? "text-red-700 dark:text-red-300" : tono[d.dopo])}>{t(d.dopo)}</span>
                </span>
              </li>
            ))
          : FACOLTA_STUDIO.map((f) => (
              <li key={f.chiave} className="flex items-start justify-between gap-3">
                <span className={cn("min-w-0", f.per[livello] === "No" && "text-muted-foreground")}>{t(f.voce)}</span>
                <span className={cn("shrink-0 text-xs font-medium", tono[f.per[livello]])}>{t(f.per[livello])}</span>
              </li>
            ))}
      </ul>
    </section>
  );
}
