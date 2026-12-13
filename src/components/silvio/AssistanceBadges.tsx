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
    <div className="flex flex-wrap gap-2 px-5 pt-2 text-xs">
      {urgentTicket(row) && (
        <span className="rounded-md bg-amber-100 px-2 py-1 font-medium text-amber-950">
          {t(row.ticket?.priority === "urgente" ? "Urgente" : "Priorità alta")}
        </span>
      )}
      {row.ticket && (
        <span className="rounded-md bg-muted px-2 py-1">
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
          <span key={m.kind} className="rounded-md border px-2 py-1">
            WhatsApp · {t(m.kind === "conferma" ? "Conferma" : "Promemoria")} ·{" "}
            {t(states[m.state] || "Da verificare")}
          </span>
        ))}
    </div>
  );
}
