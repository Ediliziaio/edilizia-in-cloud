import { useMemo } from "react";
import { liquidityWindows } from "@/lib/finance/liquidityWindows";
import type { ForecastMovement, ForecastScenario } from "@/lib/finance/forecastLedger";
import { formatTreasuryCurrency } from "@/lib/treasury";

const euros=(n:number|null)=>n===null?"N/D":formatTreasuryCurrency(n/100);
const date=(v:string)=>v.split("-").reverse().join("/");

export function LiquidityWindows({movements,opening,today,scenario,select,partial}:{
  movements:ForecastMovement[];opening:number|null;today:string;scenario:ForecastScenario;
  select:(days:number,delay:number)=>void;partial:boolean;
}) {
  const windows=useMemo(()=>liquidityWindows(movements,opening,today,scenario),[movements,opening,today,scenario]);
  return <section aria-label="Simulazione liquidità" className="space-y-3 rounded-xl border bg-card p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h3 className="font-semibold">Liquidità prevista</h3>
        <p className="text-xs text-muted-foreground">Saldo iniziale {euros(opening)} · ritardo incassi {scenario.delayDays} giorni</p>
      </div>
      <div className="flex gap-1 rounded-lg bg-muted p-1">
        {[0,15,30].map(n=><button type="button" key={n} aria-pressed={scenario.delayDays===n}
          className="rounded-md px-3 py-2 text-xs aria-pressed:bg-background aria-pressed:shadow-sm"
          onClick={()=>select(0,n)}>{n ? `+${n} gg` : "Puntuali"}</button>)}
      </div>
    </div>
    {partial && <p className="text-sm text-amber-800">Dati parziali o filtrati. Verifica le fonti prima di usare i saldi.</p>}
    <div className="grid gap-2 md:grid-cols-3">
      {windows.map(w=><button type="button" key={w.days} onClick={()=>select(w.days,scenario.delayDays)}
        className="min-w-0 space-y-1 rounded-lg border p-3 text-left text-xs tabular-nums hover:border-primary">
        <span className="block text-muted-foreground">{w.days} giorni · {date(w.date)}</span>
        <strong className="block break-words text-lg">{euros(w.balance)}</strong>
        <span className="block">Incassi {euros(w.income)} · Uscite {euros(w.expense)}</span>
        {scenario.delayDays>0 && <span className="block">Differenza rispetto agli incassi puntuali {euros(w.delta)}</span>}
        {w.firstNegative && <span className="block font-medium text-red-700">Primo saldo negativo il {date(w.firstNegative)}</span>}
      </button>)}
    </div>
    <p className="text-xs text-muted-foreground">Seleziona un periodo per aggiornare il dettaglio. La simulazione mantiene le date impostate a mano e non modifica le scadenze.</p>
  </section>;
}
