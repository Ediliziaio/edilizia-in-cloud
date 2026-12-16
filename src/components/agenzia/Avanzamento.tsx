import { AVVISO, BENE, GRAVE } from "@/components/agenzia/comuni";
import type { Misura } from "@/lib/agenzia/lavoro";
import { formatCount, formatCurrency } from "@/lib/formatters";
import { cn } from "@/lib/utils";

const COLORI = { bene: ["bg-emerald-600", BENE], attenzione: ["bg-amber-500", AVVISO], fuori: ["bg-red-600", GRAVE], presto: ["bg-slate-400", "text-muted-foreground"] } as const;

/** Una misura col suo obiettivo: barra, numeri e cosa vuol dire. */
export function Avanzamento({ m }: { m: Misura }) {
  const n = (v: number) => (m.euro ? formatCurrency(v) : formatCount(v));
  const [barra, testo] = COLORI[m.esito];
  return (
    <div className="min-w-0 break-inside-avoid">
      <p className="text-xs text-muted-foreground">{m.titolo}</p>
      <p className="break-words text-sm font-semibold tabular-nums">{m.fatto === null ? "—" : n(m.fatto)} <span className="font-normal text-muted-foreground">{m.chiave === "costo_lead" ? "tetto" : "su"} {n(m.obiettivo)}</span></p>
      <div className="mt-1 h-2 overflow-hidden rounded bg-muted [print-color-adjust:exact]" aria-hidden="true"><div className={cn("h-2 rounded", barra)} style={{ width: `${Math.min(100, (m.quota ?? 0) * 100)}%` }} /></div>
      <p className={cn("mt-1 text-xs", testo)}>{m.testo}</p>
    </div>
  );
}
