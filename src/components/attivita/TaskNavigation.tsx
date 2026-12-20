import {
  BriefcaseBusiness,
  Check,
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
  ["messages", "Messaggi", MessagesSquare, "text-blue-600 dark:text-blue-300"],
  [
    "jobs",
    "Incarichi",
    BriefcaseBusiness,
    "text-indigo-600 dark:text-indigo-300",
  ],
  ["files", "Allegati", Paperclip, "text-amber-700 dark:text-amber-300"],
  [
    "checklist",
    "Checklist",
    ListChecks,
    "text-emerald-700 dark:text-emerald-300",
  ],
  ["people", "Persone", Users, "text-violet-600 dark:text-violet-300"],
  ["history", "Cronologia", History, "text-slate-600 dark:text-slate-300"],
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
}: Props) {
  const t = useT();
  return (
    <div className="task-navigation space-y-1">
      <div
        role="group"
        aria-label={t("Collaborazione ·").replace(/ ·$/, "")}
        className="grid grid-cols-3 gap-1.5"
      >
        {sections.map(([key, label, Icon, tone]) => {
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
                "task-section relative flex min-h-12 min-w-0 items-center gap-2 rounded-xl border px-2 py-2 text-[13px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
                selected
                  ? "border-primary bg-primary text-primary-foreground shadow-sm"
                  : "border-border/80 bg-background hover:border-primary/40 hover:bg-accent",
              )}
            >
              <span
                className={cn(
                  "task-section-icon grid size-7 shrink-0 place-items-center rounded-lg",
                  selected ? "bg-white/15" : "bg-muted",
                  !selected && tone,
                )}
              >
                <Icon aria-hidden size={17} strokeWidth={2} />
              </span>
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {t(label)}
              </span>
              {count > 0 && (
                <span
                  className={cn(
                    "task-section-count ms-auto rounded-full px-1.5 text-[11px] font-semibold tabular-nums",
                    selected ? "bg-white/20" : "bg-muted text-muted-foreground",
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
        className="flex items-center justify-center gap-2 border-b pb-1"
      >
        {tools.map(([key, label, Icon]) => (
          <button
            type="button"
            key={key}
            aria-pressed={active === key}
            onClick={() => onChange(key)}
            className="flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-lg px-1 text-xs font-medium text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-primary/10 aria-pressed:text-primary"
          >
            <Icon size={16} aria-hidden />
            {t(label)}
            {active === key && <Check size={14} aria-hidden />}
          </button>
        ))}
      </div>
    </div>
  );
}
