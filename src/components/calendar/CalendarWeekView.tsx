import { addDays, startOfWeek } from "date-fns";
import { GrigliaOraria, type GrigliaOrariaProps } from "./GrigliaOraria";

/** La settimana, da lunedì a domenica. Il periodo si cambia dalla barra della pagina. */
export function CalendarWeekView({ currentDate, ...resto }: GrigliaOrariaProps & { currentDate: Date }) {
  const lunedi = startOfWeek(currentDate, { weekStartsOn: 1 });
  return <GrigliaOraria {...resto} giorni={Array.from({ length: 7 }, (_, i) => addDays(lunedi, i))} />;
}
