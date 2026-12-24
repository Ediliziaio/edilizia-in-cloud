import type { ReactNode } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function ElencoSalute({ title, description, toolbar, children }: {
  title: string;
  description: string;
  toolbar?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="min-w-0 overflow-hidden rounded-xl border bg-card">
      {/* Titolo e filtri sulla stessa riga: a capo ci va il gruppo dei filtri, solo se non ci sta. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-3 py-2.5 sm:px-4">
        <div className="min-w-0 flex-[1_1_18rem]">
          <h2 className="text-sm font-semibold">{title}</h2>
          <p className="text-xs text-muted-foreground max-sm:line-clamp-2">{description}</p>
        </div>
        {toolbar && <div className="flex min-w-0 flex-[1_1_22rem] flex-wrap items-center gap-2 sm:justify-end">{toolbar}</div>}
      </div>
      {children}
    </section>
  );
}

export function Cerca({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <div className="relative min-w-0 max-w-72 grow basis-48 max-sm:max-w-none">
      <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input type="search" aria-label={label} placeholder={label + "…"} value={value} onChange={(e) => onChange(e.target.value)} className="h-8 pl-8 text-xs" />
    </div>
  );
}

export function Filtro({ label, value, onChange, children }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="h-8 max-w-full rounded-md border bg-background px-2.5 text-xs max-sm:min-w-0 max-sm:grow max-sm:basis-32 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </select>
  );
}

export function FineElenco({ mostrati, totale, onMore }: { mostrati: number; totale: number; onMore: () => void }) {
  if (totale === 0) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/15 px-3 py-2 text-xs text-muted-foreground sm:px-4">
      <span role="status">{Math.min(mostrati, totale)} di {totale} risultati</span>
      {mostrati < totale && <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={onMore}>Mostra altri</Button>}
    </div>
  );
}

export function Vuoto({ children }: { children: ReactNode }) {
  return <p className="px-3 py-6 text-sm text-muted-foreground sm:px-4">{children}</p>;
}
