/** Pezzi comuni delle pagine dello studio: stato del caricamento, ricerca, filtro per persona. */
import type { ReactNode, SelectHTMLAttributes } from "react";
import { Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { erroreStudio } from "@/lib/commercialista/erroreStudio";
import type { CollegaStudio } from "@/lib/commercialista/clientiStudio";

export function Scelta({ className, ...p }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...p} className={cn("h-9 min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70 print:h-auto print:appearance-none print:border-0 print:!px-2 print:!py-0", className)} />;
}

export function CercaStudio({ valore, onChange, etichetta }: { valore: string; onChange: (v: string) => void; etichetta: string }) {
  return (
    <div className="relative min-w-0 flex-[1_1_12rem]">
      <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input type="search" aria-label={etichetta} placeholder={etichetta} value={valore} onChange={(e) => onChange(e.target.value)} className="h-9 pl-8" />
    </div>
  );
}

export function FiltroPersona({ valore, onChange, colleghi }: { valore: string; onChange: (v: string) => void; colleghi: CollegaStudio[] }) {
  return (
    <Scelta aria-label="Chi se ne occupa" value={valore} onChange={(e) => onChange(e.target.value)}>
      <option value="">Tutto lo studio</option>
      <option value="io">Solo i miei</option>
      <option value="nessuno">Senza responsabile</option>
      {colleghi.filter((c) => !c.sono_io).map((c) => <option key={c.user_id} value={c.user_id}>{c.nome}</option>)}
    </Scelta>
  );
}

/** Errore o attesa; altrimenti la pagina. */
export function StatoLettura({ q, children }: { q: { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown }; children: ReactNode }) {
  if (q.isError) return (
    <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-4 text-sm">
      {erroreStudio(q.error)}<Button size="sm" variant="outline" onClick={() => void q.refetch()}>Riprova</Button>
    </div>
  );
  if (q.isPending) return <p role="status" className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 aria-hidden="true" className="size-4 animate-spin" /> Caricamento…</p>;
  return <>{children}</>;
}

/** Riga dei filtri: sul telefono la ricerca sta da sola e le tendine a due a due. */
export const rigaFiltri = "grid grid-cols-2 items-center gap-2 print:hidden sm:flex sm:flex-wrap [&>div:first-child]:col-span-2";
export const collegamento = "font-medium text-blue-700 hover:underline dark:text-blue-300";
export const riquadro = "min-w-0 rounded-xl border bg-card shadow-sm";

/** I gruppi dell'elenco con quanti sono: un clic filtra. In stampa resta solo il gruppo scelto, come titolo dell'elenco. */
export function Gruppi({ etichetta, valore, onChange, gruppi }: { etichetta: string; valore: string; onChange: (v: string) => void; gruppi: { value: string; label: string; n: number | string; grave?: boolean }[] }) {
  return (
    <div role="group" aria-label={etichetta} className="studio-filtri flex flex-wrap gap-1">
      {gruppi.map((g) => (
        <button key={g.value} type="button" aria-pressed={valore === g.value} onClick={() => onChange(g.value)}
          className={cn("h-9 shrink-0 whitespace-nowrap rounded-lg border border-transparent transition-colors px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-3", valore === g.value ? "font-semibold text-primary print:h-auto print:bg-transparent print:px-0" : "text-muted-foreground hover:bg-muted print:hidden")}>
          {g.label} <span className={cn("tabular-nums", g.grave && Number(g.n) > 0 && "font-medium text-red-700 dark:text-red-300")}>{g.n}</span>
        </button>
      ))}
    </div>
  );
}

/** Quanto è fatto, su quanto. */
export function Barra({ etichetta, fatti, totale, className }: { etichetta: string; fatti: number; totale: number; className?: string }) {
  return (
    <span role="progressbar" aria-label={etichetta} aria-valuemin={0} aria-valuemax={totale} aria-valuenow={fatti} className={cn("block h-2 overflow-hidden rounded-full bg-blue-100 [print-color-adjust:exact] dark:bg-blue-950", className)}>
      <span className="block h-full rounded-full bg-primary motion-safe:transition-[width] motion-safe:duration-200" style={{ width: `${totale ? (fatti / totale) * 100 : 0}%` }} />
    </span>
  );
}
