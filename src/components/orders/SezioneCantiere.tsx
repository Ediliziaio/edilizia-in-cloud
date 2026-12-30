import { ChevronDown, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function SezioneCantiere({
  icona: Icona,
  titolo,
  children,
  onToggle,
}: {
  icona: LucideIcon;
  titolo: string;
  children: ReactNode;
  onToggle?: (aperta: boolean) => void;
}) {
  const t = useT();
  return (
    <details
      className="group/sezione min-w-0 rounded-xl border border-slate-200 bg-card open:border-blue-200 dark:border-border"
      onToggle={(e) => onToggle?.(e.currentTarget.open)}
    >
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-[color:var(--blu)] hover:bg-slate-50 focus-visible:outline-primary dark:text-white dark:hover:bg-muted [&::-webkit-details-marker]:hidden">
        <Icona aria-hidden className="size-4 shrink-0 text-orange-600" />
        {titolo}
        <span
          aria-hidden
          className="ml-auto flex items-center gap-1 text-xs font-medium text-muted-foreground"
        >
          <span className="hidden sm:inline group-open/sezione:!hidden">
            {t("Mostra")}
          </span>
          <span className="hidden sm:group-open/sezione:inline">
            {t("Nascondi")}
          </span>
          <ChevronDown className="size-4 group-open/sezione:rotate-180" />
        </span>
      </summary>
      <div className="px-3 pb-3">{children}</div>
    </details>
  );
}
