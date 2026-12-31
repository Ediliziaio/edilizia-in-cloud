import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export function StudioPageHeader({
  title, description, icon: Icon, action,
}: {
  title: string;
  description?: string;
  icon: LucideIcon;
  action?: ReactNode;
}) {
  // In stampa il foglio deve dire di chi è: la regola generale nasconde ogni <header>.
  return (
    <header className="testata-pagina print:!flex flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="eic-icona-pagina eic-workspace-icon flex size-7 shrink-0 items-center justify-center text-[rgb(var(--brand-accent,249_115_22))]">
          <Icon aria-hidden="true" className="size-6" />
        </div>
        <div className="min-w-0">
          <h1 className="break-words text-lg font-bold leading-tight sm:text-xl">{title}</h1>
          {description && <div className="break-words text-xs sm:text-sm text-muted-foreground">{description}</div>}
        </div>
      </div>
      {action && <div className="max-w-full">{action}</div>}
    </header>
  );
}
