import type { ComponentProps, ReactNode } from "react";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export const taskRow = "task-row flex min-h-11 w-full cursor-pointer list-none items-center gap-2.5 rounded-lg px-2 text-start text-sm font-semibold hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary [&::-webkit-details-marker]:hidden";

/** Sezione a scomparsa della scheda attività: una sola forma, col riassunto di ciò che contiene. */
export function TaskSection({ title, hint, icon: Icon, children, className, ...props }:
  Omit<ComponentProps<"details">, "title"> & { title: ReactNode; hint?: ReactNode; icon?: LucideIcon }) {
  return <details {...props} className={cn("task-fold group/sezione", className)}>
    <summary className={cn(taskRow, "task-one-line")}>
      {Icon && <Icon size={16} aria-hidden className="shrink-0 text-muted-foreground" />}
      <b className="shrink-0 font-semibold">{title}</b>
      <ChevronRight size={15} aria-hidden className="shrink-0 text-muted-foreground transition-transform group-open/sezione:rotate-90 rtl:rotate-180" />
      {hint && <span className="ms-auto min-w-0 truncate ps-3 group-open/sezione:hidden text-xs font-normal text-muted-foreground">{hint}</span>}
    </summary>
    <div className="task-section-body px-2 pb-4 pt-1 sm:ps-9">{children}</div>
  </details>;
}
