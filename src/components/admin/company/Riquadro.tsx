/**
 * I due pezzi con cui sono fatte tutte le sezioni della scheda azienda: il riquadro col titolo su una riga
 * e la tabella con un dato per colonna, che sul telefono diventa un elenco.
 */
import type { KeyboardEvent, ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

export function Riquadro({ titolo, nota, destra, children, className }: {
  titolo: ReactNode; /** Quanti sono, o a cosa si riferisce: accanto al titolo, in grigio. */ nota?: ReactNode;
  destra?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <Card className={cn("min-w-0 overflow-hidden", className)}>
      <div className="flex min-h-10 flex-wrap items-center gap-2 border-b px-3 py-1.5">
        <h2 className="text-sm font-semibold">{titolo}</h2>
        {nota != null && nota !== "" && <span className="min-w-0 text-xs text-muted-foreground">{nota}</span>}
        {destra && <div className="ml-auto flex flex-wrap items-center gap-2">{destra}</div>}
      </div>
      {children}
    </Card>
  );
}

export interface ColonnaScheda<T> {
  nome: ReactNode;
  cella: (riga: T) => ReactNode;
  destra?: boolean;
  /** Sul tablet non c'è posto: il dato deve restare leggibile in un'altra colonna. */
  soloComputer?: boolean;
  /** Per i testi lunghi: `max-w-… truncate`. */
  classe?: string;
  title?: (riga: T) => string | undefined;
}

export function TabellaScheda<T>({ colonne, righe, chiave, telefono, onRiga, spenta, evidenzia, nome }: {
  colonne: readonly ColonnaScheda<T>[];
  righe: readonly T[];
  chiave: (riga: T) => string;
  telefono: (riga: T) => ReactNode;
  onRiga?: (riga: T) => void;
  spenta?: (riga: T) => boolean;
  evidenzia?: (riga: T) => boolean;
  /** Per i lettori di schermo, quando in pagina ci sono più tabelle. */
  nome?: string;
}) {
  const tono = (riga: T) => cn(spenta?.(riga) && "opacity-60", evidenzia?.(riga) && "bg-orange-50 hover:bg-orange-50 dark:bg-orange-950/40");
  const apre = (riga: T) => onRiga && {
    role: "button", tabIndex: 0, onClick: () => onRiga(riga),
    onKeyDown: (e: KeyboardEvent) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onRiga(riga); } },
  };
  return (
    <>
      <ul className="divide-y text-sm md:hidden">
        {righe.map((riga) => <li key={chiave(riga)} {...apre(riga)} className={cn("px-3 py-2", tono(riga))}>{telefono(riga)}</li>)}
      </ul>
      <Table aria-label={nome} wrapperClassName="hidden md:block" className="md:max-xl:[&_td]:px-1.5 md:max-xl:[&_th]:px-1.5 md:max-xl:[&_tr>:first-child]:pl-3 md:max-xl:[&_tr>:last-child]:pr-3">
        <TableHeader>
          <TableRow>{colonne.map((c, i) => <TableHead key={i} className={cn(c.destra && "text-right", c.soloComputer && "max-xl:hidden")}>{c.nome}</TableHead>)}</TableRow>
        </TableHeader>
        <TableBody>
          {righe.map((riga) => (
            <TableRow key={chiave(riga)} {...apre(riga)} className={cn("whitespace-nowrap", onRiga && "cursor-pointer", tono(riga))}>
              {colonne.map((c, i) => <TableCell key={i} title={c.title?.(riga)} className={cn(c.destra && "text-right tabular-nums", c.soloComputer && "max-xl:hidden", c.classe)}>{c.cella(riga)}</TableCell>)}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  );
}

/** Nome a sinistra e valore a destra, una riga per dato. Le voci `null`/`false` si saltano. */
export function ElencoDati({ dati, className }: { dati: (readonly [ReactNode, ReactNode] | false | null | undefined | "" | 0)[]; className?: string }) {
  return (
    <dl className={cn("divide-y text-sm", className)}>
      {dati.map((d, i) => d && (
        <div key={i} className="flex min-h-7 items-center justify-between gap-3">
          <dt className="shrink-0 text-muted-foreground max-sm:max-w-[60%]">{d[0]}</dt><dd className="min-w-0 text-right font-medium max-sm:break-words sm:truncate">{d[1]}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Sotto una tabella a pagine: quanti sono e avanti/indietro. Con una pagina sola resta il conto. */
export function PagineScheda({ testo, pagina, pagine, onCambia }: { testo: ReactNode; pagina: number; pagine: number; onCambia: (p: number) => void }) {
  return (
    <div className="flex items-center justify-between gap-2 border-t px-3 py-1.5 text-xs text-muted-foreground">
      <span>{testo}{pagine > 1 && ` · Pagina ${pagina + 1} di ${pagine}`}</span>
      {pagine > 1 && (
        <div className="flex gap-1">
          <Button variant="outline" size="icon" className="h-8 w-8" disabled={pagina === 0} onClick={() => onCambia(pagina - 1)} aria-label="Pagina precedente"><ChevronLeft className="h-3.5 w-3.5" /></Button>
          <Button variant="outline" size="icon" className="h-8 w-8" disabled={pagina >= pagine - 1} onClick={() => onCambia(pagina + 1)} aria-label="Pagina successiva"><ChevronRight className="h-3.5 w-3.5" /></Button>
        </div>
      )}
    </div>
  );
}

export function SchedaInAttesa() {
  return <div role="status" aria-label="Caricamento" className="space-y-2 p-3">{[0, 1, 2].map((i) => <div key={i} className="h-7 animate-pulse rounded bg-muted" />)}</div>;
}
