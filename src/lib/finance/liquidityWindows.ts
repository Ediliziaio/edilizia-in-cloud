import { projectForecast, type ForecastMovement, type ForecastScenario } from "./forecastLedger";

// Il confronto cambia solo la puntualità degli incassi, a parità di filtri e date manuali.
export function liquidityWindows(movements: ForecastMovement[], opening: number|null, today: string, scenario: ForecastScenario) {
  const simulated = projectForecast(movements, opening, today, 90, 0, scenario);
  const baseline = scenario.delayDays
    ? projectForecast(movements, opening, today, 90, 0, {...scenario,delayDays:0})
    : simulated;
  return [30,60,90].map(days=>{
    const period = simulated.days.slice(0,days);
    const last = period[days-1];
    const expected = baseline.days[days-1].balance;
    return {
      days, date:last.date, balance:last.balance,
      income:period.reduce((n,d)=>n+d.income,0),
      expense:period.reduce((n,d)=>n+d.expense,0),
      firstNegative:simulated.firstBelow && simulated.firstBelow <= last.date ? simulated.firstBelow : undefined,
      delta:expected==null || last.balance==null ? null : last.balance-expected,
    };
  });
}
