import { addDays, format, parseISO } from "date-fns";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import { taskToday } from "@/lib/attivita/workspace";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { isTaskBlockedStatus, isTaskDoneStatus } from "@/lib/taskStatuses";
import { ProgettiElenco, type GruppoProgetto } from "./ProgettiElenco";
import type { RigaLavoro } from "./RigaAttivita";

const SCADUTE = "scadute", SENZA = "senza-data";

/** Le attività giorno per giorno: prima le scadute, poi i giorni in ordine, in fondo quelle senza data. */
export function TaskAgendaView({ righe, riga, commessa, aggiungi }: {
  righe: DashboardTask[]; riga: RigaLavoro; commessa: (row: DashboardTask) => string;
  /** Manca a chi può solo leggere. */
  aggiungi?: (giorno: string) => void;
}) {
  const t = useT();
  const oggi = taskToday(), domani = format(addDays(parseISO(oggi), 1), "yyyy-MM-dd");
  const perGiorno = new Map<string, DashboardTask[]>();
  for (const row of righe) {
    const giorno = row.due_date?.slice(0, 10);
    const ferma = isTaskDoneStatus(row.status, riga.statuses) || isTaskBlockedStatus(row.status, riga.statuses);
    const id = !giorno ? SENZA : giorno < oggi && !ferma ? SCADUTE : giorno;
    perGiorno.set(id, [...(perGiorno.get(id) ?? []), row]);
  }
  const posto = (id: string) => id === SCADUTE ? "0" : id === SENZA ? "9999-99" : id;
  const titolo = (id: string) => {
    if (id === SCADUTE) return t("Scadute");
    if (id === SENZA) return t("Senza data");
    const data = parseISO(id), locale = dateFnsCampo();
    const esteso = format(data, id.slice(0, 4) === oggi.slice(0, 4) ? "EEEE d MMMM" : "EEEE d MMMM yyyy", { locale });
    if (id === oggi || id === domani) return t(id === oggi ? "Oggi" : "Domani") + " · " + esteso;
    return esteso.charAt(0).toUpperCase() + esteso.slice(1);
  };
  const gruppi: GruppoProgetto[] = [...perGiorno].sort(([a], [b]) => posto(a).localeCompare(posto(b))).map(([id, delGiorno]): GruppoProgetto => ({
    id, nome: titolo(id), inRitardo: id === SCADUTE, tutte: [], puoAggiungere: !!aggiungi && id !== SCADUTE,
    // Dentro le scadute la più vecchia viene prima.
    righe: id === SCADUTE ? delGiorno.sort((a, b) => a.due_date!.localeCompare(b.due_date!)) : delGiorno,
  }));
  return <ProgettiElenco gruppi={gruppi} riga={riga} commessa={commessa} aggiungi={id => aggiungi?.(id === SENZA ? "" : id)} />;
}
