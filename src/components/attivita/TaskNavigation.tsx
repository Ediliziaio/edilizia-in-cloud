import {
  BriefcaseBusiness,
  Check,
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

const sections = [
  ["messages", "Messaggi", MessagesSquare],
  ["jobs", "Incarichi", BriefcaseBusiness],
  ["files", "Allegati", Paperclip],
  ["checklist", "Checklist", ListChecks],
  ["people", "Persone", Users],
  ["history", "Cronologia", History],
] as const;
const tools = [
  ["site", "Cantiere", HardHat],
  ["external", "Esterni", Mail],
] as const;
export type TaskSection =
  (typeof sections)[number][0] | (typeof tools)[number][0];

type Props = {
  active: TaskSection;
  onChange: (value: TaskSection) => void;
  onRead?: () => void;
  messages: number;
  jobs: number;
  people: number;
};
export function TaskNavigation({
  active,
  onChange,
  jobs,
  people,
  messages,
  onRead,
}: Props) {
  const t = useT();
  return (
    <div className="task-navigation">
      <div
        role="group"
        aria-label={t("Collaborazione ·").replace(/ ·$/, "")}
        className="task-section-list grid grid-cols-6 gap-0.5 border-b"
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
              aria-description={count ? String(count) : undefined}
              aria-pressed={selected}
              onClick={() => onChange(key)}
              className={cn(
                "task-section relative flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-t-lg border-b-2 px-0.5 py-2 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary",
                selected
                  ? "border-primary text-primary bg-primary/[0.065] font-semibold"
                  : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Icon aria-hidden size={18} strokeWidth={selected ? 2.3 : 1.8} />
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {t(label)}
              </span>
              {count > 0 && (
                <span
                  className={cn(
                    "task-section-count absolute end-0.5 top-1 rounded-full px-1 text-[10px] leading-4 font-semibold tabular-nums",
                    selected
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  {count > 99 ? "99+" : count}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-1 border-b bg-muted/40 px-1 py-0.5">
        <div
          role="group"
          aria-label={t("Altri strumenti")}
          className="task-tools flex flex-wrap gap-1"
        >
          {tools.map(([key, label, Icon]) => (
            <button
              type="button"
              key={key}
              aria-pressed={active === key}
              onClick={() => onChange(key)}
              className="flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-primary/10 aria-pressed:text-primary"
            >
              <Icon size={16} aria-hidden />
              {t(label)}
              {active === key && <Check size={14} aria-hidden />}
            </button>
          ))}
        </div>
        {active === "messages" && messages > 0 && onRead && (
          <button
            type="button"
            className="task-mark-read ms-auto flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-medium text-muted-foreground hover:bg-background hover:text-primary"
            aria-label={t("Segna conversazione come letta")}
            title={t("Segna conversazione come letta")}
            onClick={onRead}
          >
            <MailCheck size={16} aria-hidden />
            <span>{t("Segna come letta")}</span>
          </button>
        )}
      </div>
    </div>
  );
}
