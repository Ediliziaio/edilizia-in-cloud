/**
 * I pezzi comuni delle schede di «Fornitori»: la riga dei numeri e il pannello con ricerca, filtri,
 * conteggio ed elenco. Tutte le schede li usano nello stesso ordine, così passando dall'una
 * all'altra la barra delle schede, i numeri e l'elenco restano allo stesso posto.
 */
import { useState, type ReactNode } from "react";
import { Search, Truck, type LucideIcon } from "lucide-react";
import { ContenutoNumero } from "@/components/ui/riquadro-numero";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface NumeroFornitori {
  icon: LucideIcon;
  valore: ReactNode;
  etichetta: string;
  nota?: string;
  /** Arancione: c'è qualcosa da sistemare. */
  attenzione?: boolean;
  /** Con un'azione il riquadro diventa un filtro da premere. */
  onClick?: () => void;
  premuto?: boolean;
}

export function RigaNumeri({ numeri }: { numeri: NumeroFornitori[] }) {
  return (
    <div className="grid grid-cols-2 gap-2 md:grid-cols-4 max-lg:[&_.eic-numero-nota]:hidden md:[&_.eic-numero-testo>span]:truncate">
      {numeri.map(({ attenzione, onClick, premuto, ...n }) =>
        onClick ? (
          <button
            key={n.etichetta}
            type="button"
            className="eic-numero text-left"
            data-colore={attenzione ? "arancio" : undefined}
            aria-pressed={!!premuto}
            onClick={onClick}
          >
            <ContenutoNumero {...n} />
          </button>
        ) : (
          <div key={n.etichetta} className="eic-numero" data-colore={attenzione ? "arancio" : undefined}>
            <ContenutoNumero {...n} />
          </div>
        ),
      )}
    </div>
  );
}

export type MemoriaElenco = Map<string, unknown>;

/**
 * Come `useState`, ma il valore resta nella memoria data dalla pagina: aprendo un fornitore o un'altra
 * scheda e tornando indietro, ricerca e filtri si ritrovano com'erano.
 */
export function useRicordato<T>(memoria: MemoriaElenco | undefined, chiave: string, iniziale: T) {
  const [valore, setValore] = useState<T>(() => (memoria?.has(chiave) ? (memoria.get(chiave) as T) : iniziale));
  const cambia = (nuovo: T) => {
    memoria?.set(chiave, nuovo);
    setValore(nuovo);
  };
  return [valore, cambia] as const;
}

/** Pannello bianco unico: filtri, riga col conteggio e i comandi dell'elenco, elenco. */
export function PannelloElenco({
  titolo,
  ricerca,
  filtri,
  conto,
  azioni,
  children,
}: {
  /** Letto dai lettori di schermo: a vista lo dice già la scheda aperta. */
  titolo: string;
  ricerca?: { valore: string; onCambia: (v: string) => void; segnaposto: string; etichetta: string };
  filtri?: ReactNode;
  conto?: ReactNode;
  azioni?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-xl border bg-card">
      <h2 className="sr-only">{titolo}</h2>
      {(ricerca || filtri) && (
        <div className="flex flex-col gap-2 p-3 xl:flex-row xl:items-center">
          {ricerca && (
            <div className="relative min-w-0 xl:flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder={ricerca.segnaposto}
                aria-label={ricerca.etichetta}
                value={ricerca.valore}
                onChange={(e) => ricerca.onCambia(e.target.value)}
                className="ricerca-piena h-9 w-full pl-9"
              />
            </div>
          )}
          {filtri && (
            <div className="grid min-w-0 grid-cols-2 gap-2 md:auto-cols-fr md:grid-flow-col md:grid-cols-none xl:flex xl:shrink-0 [&_button]:h-9 [&_button>span]:flex-1 [&_button>span]:text-left xl:[&_button]:w-32 2xl:[&_button]:w-36">
              {filtri}
            </div>
          )}
        </div>
      )}
      {(conto || azioni) && (
        <div
          className={cn(
            "flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-1.5",
            (ricerca || filtri) && "border-t",
          )}
        >
          <div className="min-w-0 text-xs text-muted-foreground" aria-live="polite">{conto}</div>
          {azioni && <div className="flex shrink-0 items-center gap-1">{azioni}</div>}
        </div>
      )}
      <div className="border-t">{children}</div>
    </section>
  );
}

export function ElencoVuoto({ titolo, testo, azione }: { titolo: string; testo?: string; azione?: ReactNode }) {
  return (
    <div className="px-4 py-10 text-center text-muted-foreground">
      <Truck className="mx-auto mb-3 h-8 w-8 opacity-50" strokeWidth={1.5} aria-hidden="true" />
      <p className="font-medium text-foreground">{titolo}</p>
      {testo && <p className="mt-1 text-sm">{testo}</p>}
      {azione && <div className="mt-3">{azione}</div>}
    </div>
  );
}

export function StatoFornitore({ attivo, testo }: { attivo: boolean; testo: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 rounded-full px-2 py-0.5 text-xs",
        attivo ? "bg-emerald-50 text-emerald-700" : "bg-muted text-slate-600",
      )}
    >
      {testo}
    </span>
  );
}

const testoIntero = (v: ReactNode) => (typeof v === "string" ? v : undefined);

/** Una cella con due righe corte: la principale e, sotto, il dettaglio. */
export function DueRighe({ sopra, sotto, destra }: { sopra: ReactNode; sotto?: ReactNode; destra?: boolean }) {
  return (
    <div className={cn("min-w-0", destra && "text-right tabular-nums")}>
      <div className="truncate" title={testoIntero(sopra)}>{sopra}</div>
      {sotto && <div className="truncate text-xs text-muted-foreground" title={testoIntero(sotto)}>{sotto}</div>}
    </div>
  );
}

/** Il clic sulla riga apre il fornitore, ma non quando si preme un pulsante o un link dentro la riga. */
export const suRiga = (apri: () => void) => (e: { target: EventTarget }) => {
  if (!(e.target as HTMLElement).closest("button, a, input, [role=checkbox]")) apri();
};

/** Celle più basse e strette del normale: più fornitori in vista, tutto su una riga. */
export const CLASSI_TABELLA =
  "table-fixed [&_td]:px-3 [&_td]:py-2.5 [&_th]:h-10 [&_th]:whitespace-nowrap [&_th]:px-3 [&_th]:text-xs";

/** Euro interi, per i riepiloghi: i centesimi stanno nelle righe di «Ordini e pagamenti» e nel dettaglio. */
export const euro = (valore: number) =>
  new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: true }).format(valore);
