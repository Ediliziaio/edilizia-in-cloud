import { useMemo } from "react";
import { AvvisoInRiga } from "@/components/shared/AvvisoInRiga";
import { liquidityWindows } from "@/lib/finance/liquidityWindows";
import type { ForecastMovement, ForecastScenario } from "@/lib/finance/forecastLedger";
import { formatTreasuryCurrency } from "@/lib/treasury";

const euros=(n:number|null)=>n===null?"N/D":formatTreasuryCurrency(n/100);
const date=(v:string)=>v.split("-").reverse().join("/");

export function LiquidityWindows({movements,opening,today,scenario,select,partial}:{
  movements:ForecastMovement[];opening:number|null;today:string;scenario:ForecastScenario;
  select:(days:number)=>void;partial:boolean;
}) {
  const windows=useMemo(()=>liquidityWindows(movements,opening,today,scenario),[movements,opening,today,scenario]);
  return <section aria-label="Simulazione liquidità" className="space-y-2 rounded-xl border bg-card p-3">
    <div className="flex flex-wrap items-baseline justify-between gap-x-3" title="Seleziona un periodo per aggiornare il dettaglio. La simulazione mantiene le date impostate a mano e non modifica le scadenze.">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h3 className="text-sm font-semibold">Liquidità prevista</h3>
        {partial && <AvvisoInRiga testo="Dati parziali"><p>Dati parziali o filtrati. Verifica le fonti prima di usare i saldi.</p></AvvisoInRiga>}
      </div>
      <p className="text-xs text-muted-foreground">Saldo iniziale {euros(opening)} · ritardo incassi {scenario.delayDays} giorni</p>
    </div>
    <div className="grid gap-2 md:grid-cols-3">
      {windows.map(w=><button type="button" key={w.days} onClick={()=>select(w.days)}
        className="min-w-0 space-y-1 rounded-lg border p-3 text-left text-xs tabular-nums hover:border-primary">
        <span className="block text-muted-foreground">{w.days} giorni · {date(w.date)}</span>
        <strong className="block break-words text-lg">{euros(w.balance)}</strong>
        <span className="block">Incassi {euros(w.income)} · Uscite {euros(w.expense)}</span>
        {scenario.delayDays>0 && <span className="block">Differenza rispetto agli incassi puntuali {euros(w.delta)}</span>}
        {w.firstNegative && <span className="block font-medium text-red-700">Primo saldo negativo il {date(w.firstNegative)}</span>}
      </button>)}
    </div>
  </section>;
}
