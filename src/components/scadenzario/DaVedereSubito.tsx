import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type DaVedere = "oggi" | "settimana" | "scadute";

/**
 * Le tre domande di chi apre lo Scadenzario dal telefono: cosa scade oggi, cosa questa settimana, cosa è già
 * scaduto. Prima «Oggi» non esisteva e «Questa settimana» stava due tocchi dentro la tendina del periodo.
 */
export function DaVedereSubito({ attivo, oggi, settimana, onScegli }: {
  attivo: DaVedere | null;
  /** Quante scadenze ancora aperte; senza numero finché la lettura non è arrivata (o se non riesce). */
  oggi?: number;
  settimana?: number;
  onScegli: (d: DaVedere) => void;
}) {
  const t = useT();
  const voci: { id: DaVedere; nome: string; n?: number }[] = [
    { id: "oggi", nome: t("Oggi"), n: oggi }, { id: "settimana", nome: t("Settimana"), n: settimana }, { id: "scadute", nome: t("Scadute") },
  ];
  return (
    <div role="group" aria-label={t("Scadenze")} className="grid grid-cols-3 gap-2">
      {voci.map((v) => (
        <button key={v.id} type="button" aria-pressed={attivo === v.id} onClick={() => onScegli(v.id)}
          className={cn("flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-xl border bg-card px-1 text-sm font-semibold max-[359px]:gap-0.5 max-[359px]:px-0.5 max-[359px]:text-xs max-[359px]:tracking-tight active:bg-muted",
            attivo === v.id ? "border-orange-500 bg-orange-50 text-orange-800 dark:bg-orange-950/40 dark:text-orange-200" : v.id === "scadute" && "text-destructive")}>
          <span className="truncate">{v.nome}</span>
          {v.n !== undefined && <span className="shrink-0 rounded-full bg-muted px-1.5 text-xs max-[359px]:px-1 font-bold tabular-nums text-foreground">{v.n}</span>}
        </button>
      ))}
    </div>
  );
}
