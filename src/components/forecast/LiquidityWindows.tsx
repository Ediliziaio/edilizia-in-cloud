import { useMemo } from "react";
import { AvvisoInRiga } from "@/components/shared/AvvisoInRiga";
import { liquidityWindows } from "@/lib/finance/liquidityWindows";
import type { ForecastMovement, ForecastScenario } from "@/lib/finance/forecastLedger";
import { formatTreasuryCurrency } from "@/lib/treasury";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

const euros=(n:number|null)=>n===null?"N/D":formatTreasuryCurrency(n/100);
const date=(v:string)=>v.split("-").reverse().join("/");

export function LiquidityWindows({movements,opening,today,scenario,select,partial}:{
  movements:ForecastMovement[];opening:number|null;today:string;scenario:ForecastScenario;
  select:(days:number)=>void;partial:boolean;
}) {
  const t=useT();
  const windows=useMemo(()=>liquidityWindows(movements,opening,today,scenario),[movements,opening,today,scenario]);
  // Tre distanze, una riga ciascuna: il saldo a destra, cosa entra e cosa esce sotto. Un clic porta la curva lì.
  return <section aria-label="Simulazione liquidità" className="min-w-0 flex-1 rounded-xl border bg-card p-3 sm:p-4">
    <div className="flex flex-wrap items-baseline justify-between gap-x-3" title={t("Seleziona un periodo per aggiornare il dettaglio. La simulazione mantiene le date impostate a mano e non modifica le scadenze.")}>
      <h3 className="text-sm font-semibold text-[color:var(--blu)] dark:text-foreground">{t("Liquidità prevista")}</h3>
      {partial && <AvvisoInRiga testo={t("Dati parziali")}><p>{t("Dati parziali o filtrati. Verifica le fonti prima di usare i saldi.")}</p></AvvisoInRiga>}
    </div>
    <p className="text-xs text-muted-foreground">{t("Saldo iniziale {importo} · ritardo incassi {n} giorni",{importo:euros(opening),n:String(scenario.delayDays)})}</p>
    <div className="mt-1 divide-y">
      {windows.map(w=><button type="button" key={w.days} onClick={()=>select(w.days)}
        className="block w-full py-2 text-left text-xs tabular-nums hover:text-primary">
        <span className="flex items-baseline justify-between gap-2">
          <span className="font-medium">{t("{days} giorni",{days:String(w.days)})} · {date(w.date)}</span>
          <strong className={cn("text-sm",w.balance!==null&&w.balance<0&&"text-destructive")}>{euros(w.balance)}</strong>
        </span>
        <span className="mt-0.5 block text-muted-foreground">{t("Incassi {in} · Uscite {out}",{in:euros(w.income),out:euros(w.expense)})}</span>
        {scenario.delayDays>0 && <span className="block text-muted-foreground">{t("Differenza rispetto agli incassi puntuali {importo}",{importo:euros(w.delta)})}</span>}
        {w.firstNegative && <span className="block font-medium text-destructive">{t("Primo saldo negativo il {data}",{data:date(w.firstNegative)})}</span>}
      </button>)}
    </div>
  </section>;
}
