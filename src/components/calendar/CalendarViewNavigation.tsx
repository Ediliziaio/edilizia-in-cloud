import { CalendarDays, ChartGantt, ChartNoAxesCombined, Map as MapIcon, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { CalendarViewType } from "@/types/calendar";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type SchedaCalendario = "calendario" | "gantt" | "teams" | "heatmap" | "mappa";

/** Le schede del calendario lavori (23/12/2026: prima «Calendario/Mappa» e «Gantt, Squadre, Carico» erano due barre). */
export function schedeCalendario({ isMobile, canViewTeam, conMappa }: { isMobile: boolean; canViewTeam: boolean; conMappa: boolean }) {
  return [
    { id: "calendario", label: "Calendario", icon: CalendarDays },
    // Da telefono il calendario e la mappa: Gantt, squadre e carico si leggono solo in largo.
    ...(isMobile ? [] : [
      { id: "gantt", label: "Gantt", icon: ChartGantt },
      ...(canViewTeam ? [{ id: "teams", label: "Squadre e persone", icon: Users }] : []),
      { id: "heatmap", label: "Carico", icon: ChartNoAxesCombined },
    ]),
    ...(conMappa ? [{ id: "mappa", label: "Mappa", icon: MapIcon }] : []),
  ] as { id: SchedaCalendario; label: string; icon: typeof CalendarDays }[];
}

/** «Oggi» e il periodo mostrato: a destra nella barra dei filtri. Gantt, squadre e carico hanno solo «Oggi». */
export function PeriodoCalendario({ view, onViewChange, isMobile, onToday, senzaPeriodo }: {
  view: CalendarViewType;
  onViewChange: (view: CalendarViewType) => void;
  isMobile: boolean;
  onToday: () => void;
  senzaPeriodo?: boolean;
}) {
  const t = useT();
  return (
    <>
      <Button type="button" variant="outline" size="sm" className="h-8 shrink-0 px-2.5 text-xs max-md:order-last max-md:h-9" onClick={onToday}>{t("Oggi")}</Button>
      {!senzaPeriodo && (
        <Select value={view} onValueChange={(value) => onViewChange(value as CalendarViewType)}>
          <SelectTrigger className="h-8 w-[150px] text-xs max-md:h-9 max-md:min-w-0 max-md:flex-1" aria-label={t("Periodo del calendario")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="month">{t("Mese")}</SelectItem>
            <SelectItem value="agenda">{isMobile ? t("7 giorni") : t("Prossimi 7 giorni")}</SelectItem>
            {!isMobile && (
              <>
                <SelectItem value="week">{t("Settimana")}</SelectItem>
                <SelectItem value="day">{t("Giorno")}</SelectItem>
              </>
            )}
          </SelectContent>
        </Select>
      )}
    </>
  );
}
