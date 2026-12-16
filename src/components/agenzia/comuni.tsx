import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { erroreRiepilogo } from "@/lib/erroreRiepilogo";
import { cn } from "@/lib/utils";

export const CAMPO = "h-10 min-w-0 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
export const GRAVE = "text-red-700 dark:text-red-300";
export const AVVISO = "text-amber-800 dark:text-amber-300";
export const BENE = "text-emerald-700 dark:text-emerald-300";

export function Errore({ errore, riprova }: { errore: unknown; riprova: () => unknown }) {
  return <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-4 text-sm">{erroreRiepilogo(errore)} <Button size="sm" variant="outline" onClick={() => void riprova()}>Riprova</Button></div>;
}
export function Attesa({ children }: { children: ReactNode }) {
  return <p role="status" className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 aria-hidden="true" className="size-4 animate-spin" /> {children}</p>;
}
export function NessunCliente() {
  return (
    <div className="rounded-xl border bg-card p-5 text-sm">
      <p className="font-medium">Nessun cliente con i numeri aperti</p>
      <p className="mt-1 text-muted-foreground">Il cliente ti collega da Impostazioni → Persone → Da altre aziende, con la tua email, e ti dà i permessi di Marketing.</p>
    </div>
  );
}

/** Filtri con il conto accanto. «Tutti» è sempre il primo. */
export function Pillole({ etichetta, voci, scelta, onChange }: { etichetta: string; voci: { value: string; label: string; n?: number }[]; scelta: string; onChange: (v: string) => void }) {
  return (
    <div role="group" aria-label={etichetta} className="flex flex-wrap gap-1.5">
      {voci.map((v) => (
        <button key={v.value} type="button" aria-pressed={scelta === v.value} onClick={() => onChange(v.value)}
          className={cn("min-h-9 rounded-full border px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", scelta === v.value ? "border-foreground bg-foreground text-background" : "bg-card hover:bg-accent")}>
          {v.label}{v.n !== undefined && <span className="ml-1.5 tabular-nums opacity-70">{v.n.toLocaleString("it-IT")}</span>}
        </button>
      ))}
    </div>
  );
}
