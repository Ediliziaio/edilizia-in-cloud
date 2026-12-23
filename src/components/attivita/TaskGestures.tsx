import { MoreHorizontal } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import type { AzioniRiga } from "./SortableTaskRow";
import { TaskRowAssignee } from "./TaskRowAssignee";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
export function TaskGestures({
  actions,
  children,
  complete,
  nextLabel,
  task,
}: {
  actions?: AzioniRiga;
  children: ReactNode;
  complete: () => void;
  nextLabel: string;
  task: {
    company_id: string;
    title: string;
    assigned_to: string | null;
    assigned_profile?: { first_name: string; last_name: string } | null;
  };
}) {
  const start = useRef<[number, number] | undefined>(undefined);
  const [open, set] = useState(false);
  const t = useT();
  if (!actions) return <>{children}</>;
  return (
    <div
      onTouchStart={(e) => {
        const p = e.touches[0];
        start.current =
          e.touches.length === 1 ? [p.clientX, p.clientY] : undefined;
      }}
      onTouchCancel={() => {
        start.current = undefined;
      }}
      onTouchEnd={(e) => {
        const origin = start.current;
        start.current = undefined;
        if (!origin) return;
        const dx = e.changedTouches[0].clientX - origin[0],
          dy = e.changedTouches[0].clientY - origin[1];
        if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 2) set(dx < 0);
      }}
    >
      <div className="flex items-center">
        <div className="min-w-0 flex-1">{children}</div>
        <button
          type="button"
          className="size-10"
          aria-label={t("Altre azioni") + " · " + task.title}
          aria-expanded={open}
          onClick={() => set(!open)}
        >
          <MoreHorizontal aria-hidden className="mx-auto size-4 text-muted-foreground" />
        </button>
      </div>
      {open && (
        <div className="flex flex-wrap items-center gap-2 bg-muted/40 p-2 text-xs">
          <button
            type="button"
            className="min-h-10 rounded-lg border bg-background px-3"
            onClick={() => {
              set(false);
              complete();
            }}
          >
            {nextLabel}
          </button>
          <button
            type="button"
            className="min-h-10 rounded-lg border bg-background px-3"
            onClick={() => {
              set(false);
              actions.onPostpone(1);
            }}
          >
            {t("A domani")}
          </button>
          {actions.onAssign && (
            <div className="max-w-40">
              <TaskRowAssignee
                company={task.company_id}
                current={task.assigned_to}
                title={task.title}
                name={[
                  task.assigned_profile?.first_name,
                  task.assigned_profile?.last_name,
                ]
                  .filter(Boolean)
                  .join(" ")}
                onAssign={actions.onAssign}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
