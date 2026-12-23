import {
  BriefcaseBusiness,
  ChevronsLeft,
  ChevronsRight,
  MailCheck,
  HardHat,
  History,
  ListChecks,
  Mail,
  MessagesSquare,
  Paperclip,
  Users,
} from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import "./task-navigation.css";

export const sections = [
  ["messages", "Messaggi", MessagesSquare],
  ["jobs", "Incarichi", BriefcaseBusiness],
  ["files", "Allegati", Paperclip],
  ["checklist", "Checklist", ListChecks],
  ["people", "Persone", Users],
  ["history", "Cronologia", History],
] as const;
export const tools = [
  ["site", "Cantiere", HardHat],
  ["external", "Esterni", Mail],
] as const;
export type TaskSection =
  (typeof sections)[number][0] | (typeof tools)[number][0];

// Otto voci uguali: prima due righe con due stili facevano sembrare Cantiere ed Esterni un'altra cosa.
const tab =
  "task-section flex min-h-9 min-w-0 items-center justify-center gap-1.5 rounded-lg px-1 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary aria-pressed:bg-background aria-pressed:text-primary aria-pressed:shadow-sm";

type Props = {
  active: TaskSection;
  onChange: (value: TaskSection) => void;
  onRead?: () => void;
  messages: number;
  jobs: number;
  people: number;
  /** Solo nella scheda grande: il pannello accanto si può chiudere. */
  closed?: boolean;
  onToggle?: () => void;
};
export function TaskNavigation({
  active,
  onChange,
  jobs,
  people,
  messages,
  onRead,
  closed,
  onToggle,
}: Props) {
  const t = useT();
  return (
    <div className="task-navigation space-y-1">
      {onToggle && <button type="button" onClick={onToggle} aria-expanded={!closed} className="task-rail-toggle"
        aria-label={closed ? t("Mostra pannello") : t("Chiudi pannello")} title={closed ? t("Mostra pannello") : t("Chiudi pannello")}>
        {closed ? <ChevronsLeft size={18} aria-hidden /> : <ChevronsRight size={18} aria-hidden />}
      </button>}
      <div className="task-rail grid grid-cols-4 gap-1 rounded-xl bg-muted/60 p-1">
      <div
        role="group"
        aria-label={t("Collaborazione ·").replace(/ ·$/, "")}
        className="contents"
      >
        {sections.map(([key, label, Icon]) => {
          const selected = key === active;
          const count =
            key === "messages"
              ? messages
              : key === "jobs"
                ? jobs
                : key === "people"
                  ? people
                  : 0;
          return (
            <button
              type="button"
              key={key}
              aria-label={t(label)}
              title={t(label)}
              aria-description={count ? String(count) : undefined}
              aria-pressed={selected}
              onClick={() => onChange(key)}
              className={cn(
                tab,
                selected && "font-semibold",
              )}
            >
              <Icon aria-hidden size={16} strokeWidth={selected ? 2.3 : 1.8} />
              <span className="task-section-label min-w-0 [overflow-wrap:anywhere]">
                {t(label)}
              </span>
              {count > 0 && (
                <span
                  className={cn(
                    "task-section-count shrink-0 rounded-full px-1.5 text-[11px] leading-4 font-semibold tabular-nums",
                    selected
                      ? "bg-primary text-primary-foreground"
                      : "bg-background text-muted-foreground",
                  )}
                >
                  {count > 99 ? "99+" : count}
                </span>
              )}
            </button>
          );
        })}
      </div>
        <div
          role="group"
          aria-label={t("Altri strumenti")}
          className="contents"
        >
          {tools.map(([key, label, Icon]) => (
            <button
              type="button"
              key={key}
              title={t(label)}
              aria-pressed={active === key}
              onClick={() => onChange(key)}
              className={cn(tab, active === key && "font-semibold")}
            >
              <Icon size={16} aria-hidden />
              <span className="task-section-label">{t(label)}</span>
            </button>
          ))}
        </div>
      </div>
        {active === "messages" && messages > 0 && onRead && (
          <button
            type="button"
            className="task-mark-read ms-auto flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-primary"
            aria-label={t("Segna conversazione come letta")}
            title={t("Segna conversazione come letta")}
            onClick={onRead}
          >
            <MailCheck size={16} aria-hidden />
            <span>{t("Segna come letta")}</span>
          </button>
        )}
    </div>
  );
}
