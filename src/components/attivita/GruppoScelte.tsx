import { cn } from "@/lib/utils";
import { filtroScelto } from "./taskViewStyles";

/** Una domanda del pannello «Filtri» del telefono: le risposte sono pillole e se ne tiene una. */
export function GruppoScelte({ titolo, valore, scegli, scelte }: {
  titolo: string; valore: string; scegli: (valore: string) => void; scelte: { value: string; label: string }[];
}) {
  return <div role="group" aria-label={titolo} className="space-y-2">
    <p className="text-xs font-semibold text-muted-foreground">{titolo}</p>
    <div className="flex flex-wrap gap-1.5">
      {scelte.map(scelta => <button key={scelta.value} type="button" dir="auto" aria-pressed={valore === scelta.value} onClick={() => scegli(scelta.value)}
        className={cn("tap-compact min-h-9 rounded-full border px-3 text-[13px] font-medium", valore === scelta.value ? filtroScelto : "bg-background")}>
        {scelta.label}
      </button>)}
    </div>
  </div>;
}
