import type { FishAssistanceActivity } from "@/lib/fishAssistanceActivities";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {pendingAssignment,urgentTicket} from "@/lib/centralinoTicket";
export function AssistanceBadges({
  row,
  calendar,
}: {
  row: FishAssistanceActivity;
  calendar: boolean;
}) {
  const t = useT();
  const states: Record<string, string> = {
    pending: "In coda",
    processing: "Invio da verificare",
    sent: "Inviato",
    review: "Da verificare",
    stopped: "Interrotto",
  };
  return (
    <div className="flex flex-wrap gap-1.5 text-xs empty:hidden">
      {urgentTicket(row) && (
        <span className="rounded-md bg-amber-100 px-2 py-0.5 font-medium text-amber-950 dark:bg-amber-950/60 dark:text-amber-100">
          {t(row.ticket?.priority === "urgente" ? "Urgente" : "Priorità alta")}
        </span>
      )}
      {row.ticket && (
        <span className="rounded-md bg-muted px-2 py-0.5">
          {t(
            pendingAssignment(row)
              ? "Da assegnare"
              : row.ticket.assigned
                ? "Assegnato"
                : "Chiuso",
          )}
        </span>
      )}
      {calendar &&
        row.messages?.map((m) => (
          <span key={m.kind} className="rounded-md border px-2 py-0.5">
            WhatsApp · {t(m.kind === "conferma" ? "Conferma" : "Promemoria")} ·{" "}
            {t(states[m.state] || "Da verificare")}
          </span>
        ))}
    </div>
  );
}
