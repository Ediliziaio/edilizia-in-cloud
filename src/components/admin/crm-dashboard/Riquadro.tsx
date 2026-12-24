/**
 * Il riquadro dei cruscotti marketing: titolo, nota e comandi su una riga, poi attesa, errore, vuoto o contenuto.
 * Con `tabella` il contenuto arriva ai bordi, come negli elenchi.
 */
import type { ComponentProps, ReactNode } from "react";
import { AlertTriangle, Loader2, type LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { TableCell, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

export function Riquadro({ titolo, icona: Icona, nota, destra, inAttesa, errore, vuoto, tabella, piede, className, children }: {
  titolo: ReactNode;
  icona?: LucideIcon;
  /** Periodo o fonte dei numeri, accanto al titolo. */
  nota?: ReactNode;
  destra?: ReactNode;
  inAttesa?: boolean;
  /** Se c'è, sta al posto del contenuto. */
  errore?: ReactNode;
  /** Idem: cosa manca e cosa fare. */
  vuoto?: ReactNode;
  tabella?: boolean;
  /** Spiegazione in fondo, piccola. */
  piede?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  const avviso = errore || vuoto;
  return (
    <Card className={cn("min-w-0 overflow-hidden", className)}>
      <div className={cn("flex min-h-10 flex-wrap items-center gap-x-2.5 gap-y-1.5 px-3 py-1.5", tabella && !inAttesa && !avviso && "border-b")}>
        <h2 className="flex min-w-0 items-center gap-1.5 text-sm font-semibold">
          {Icona && <Icona aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />}{titolo}
        </h2>
        {nota && <span className="min-w-0 text-xs text-muted-foreground">{nota}</span>}
        {destra && <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center gap-2">{destra}</div>}
      </div>
      {inAttesa
        ? <div role="status" aria-label="Caricamento" className="flex justify-center py-8 text-muted-foreground"><Loader2 aria-hidden="true" className="h-5 w-5 animate-spin" /></div>
        : avviso
          ? <div role={errore ? "alert" : undefined} className="px-3 pb-5 pt-2 text-center text-sm text-muted-foreground">{avviso}</div>
          : children && <div className={tabella ? "[&_table]:text-[13px] [&_td]:px-3 [&_td]:py-2 [&_td.tabular-nums]:whitespace-nowrap [&_th]:px-3" : "px-3 pb-3"}>{children}</div>}
      {piede && !inAttesa && !avviso && <p className={cn("px-3 pb-2.5 text-xs text-muted-foreground", tabella && "border-t pt-2")}>{piede}</p>}
    </Card>
  );
}

/** Fascia arancio: cosa non va e il comando per rimediare, sempre in vista. */
export function Avviso({ icona: Icona = AlertTriangle, azione, ruolo, className, children }: { icona?: LucideIcon; azione?: ReactNode; ruolo?: "alert" | "status"; className?: string; children: ReactNode }) {
  return (
    <div role={ruolo} className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-[13px] text-orange-800 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-200", className)}>
      <Icona aria-hidden="true" className="h-4 w-4 shrink-0 text-orange-600" />
      <div className="min-w-0 flex-1 basis-60">{children}</div>
      {azione}
    </div>
  );
}

/** Righe con una barretta proporzionale: nome, cifra, barra. */
export function Barrette({ righe, colore = "bg-primary" }: { righe: readonly { nome: string; valore: number; testo?: string }[]; colore?: string }) {
  const massimo = Math.max(1, ...righe.map((r) => r.valore));
  return (
    <ul className="space-y-2 text-[13px]">
      {righe.map((r) => (
        <li key={r.nome}>
          <div className="mb-1 flex justify-between gap-2">
            <span className="truncate" title={r.nome}>{r.nome}</span>
            <span className="shrink-0 tabular-nums text-muted-foreground">{r.testo ?? r.valore.toLocaleString("it-IT", { useGrouping: "always" })}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded bg-muted">
            <div className={cn("h-full rounded", colore)} style={{ width: r.valore > 0 ? `${Math.max(2, (r.valore / massimo) * 100)}%` : 0 }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Riga di tabella che da telefono diventa una scheda su due colonne: le celle sono `Dato`, la testata sta in `max-md:sr-only`. */
export function RigaScheda({ className, ...resto }: ComponentProps<typeof TableRow>) {
  return <TableRow className={cn("max-md:grid max-md:grid-cols-2 max-md:gap-x-3 max-md:gap-y-1 max-md:px-3 max-md:py-2.5 max-md:text-[13px] max-md:[&>td]:min-w-0 max-md:[&>td]:max-w-none max-md:[&>td]:!p-0 max-md:[&>td]:text-left", className)} {...resto} />;
}

/** Cella di `RigaScheda`: da telefono scrive davanti il nome della colonna. */
export function Dato({ nome, children, ...resto }: ComponentProps<typeof TableCell> & { nome: string }) {
  return <TableCell {...resto}><span className="text-muted-foreground md:hidden">{nome}: </span>{children}</TableCell>;
}
