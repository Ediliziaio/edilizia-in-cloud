import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CheckCircle2, ChevronDown, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AdminOperationalPriority } from "@/lib/admin/dashboardPayloads";
export type OperationalPriority = AdminOperationalPriority;
const CATEGORIES: Record<string, string> = {
  guasto: "Servizio", cliente_a_rischio: "Clienti", insoluto: "Incassi", trial: "Abbonamenti",
  integrazione: "Integrazioni", purge: "Cestino", inattive: "Utilizzo", whatsapp: "WhatsApp", casella: "Email", ticket: "Assistenza",
};
/** Compact, read-only overview: expansion never dismisses or resolves an issue. */
export function OperationalPriorities({ items }: { items: OperationalPriority[] }) {
  const [expanded, setExpanded] = useState(false);
  const sorted = items.map((item, index) => ({ item, index })).sort((a, b) => a.item.urgenza - b.item.urgenza || a.index - b.index);
  const urgent = items.filter(item => item.urgenza <= 1).length;
  const visible = expanded ? sorted : sorted.slice(0, 3);
  if (!items.length) return <section aria-label="Controlli operativi" className="flex items-center gap-2 rounded-lg border bg-card px-4 py-3 text-sm">
    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" /><span>Nessuna criticità rilevata dai controlli operativi.</span>
  </section>;
  return <section aria-label="Priorità operative" className="overflow-hidden rounded-xl border bg-card">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5">
      <h2 className="text-sm font-semibold">Da controllare</h2>
      <p className="flex items-center gap-3 text-xs text-muted-foreground">
        {urgent > 0 && <span className="inline-flex items-center gap-1 text-destructive"><AlertTriangle className="h-3 w-3" aria-hidden="true" />{urgent} {urgent === 1 ? "urgente" : "urgenti"}</span>}
        <span>{items.length} {items.length === 1 ? "segnalazione" : "segnalazioni"}</span>
      </p>
    </div>
    <ul className="divide-y">
      {visible.map(({ item, index }) => <li key={`${item.tipo}-${index}`} className="flex items-start gap-3 px-4 py-2 hover:bg-muted/30">
        <span className="hidden w-24 shrink-0 rounded-md bg-muted px-2 py-1 text-center text-xs font-medium text-muted-foreground md:block">{CATEGORIES[item.tipo] ?? "Operatività"}</span>
        <div className="min-w-0 flex-1 flex flex-wrap items-baseline gap-2">
          <div className="flex flex-1 flex-wrap items-baseline gap-x-3 gap-y-1">
            <Link to={item.dove} className="text-sm font-medium leading-5 hover:underline underline-offset-2">{item.titolo}</Link>
            <span className={`text-[11px] ${item.urgenza <= 1 ? "rounded-full bg-destructive/10 px-2 py-0.5 font-medium text-destructive" : "text-muted-foreground"}`}>{item.urgenza <= 1 ? "Urgente" : item.urgenza === 2 ? "Da seguire" : "Monitoraggio"}</span>
          </div>
          {item.dettaglio && <details className="text-xs text-muted-foreground open:w-full">
            <summary aria-label={`Dettagli: ${item.titolo}`} className="w-fit cursor-pointer text-primary hover:underline">Dettagli</summary>
            <p className="mt-2 whitespace-pre-wrap break-words leading-5">{item.dettaglio}</p>
          </details>}
        </div>
        <Link to={item.dove} aria-label={`Apri: ${item.titolo}`} className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground">Apri<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" /></Link>
      </li>)}
    </ul>
    {items.length > 3 && <div className="border-t px-3 py-1.5">
      <Button type="button" variant="ghost" size="sm" className="h-8 gap-2 text-xs" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
        {expanded ? "Mostra meno" : items.length === 4 ? "Mostra un’altra segnalazione" : `Mostra altre ${items.length - 3} segnalazioni`}<ChevronDown className={`h-3.5 w-3.5 transition-transform ${expanded ? "rotate-180" : ""}`} aria-hidden="true" />
      </Button>
    </div>}
  </section>;
}
