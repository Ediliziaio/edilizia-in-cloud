import { useT as useTaskLanguage } from "@/lib/campo/lingua/LinguaCampo";
import { ListChecks, MessagesSquare, Paperclip, Workflow } from "lucide-react";
import type { MailRow } from "@/lib/attivita/collaboration";
export function TaskSignals({
  row,
  open,
  inRiga,
}: {
  row?: MailRow;
  open: () => void;
  /** Sotto il titolo: più bassi, e senza gli incarichi che lì hanno già la loro freccia. */
  inRiga?: boolean;
}) {
  const tr = useTaskLanguage();
  if (!row || !(row.messages || row.files || row.checks || (row.children && !inRiga)))
    return null;
  return (
    <button
      type="button"
      className={"inline-flex items-center gap-2 rounded-md px-1 text-xs tabular-nums text-muted-foreground hover:bg-muted " +
        (inRiga ? "tap-compact relative z-10 -mx-1 min-h-6 shrink-0" : "min-h-9 flex-wrap")}
      aria-label={tr("Collaborazione ·") + " " + row.title}
      onClick={open}
    >
      {row.checks > 0 && (
        <span
          className="inline-flex items-center gap-1"
          title={tr("Checklist")}
        >
          <ListChecks size={14} />
          {row.checked}/{row.checks}
        </span>
      )}
      {row.messages > 0 && (
        <span
          className={
            "inline-flex items-center gap-1 " +
            (row.unread ? "font-semibold text-primary" : "")
          }
          title={row.unread + " " + tr("da leggere")}
        >
          <MessagesSquare size={14} />
          {row.messages}
          {row.unread > 0 && <b className="size-2 rounded-full bg-primary" />}
        </span>
      )}
      {row.files > 0 && (
        <span className="inline-flex items-center gap-1" title={tr("Allegati")}>
          <Paperclip size={14} />
          {row.files}
        </span>
      )}
      {row.children > 0 && !inRiga && (
        <span
          className="inline-flex items-center gap-1"
          title={tr("Incarichi")}
        >
          <Workflow size={14} />
          {row.children}
        </span>
      )}
    </button>
  );
}
