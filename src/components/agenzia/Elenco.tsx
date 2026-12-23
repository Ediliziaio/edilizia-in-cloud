/** Un elenco solo per tutte le pagine: tabella ordinabile su computer, schede sotto i 1024px. Le colonne si scrivono una volta. */
import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useSottoLarghezza } from "@/hooks/useSottoLarghezza";
import { cn } from "@/lib/utils";

export interface Colonna<T> {
  titolo: string; cella: (r: T) => ReactNode;
  /** Sulla scheda del telefono: in cima, a tutta larghezza in fondo, o (di serie) una casella col suo titolo. */
  posto?: "testa" | "riga" | "azioni";
  numero?: boolean;
  /** Con questo la colonna si ordina. I vuoti finiscono sempre in fondo. */
  ordina?: (r: T) => number | string | null;
  classe?: string;
}

export function Elenco<T>({ righe, colonne, chiave, etichetta }: { righe: T[]; colonne: Colonna<T>[]; chiave: (r: T) => string; etichetta: string }) {
  const stretto = useSottoLarghezza(1024);
  const [ordine, setOrdine] = useState<{ titolo: string; giu: boolean } | null>(null);
  const per = ordine && colonne.find((c) => c.titolo === ordine.titolo)?.ordina;
  const viste = !per ? righe : [...righe].sort((a, b) => {
    const x = per(a), y = per(b);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return (typeof x === "string" ? x.localeCompare(String(y), "it") : x - Number(y)) * (ordine.giu ? -1 : 1);
  });
  const premi = (c: Colonna<T>) => setOrdine((o) => (o?.titolo !== c.titolo ? { titolo: c.titolo, giu: !!c.numero } : o.giu === !!c.numero ? { ...o, giu: !o.giu } : null));

  if (stretto) return (
    <ul aria-label={etichetta} className="divide-y">{viste.map((r) => (
      <li key={chiave(r)} className="space-y-2.5 p-3 sm:px-4">
        {colonne.filter((c) => c.posto === "testa").map((c) => <div key={c.titolo} className="text-sm">{c.cella(r)}</div>)}
        {colonne.some((c) => !c.posto) && <dl className="grid grid-cols-3 gap-x-3 gap-y-2 text-sm sm:grid-cols-[repeat(auto-fit,minmax(5.75rem,1fr))]">{colonne.filter((c) => !c.posto).map((c) => <div key={c.titolo} className="min-w-0"><dt className="text-xs text-muted-foreground">{c.titolo}</dt><dd className="break-words font-medium tabular-nums">{c.cella(r)}</dd></div>)}</dl>}
        {colonne.filter((c) => c.posto === "riga").map((c) => <div key={c.titolo} className="text-sm">{c.cella(r)}</div>)}
        {colonne.filter((c) => c.posto === "azioni").map((c) => <div key={c.titolo} className="flex flex-wrap gap-1.5">{c.cella(r)}</div>)}
      </li>
    ))}</ul>
  );
  return (
    <Table aria-label={etichetta} className="text-[13px]">
      <TableHeader><TableRow className="bg-muted/40 hover:bg-muted/40">{colonne.map((c) => {
        const attiva = ordine?.titolo === c.titolo, Icona = !attiva ? ArrowUpDown : ordine.giu ? ArrowDown : ArrowUp;
        return <TableHead key={c.titolo} aria-sort={attiva ? (ordine.giu ? "descending" : "ascending") : undefined} className={cn("h-9 whitespace-nowrap px-2.5 text-xs first:pl-4 last:pr-4", c.numero && "text-right")}>
          {c.posto === "azioni" ? <span className="sr-only">{c.titolo}</span> : c.ordina ? <button type="button" onClick={() => premi(c)} className="inline-flex min-h-7 items-center gap-1 rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{c.titolo}<Icona aria-hidden="true" className={cn("size-3", attiva ? "text-foreground" : "opacity-40")} /></button> : c.titolo}
        </TableHead>; })}</TableRow></TableHeader>
      <TableBody>{viste.map((r) => <TableRow key={chiave(r)}>{colonne.map((c) => <TableCell key={c.titolo} className={cn("px-2.5 py-2 align-middle first:pl-4 last:pr-4", c.numero && "whitespace-nowrap text-right tabular-nums", c.classe)}>{c.posto === "azioni" ? <div className="flex justify-end gap-1.5">{c.cella(r)}</div> : c.cella(r)}</TableCell>)}</TableRow>)}</TableBody>
    </Table>
  );
}
