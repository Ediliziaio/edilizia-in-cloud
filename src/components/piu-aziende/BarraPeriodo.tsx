import { PERIODI, dataBreve, type PeriodoReport } from "@/lib/periodoReport";

export function BarraPeriodo({ periodo, dal, al, onChange }: { periodo: PeriodoReport; dal: string; al: string; onChange: (p: PeriodoReport) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label="Periodo" value={periodo} onChange={(e) => onChange(e.target.value as PeriodoReport)}
        className="h-10 rounded-md border border-input bg-background px-2 text-sm focus-visible:ring-2 focus-visible:ring-ring print:hidden">
        {PERIODI.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
      </select>
      <span className="text-xs tabular-nums text-muted-foreground">{dataBreve(dal)} – {dataBreve(al)}</span>
    </div>
  );
}
