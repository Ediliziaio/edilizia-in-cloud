/** I numeri di una scheda su una riga, da computer: ognuno apre la sua sezione. */
import { cn } from "@/lib/utils";

export interface NumeroScheda {
  label: string;
  value: number | string;
  sub?: string;
  tono?: "rosso";
  /** Per un testo lungo, come il nome di un contratto: prende più spazio e si taglia solo se non basta. */
  largo?: boolean;
  onClick?: () => void;
}

export function RigaNumeri({ numeri, ancheTelefono }: { numeri: NumeroScheda[]; /** Da telefono due per riga; senza, lì non c'è. */ ancheTelefono?: boolean }) {
  return (
    // Numero ed etichetta sopra, la spiegazione sotto: su una riga sola «di cui € 439.124 scaduti»
    // si leggeva «di cui…». Le righe fra le celle sono bordi destro e inferiore di ogni cella; il
    // margine negativo nasconde quelli che cadono sul bordo esterno.
    <div className={cn("mt-2 overflow-hidden rounded-lg border bg-card", !ancheTelefono && "hidden md:block")}>
      <div className="-mb-px -mr-px flex flex-wrap">
      {numeri.map((n) => (
        <button
          key={n.label}
          type="button"
          onClick={n.onClick}
          title={[n.label, n.value, n.sub].filter((x) => x !== undefined && x !== "").join(" · ")}
          className={cn(
            "min-w-0 flex-[1_1_10rem] overflow-hidden border-b border-r px-3 py-1.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            n.largo && "flex-[2_1_14rem]",
            n.tono === "rosso" && "bg-red-50/60 dark:bg-red-950/20",
          )}
        >
          <span className="flex min-w-0 items-baseline justify-between gap-2">
            <span className="min-w-0 truncate text-xs text-muted-foreground">{n.label}</span>
            <span className={cn("text-sm font-semibold tabular-nums", n.largo ? "min-w-0 truncate" : "shrink-0", n.tono === "rosso" && "text-red-700 dark:text-red-400")}>{n.value}</span>
          </span>
          {n.sub && (
            <span className={cn("block truncate text-[11px] leading-4", n.tono === "rosso" ? "text-red-700 dark:text-red-400" : "text-muted-foreground")}>{n.sub}</span>
          )}
        </button>
      ))}
      </div>
    </div>
  );
}
