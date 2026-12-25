import { CalendarDays, ChartGantt, ChartNoAxesCombined, Map as MapIcon, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { VisteElenco } from "@/components/orders/BarraElenco";
import type { CalendarViewType } from "@/types/calendar";
import { addDays, addMonths, format, parseISO } from "date-fns";
import { calendarPeriod } from "@/lib/calendar/planning";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { ComandiPeriodo } from "./ComandiPeriodo";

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

/** Un passo avanti o indietro nella vista aperta. */
export const spostaPeriodo = (giorno: Date, view: CalendarViewType, verso: 1 | -1) =>
  view === "day" ? addDays(giorno, verso) : view === "month" ? addMonths(giorno, verso) : addDays(giorno, 7 * verso);

/** «21 – 27 dic 2026», «venerdì 25 dicembre 2026», «dicembre 2026». */
export function etichettaPeriodo(giorno: Date, view: CalendarViewType, breve = false) {
  const locale = dateFnsCampo();
  if (view === "day") return format(giorno, "EEEE d MMMM yyyy", { locale });
  if (view === "month") return format(giorno, breve ? "MMM yyyy" : "MMMM yyyy", { locale });
  const { from, to } = calendarPeriod(giorno, view);
  const stessoMese = from.slice(0, 7) === to.slice(0, 7);
  return `${format(parseISO(from), stessoMese ? "d" : "d MMM", { locale })} – ${format(parseISO(to), breve ? "d MMM" : "d MMM yyyy", { locale })}`;
}

/** Oggi, avanti e indietro, data. Gantt, squadre e carico hanno le loro frecce: qui resta solo «Oggi». */
export function PeriodoCalendario({ view, giorno, onGiorno, senzaPeriodo, breve }: {
  view: CalendarViewType;
  giorno: Date;
  onGiorno: (giorno: Date) => void;
  senzaPeriodo?: boolean;
  /** Da telefono: senza l'anno. */
  breve?: boolean;
}) {
  const t = useT();
  if (senzaPeriodo)
    return <Button type="button" variant="outline" size="sm" className="h-8 shrink-0 px-2.5 text-xs max-md:h-9" onClick={() => onGiorno(new Date())}>{t("Oggi")}</Button>;
  const { from, to } = calendarPeriod(giorno, view);
  const oggi = format(new Date(), "yyyy-MM-dd");
  return (
    <ComandiPeriodo
      giorno={giorno}
      etichetta={etichettaPeriodo(giorno, view, breve)}
      oggi={oggi >= from && oggi <= to}
      onOggi={() => onGiorno(new Date())}
      onIndietro={() => onGiorno(spostaPeriodo(giorno, view, -1))}
      onAvanti={() => onGiorno(spostaPeriodo(giorno, view, 1))}
      onGiorno={onGiorno}
    />
  );
}

/** Come guardare il calendario: giorno, settimana, mese, elenco. Da telefono elenco e mese. */
export function VistaCalendario({ view, onViewChange, isMobile, className }: {
  view: CalendarViewType;
  onViewChange: (view: CalendarViewType) => void;
  isMobile: boolean;
  className?: string;
}) {
  const t = useT();
  return (
    <VisteElenco className={className} label={t("Periodo del calendario")} valore={view} onCambia={onViewChange} viste={[
      ...(isMobile ? [] : [
        { id: "day" as const, nome: t("Giorno") },
        { id: "week" as const, nome: t("Settimana") },
      ]),
      { id: "month" as const, nome: t("Mese") },
      { id: "agenda" as const, nome: t("Elenco") },
    ]} />
  );
}
