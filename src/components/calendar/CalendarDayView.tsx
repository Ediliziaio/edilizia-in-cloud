import { GrigliaOraria, type GrigliaOrariaProps } from "./GrigliaOraria";

/** Un giorno solo, con la stessa griglia della settimana. Il periodo si cambia dalla barra della pagina. */
export function CalendarDayView({ currentDate, ...resto }: GrigliaOrariaProps & { currentDate: Date }) {
  return <GrigliaOraria {...resto} giorni={[currentDate]} />;
}
