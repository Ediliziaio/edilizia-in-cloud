/**
 * Un elenco del superadmin: tabella vera da tablet in su (una riga per voce, un dato per colonna, se non ci sta si
 * trascina di lato e i comandi restano in vista), righe compatte da telefono. Le colonne si scrivono una volta sola per tutt'e due.
 */
import { Fragment, useState, type ReactNode } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { ApriRiga } from "./Pezzi";

export interface ColonnaElenco<T> {
  titolo: string;
  cella: (riga: T) => ReactNode;
  /** Allineata a destra, cifre in colonna. */
  numero?: boolean;
  /** Classi della cella nella tabella, es. `max-w-md truncate`. */
  classe?: string;
  /** Si legge passando sopra: serve dove il testo è tagliato. */
  suggerimento?: (riga: T) => string | null | undefined;
  /** Da telefono: accanto al nome, su una riga sua, oppure via. Altrimenti «titolo valore» in fila con le altre, se c'è. */
  telefono?: "destra" | "intera" | "no";
  /** Colonna di contorno: su tablet lascia il posto alle altre. */
  soloLargo?: boolean;
}

export function ElencoTabella<T>({ nome, colonne, righe, chiave, comandi, dettaglio, aperte, onApri, classeRiga, onRiga, scelta }: {
  /** Nome della tabella per i lettori di schermo. */
  nome: string;
  colonne: readonly (ColonnaElenco<NoInfer<T>> | false | null | undefined)[];
  righe: readonly T[];
  chiave: (riga: NoInfer<T>) => string;
  /** Pulsanti in fondo alla riga. */
  comandi?: (riga: NoInfer<T>) => ReactNode;
  /** Si apre sotto la riga; niente freccia se torna vuoto. */
  dettaglio?: (riga: NoInfer<T>) => ReactNode;
  /** Le righe aperte, se le decide la pagina (altrimenti una alla volta, da sole). */
  aperte?: ReadonlySet<string>;
  onApri?: (id: string) => void;
  classeRiga?: (riga: NoInfer<T>) => string | false | undefined;
  /** Toccando la riga (non i suoi pulsanti). */
  onRiga?: (riga: NoInfer<T>) => void;
  scelta?: string | null;
}) {
  const [aperta, setAperta] = useState<string | null>(null);
  const eAperta = (id: string) => aperte ? aperte.has(id) : aperta === id;
  const apri = (id: string) => onApri ? onApri(id) : setAperta(aperta === id ? null : id);
  const viste = colonne.filter((c): c is ColonnaElenco<T> => !!c);
  const [prima, ...altre] = viste;
  const freccia = (id: string) => <ApriRiga aperta={eAperta(id)} nome="dettagli" onClick={() => apri(id)} />;
  const tocco = (riga: T) => onRiga && ((e: React.MouseEvent) => { if (!(e.target as HTMLElement).closest("a, button, input, [role=dialog], [role=switch]")) onRiga(riga); });

  return (
    <>
      <ul aria-label={nome} className="divide-y md:hidden">
        {righe.map((riga) => {
          const id = chiave(riga);
          const extra = dettaglio?.(riga);
          return (
            <li key={id} data-riga={id} onClick={tocco(riga)} className={cn("space-y-1.5 px-3 py-2.5 text-xs", onRiga && "cursor-pointer", scelta === id && "bg-orange-50/60 dark:bg-white/5", classeRiga?.(riga))}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1 break-words text-sm font-medium">{prima.cella(riga)}</div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {altre.filter((c) => c.telefono === "destra").map((c) => <Fragment key={c.titolo}>{c.cella(riga)}</Fragment>)}
                  {extra && freccia(id)}
                </div>
              </div>
              {altre.filter((c) => c.telefono === "intera").map((c) => <div key={c.titolo} className="break-words">{c.cella(riga)}</div>)}
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                <div className="flex min-w-0 flex-wrap gap-x-3 gap-y-0.5 text-muted-foreground">
                  {altre.filter((c) => !c.telefono).map((c) => { const valore = c.cella(riga); return valore !== "—" && <span key={c.titolo}>{c.titolo} <span className="tabular-nums text-foreground">{valore}</span></span>; })}
                </div>
                {comandi && <div className="ml-auto flex flex-wrap items-center justify-end gap-1">{comandi(riga)}</div>}
              </div>
              {eAperta(id) && extra}
            </li>
          );
        })}
      </ul>
      <Table wrapperClassName="hidden md:block" aria-label={nome}>
        <TableHeader>
          <TableRow className="whitespace-nowrap">
            {dettaglio && <TableHead className="w-10"><span className="sr-only">Dettagli</span></TableHead>}
            {viste.map((c) => <TableHead key={c.titolo} className={cn(c.numero && "text-right", c.soloLargo && "max-xl:hidden")}>{c.titolo}</TableHead>)}
            {comandi && <TableHead><span className="sr-only">Comandi</span></TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {righe.map((riga) => {
            const id = chiave(riga);
            const extra = dettaglio?.(riga);
            return (
              <Fragment key={id}>
                <TableRow data-riga={id} onClick={tocco(riga)} data-state={scelta === id ? "selected" : undefined} className={cn("whitespace-nowrap", onRiga && "cursor-pointer", classeRiga?.(riga))}>
                  {dettaglio && <TableCell className="py-2 pr-0">{extra && freccia(id)}</TableCell>}
                  {viste.map((c, i) => (
                    <TableCell key={c.titolo} title={c.suggerimento?.(riga) ?? undefined} className={cn("py-2.5", i === 0 && "font-medium", c.numero && "text-right tabular-nums", c.classe, c.soloLargo && "max-xl:hidden")}>{c.cella(riga)}</TableCell>
                  ))}
                  {comandi && <TableCell className="py-2 max-lg:sticky max-lg:right-0 max-lg:bg-card max-lg:px-2"><div className="flex items-center justify-end gap-1">{comandi(riga)}</div></TableCell>}
                </TableRow>
                {eAperta(id) && extra && (
                  <TableRow className="bg-muted/30 hover:bg-muted/30">
                    <TableCell />
                    <TableCell colSpan={viste.length + (comandi ? 1 : 0)} className="pt-1">{extra}</TableCell>
                  </TableRow>
                )}
              </Fragment>
            );
          })}
        </TableBody>
      </Table>
    </>
  );
}

/** Un testo lungo in una cella: una riga tagliata, tutto intero toccandola. */
export function TestoLungo({ testo, className }: { testo: string | null | undefined; className?: string }) {
  if (!testo?.trim()) return <>—</>;
  return (
    <Popover>
      <PopoverTrigger className={cn("block max-w-full truncate rounded text-left underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:max-w-64 xl:max-w-md", className)}>{testo}</PopoverTrigger>
      <PopoverContent align="start" collisionPadding={12} className="max-h-[min(28rem,70vh)] w-[36rem] max-w-[calc(100vw-1.5rem)] overflow-y-auto whitespace-pre-wrap break-words p-3 text-xs">{testo}</PopoverContent>
    </Popover>
  );
}
