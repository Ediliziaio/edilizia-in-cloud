import { Columns3, List } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function OperationalViewSwitch({
  value,
  onChange,
  label = "Vista",
}: {
  value: "pipeline" | "elenco";
  onChange: (value: "pipeline" | "elenco") => void;
  label?: string;
}) {
  const t = useT();
  return (
    <div
      className="inline-flex shrink-0 gap-0.5 rounded-lg bg-muted/50 p-0.5"
      role="group"
      aria-label={t(label)}
    >
      {(
        [
          ["elenco", "Elenco", List],
          ["pipeline", "Pipeline", Columns3],
        ] as const
      ).map(([id, nome, Icona]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={cn(
            // Telefono: solo l'icona (il nome resta per i lettori di schermo), così la barra dei
            // filtri sta nello schermo senza scorrere di lato (collaudo 23/11/2026).
            "inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary max-sm:h-8 max-sm:px-2",
            value === id
              ? "bg-orange-50 text-orange-800 ring-1 ring-inset ring-orange-100"
              : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100",
          )}
        >
          <Icona className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="max-sm:sr-only">{t(nome)}</span>
        </button>
      ))}
    </div>
  );
}
