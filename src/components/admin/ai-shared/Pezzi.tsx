/** Pezzi piccoli in comune tra le schede AI e Assistenza del superadmin: stato a parole, riquadro col titolo, avviso. */
import type { ReactNode } from "react";
import { AlertTriangle, ChevronDown, type LucideIcon } from "lucide-react";
import type { TonoNumero } from "@/components/admin/NumeriPagina";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const TONI: Record<TonoNumero, string> = {
  neutro: "text-foreground",
  buono: "text-emerald-700 dark:text-emerald-300",
  attenzione: "text-orange-700 dark:text-orange-300",
  critico: "text-red-700 dark:text-red-300",
  spento: "text-muted-foreground",
};

/** Lo stato in una tabella: la parola colorata, senza pillola. */
export function Stato({ tono = "neutro", title, className, children }: { tono?: TonoNumero; title?: string; className?: string; children: ReactNode }) {
  return <span title={title} className={cn("whitespace-nowrap text-xs font-medium", TONI[tono], className)}>{children}</span>;
}

/** Una sezione della scheda: titolo, eventuale nota e comandi su una riga, poi il contenuto (`pieno` per le tabelle). */
export function Riquadro({ titolo, icona: Icona, nota, azioni, pieno, className, children }: {
  titolo: ReactNode;
  icona?: LucideIcon;
  nota?: ReactNode;
  azioni?: ReactNode;
  pieno?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <Card className={cn("min-w-0 overflow-hidden", className)}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:px-4">
        <div className="min-w-0 flex-[1_1_14rem]">
          <h3 className="flex items-center gap-2 text-sm font-semibold">{Icona && <Icona aria-hidden="true" className="size-4 shrink-0 text-orange-600" />}<span className="min-w-0">{titolo}</span></h3>
          {nota && <p className="mt-0.5 text-xs text-muted-foreground">{nota}</p>}
        </div>
        {azioni && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{azioni}</div>}
      </div>
      {children && (pieno ? <div className="border-t">{children}</div> : <div className="space-y-3 border-t p-3 sm:px-4">{children}</div>)}
    </Card>
  );
}

/** Un avviso che resta in pagina: arancio, rosso solo per un errore vero. */
export function Avviso({ critico, azioni, className, children }: { critico?: boolean; azioni?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div role={critico ? "alert" : undefined} className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-3 py-2 text-xs",
      critico ? "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200" : "border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-200", className)}>
      <AlertTriangle aria-hidden="true" className={cn("size-4 shrink-0", critico ? "text-red-600" : "text-orange-600")} />
      <div className="min-w-0 flex-1 basis-40">{children}</div>
      {azioni}
    </div>
  );
}

/** La freccia che apre il dettaglio di una riga. */
export function ApriRiga({ aperta, nome, onClick }: { aperta: boolean; nome: string; onClick: () => void }) {
  return (
    <Button type="button" variant="ghost" size="icon" className="h-7 w-7" aria-expanded={aperta} aria-label={`${aperta ? "Chiudi" : "Apri"}: ${nome}`} onClick={onClick}>
      <ChevronDown aria-hidden="true" className={cn("h-4 w-4 transition-transform", aperta && "rotate-180")} />
    </Button>
  );
}

/** Pochi numeri di un riquadro, su una riga: quelli della pagina stanno in `NumeriPagina`. */
export function Valori({ voci, className }: { voci: readonly { nome: string; valore: ReactNode; tono?: TonoNumero; spiega?: string }[]; className?: string }) {
  return (
    <dl className={cn("flex flex-wrap gap-x-5 gap-y-1 text-xs", className)}>
      {voci.map(({ nome, valore, tono = "neutro", spiega }) => (
        <div key={nome} className="flex items-baseline gap-1.5" title={spiega}>
          <dt className="text-muted-foreground">{nome}</dt><dd className={cn("text-sm font-semibold tabular-nums", TONI[tono])}>{valore}</dd>
        </div>
      ))}
    </dl>
  );
}
