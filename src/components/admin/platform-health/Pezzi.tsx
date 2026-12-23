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
    <section className="min-w-0 overflow-hidden rounded-xl border bg-card shadow-sm">
      <div className="border-b p-4 sm:px-5">
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        {toolbar && <div className="mt-3 flex flex-wrap items-center gap-2">{toolbar}</div>}
      </div>
      {children}
    </section>
  );
}

export function Cerca({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <div className="relative min-w-0 grow basis-56">
      <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
      <Input type="search" aria-label={label} placeholder={label + "…"} value={value} onChange={(e) => onChange(e.target.value)} className="h-9 pl-9" />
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
      className="h-9 max-w-full rounded-md border bg-background px-2.5 text-sm max-sm:min-w-0 max-sm:grow max-sm:basis-32 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </select>
  );
}

export function FineElenco({ mostrati, totale, onMore }: { mostrati: number; totale: number; onMore: () => void }) {
  if (totale === 0) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/15 px-4 py-2.5 text-xs text-muted-foreground sm:px-5">
      <span role="status">{Math.min(mostrati, totale)} di {totale} risultati</span>
      {mostrati < totale && <Button type="button" variant="outline" size="sm" onClick={onMore}>Mostra altri</Button>}
    </div>
  );
}

export function Vuoto({ children }: { children: ReactNode }) {
  return <p className="px-4 py-6 text-sm text-muted-foreground sm:px-5">{children}</p>;
}
