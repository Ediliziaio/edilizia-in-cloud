import { Search, X } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
export function TaskSearch({
  value,
  change,
  label,
}: {
  value: string;
  change: (s: string) => void;
  label: string;
}) {
  const t = useT();
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-xl border bg-background px-2.5 text-muted-foreground focus-within:ring-2 focus-within:ring-primary/25">
      <Search size={16} aria-hidden className="shrink-0" />
      <input
        className="h-10 min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => change(e.target.value)}
      />
      {value && (
        <button
          type="button"
          className="grid size-9 place-items-center"
          aria-label={t("Cancella")}
          onClick={() => change("")}
        >
          <X size={15} />
        </button>
      )}
    </div>
  );
}
export function TaskFilters<T extends string>({
  items,
  active,
  select,
}: {
  items: readonly (readonly [T, string, number])[];
  active: T;
  select: (key: T) => void;
}) {
  const t = useT();
  return (
    <div className="flex flex-wrap gap-1">
      {items.map(([id, label, n]) => (
        <button
          type="button"
          key={id}
          aria-pressed={id === active}
          onClick={() => select(id)}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-muted-foreground hover:bg-muted aria-pressed:bg-primary/10 aria-pressed:text-primary"
        >
          {t(label)} <span className="text-[11px] tabular-nums">{n}</span>
        </button>
      ))}
    </div>
  );
}
