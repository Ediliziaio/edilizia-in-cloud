import { TaskTimer } from "./TaskTimer";
import { useAuth } from "@/contexts/AuthContext";
import { useState } from "react";
import { TaskComments } from "./TaskComments";
import { TaskChecklist } from "./TaskChecklist";
import { TaskAllegati } from "./TaskAllegati";
import { TaskHistory } from "./TaskDocuments";
import { Paperclip, MessagesSquare, ListChecks, History } from "lucide-react";
export default function TaskDiscussion({
  id,
  orderId,
  company,
  title,
  assignee,
  name,
  readOnly,
  commentsReadOnly = readOnly,
  estimate,
  disabled,
}: {
  id: string;
  orderId?: string | null;
  company: string;
  title: string;
  assignee?: string | null;
  name: string;
  readOnly: boolean;
  commentsReadOnly?: boolean;
  estimate?: number | null;
  disabled?: boolean;
}) {
  const { user } = useAuth();
  const [active, select] = useState(0);
  return (
    <section className="space-y-3 rounded-xl border p-3">
      {assignee === user?.id && (
        <TaskTimer
          company={company}
          id={id}
          estimate={estimate}
          disabled={disabled || readOnly}
        />
      )}
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted/50 p-1">
        {(
          [
            ["Messaggi", MessagesSquare],
            ["Allegati", Paperclip],
            ["Checklist", ListChecks],
            ["Storico", History],
          ] as const
        ).map(([label, Icon], i) => (
          <button
            type="button"
            key={label}
            aria-expanded={active === i}
            className="flex items-center gap-1.5 rounded-lg px-2 py-2 text-sm hover:bg-muted aria-expanded:bg-background aria-expanded:text-primary aria-expanded:shadow-sm"
            onClick={() => select(active === i ? -1 : i)}
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
      </div>
      <div hidden={active !== 0}>
        <TaskComments
          taskId={id}
          taskTitle={title}
          companyId={company}
          orderId={orderId}
          assignee={assignee}
          assigneeName={name}
          readOnly={commentsReadOnly}
        />
      </div>
      {active === 1 && (
        <TaskAllegati taskId={id} companyId={company} readOnly={readOnly} />
      )}
      {active === 2 && (
        <fieldset disabled={readOnly}>
          <TaskChecklist taskId={id} taskTitle={title} companyId={company} />
        </fieldset>
      )}
      {active === 3 && (
        <>
          <p className="text-xs text-muted-foreground">
            Passaggi di stato, progetto e assegnatario registrati
          </p>
          <TaskHistory company={company} id={id} />
        </>
      )}
      {active >= 0 && (
        <p className="text-xs text-muted-foreground">
          Messaggi, allegati e checklist si salvano subito, separatamente dalle
          modifiche alla scheda.
        </p>
      )}
    </section>
  );
}
