/**
 * Quanto entra e quanto esce, per l'Economico (23/12/2026). La fonte è una sola: il Previsionale,
 * con le scelte con cui si apre la sua pagina (incassi puntuali, stime sì, stima IVA no, ciò che è
 * già scaduto a parte). Così «entro 30 giorni» è lo stesso numero di là, non uno simile.
 */
import { projectForecast, type ForecastMovement, type ForecastScenario } from "@/lib/finance/forecastLedger";
import { incassiScaduti } from "@/lib/finance/incassiScaduti";
import { liquidityWindows } from "@/lib/finance/liquidityWindows";

export const SCENARIO_PREVISIONALE: ForecastScenario = {
  delayDays: 0,
  includeEstimates: true,
  includeVatEstimates: false,
  includeOverdueIncome: false,
  includeOverdueExpense: false,
};

export interface ColonnaSoldi {
  id: "scaduto" | "30" | "60" | "90";
  /** In euro. Le finestre sono «entro»: 60 giorni comprende i primi 30. */
  entrate: number;
  uscite: number;
  resta: number;
  /** Saldo in banca previsto a fine finestra; `null` se non si conosce quello di oggi. */
  saldo: number | null;
}

export interface FonteSoldi {
  movements: ForecastMovement[];
  today: string;
  opening: { cents: number | null };
}

const euro = (voci: readonly ForecastMovement[]) => voci.reduce((s, m) => s + m.cents, 0) / 100;

export function soldiInArrivo({ movements, today, opening }: FonteSoldi): ColonnaSoldi[] {
  const uscite = euro(projectForecast(movements, opening.cents, today, 1, 0, SCENARIO_PREVISIONALE).overdueExpense);
  const entrate = euro(incassiScaduti(movements, today));
  return [
    { id: "scaduto", entrate, uscite, resta: entrate - uscite, saldo: null },
    ...liquidityWindows(movements, opening.cents, today, SCENARIO_PREVISIONALE).map((f) => ({
      id: String(f.days) as ColonnaSoldi["id"],
      entrate: f.income / 100,
      uscite: f.expense / 100,
      resta: (f.income - f.expense) / 100,
      saldo: f.balance === null ? null : f.balance / 100,
    })),
  ];
}

/** Le uscite dei prossimi `giorni` (oggi compreso), con la stessa regola delle colonne. */
export function usciteEntro({ movements, today, opening }: FonteSoldi, giorni: number): number {
  return projectForecast(movements, opening.cents, today, giorni, 0, SCENARIO_PREVISIONALE).expense / 100;
}
