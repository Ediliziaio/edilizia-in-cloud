import { variazione } from "@/lib/periodoReport";

/** Riquadro con un numero e, quando c'è, il confronto col periodo prima. */
export function Numero({ titolo, valore, adesso, prima, nota }: { titolo: string; valore: string; adesso?: number; prima?: number; nota?: string }) {
  const delta = adesso !== undefined && prima !== undefined ? variazione(adesso, prima) : null;
  const sotto = delta !== null ? `${delta > 0 ? "+" : ""}${delta}% sul periodo prima` : nota;
  return (
    <div className="min-w-0 rounded-xl border bg-card p-3 sm:p-3.5">
      <p className="text-xs text-muted-foreground">{titolo}</p>
      <p className="mt-0.5 break-words text-lg font-semibold leading-tight tabular-nums sm:text-xl">{valore}</p>
      {sotto && <p className="mt-0.5 text-xs text-muted-foreground">{sotto}</p>}
    </div>
  );
}
