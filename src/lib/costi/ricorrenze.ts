import { dateRicorrenti } from "../../../supabase/functions/_shared/ricorrenzeCosti";
import { recurrenceMultiplier } from "@/lib/forecastTypes";
type Ricorrenza = {
  amount: number | string | null;
  recurrence: string;
  recurrence_auto: boolean | null;
  recurrence_end_date: string | null;
  due_date: string;
  annullato_il?: string | null;
};
export function prossimaRata(r: Ricorrenza, oggi: string) {
  if (r.annullato_il) return null;
  return (
    dateRicorrenti(
      r.due_date,
      r.recurrence,
      oggi,
      r.recurrence_end_date ?? "9999-12-31",
      true,
    ).next().value ?? null
  );
}
export function sintesiRicorrenze(righe: Ricorrenza[], oggi: string) {
  let mensile = 0,
    attive = 0,
    senzaAuto = 0;
  for (const r of righe) {
    if (!prossimaRata(r, oggi)) continue;
    attive++;
    if (!r.recurrence_auto) senzaAuto++;
    mensile += Number(r.amount) * recurrenceMultiplier(r.recurrence);
  }
  return { mensile: Math.round(mensile * 100) / 100, attive, senzaAuto };
}
