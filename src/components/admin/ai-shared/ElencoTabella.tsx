/**
 * Un elenco del superadmin: tabella vera da tablet in su (una riga per voce, un dato per colonna, se non ci sta si
 * trascina di lato e i comandi restano in vista), righe compatte da telefono. Le colonne si scrivono una volta sola per tutt'e due,
 * e si disegna solo la forma che si vede.
 */
import { Fragment, useState, type ReactNode } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { ApriRiga } from "./Pezzi";

/** Oltre queste righe il telefono disegna solo quelle vicine allo schermo: i campi di sistema sono più di novecento. */
const RIGHE_TANTE = 100;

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

export function ElencoTabella<T>({ nome, colonne, righe, chiave, comandi, dettaglio, aperte, onApri, classeRiga, onRiga, scelta, gruppo }: {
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
  /** Righe già in ordine di gruppo: il titolo compare quando cambia, con un totale a destra. */
  gruppo?: (riga: NoInfer<T>) => { nome: string; totale?: ReactNode };
}) {
  const [aperta, setAperta] = useState<string | null>(null);
  const telefono = useIsMobile();
  const tante = righe.length > RIGHE_TANTE;
  const eAperta = (id: string) => aperte ? aperte.has(id) : aperta === id;
  const apri = (id: string) => onApri ? onApri(id) : setAperta(aperta === id ? null : id);
  const viste = colonne.filter((c): c is ColonnaElenco<T> => !!c);
  const [prima, ...altre] = viste;
  const apreGruppo = (i: number) => { const g = gruppo?.(righe[i]); return g && (i === 0 || gruppo?.(righe[i - 1]).nome !== g.nome) ? g : null; };
  const freccia = (id: string) => <ApriRiga aperta={eAperta(id)} nome="dettagli" onClick={() => apri(id)} />;
  const tocco = (riga: T) => onRiga && ((e: React.MouseEvent) => { if (!(e.target as HTMLElement).closest("a, button, input, [role=dialog], [role=switch]")) onRiga(riga); });

  return (
    <>
      {telefono && <ul aria-label={nome} className="divide-y">
        {righe.map((riga, i) => {
          const id = chiave(riga);
          const extra = dettaglio?.(riga);
          const nuovo = apreGruppo(i);
          return (
            <Fragment key={id}>
            {nuovo && <li className="flex items-baseline justify-between gap-2 bg-muted/50 px-3 py-1.5 text-xs font-semibold"><span className="min-w-0 truncate">{nuovo.nome}</span><span className="shrink-0 tabular-nums">{nuovo.totale}</span></li>}
            <li data-riga={id} onClick={tocco(riga)} className={cn("space-y-1.5 px-3 py-2.5 text-xs", tante && "[contain-intrinsic-size:auto_5.5rem] [content-visibility:auto]", onRiga && "cursor-pointer", scelta === id && "bg-orange-50/60 dark:bg-white/5", classeRiga?.(riga))}>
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
            </Fragment>
          );
        })}
      </ul>}
      {!telefono && <Table aria-label={nome}>
        <TableHeader>
          <TableRow className="whitespace-nowrap">
            {dettaglio && <TableHead className="w-10"><span className="sr-only">Dettagli</span></TableHead>}
            {viste.map((c) => <TableHead key={c.titolo} className={cn(c.numero && "text-right", c.soloLargo && "max-xl:hidden")}>{c.titolo}</TableHead>)}
            {comandi && <TableHead><span className="sr-only">Comandi</span></TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {righe.map((riga, i) => {
            const id = chiave(riga);
            const extra = dettaglio?.(riga);
            const nuovo = apreGruppo(i);
            return (
              <Fragment key={id}>
                {nuovo && (
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableCell colSpan={viste.length + (dettaglio ? 1 : 0) + (comandi ? 1 : 0)} className="py-1.5 text-xs font-semibold">
                      <span className="flex justify-between gap-4"><span>{nuovo.nome}</span><span className="tabular-nums">{nuovo.totale}</span></span>
                    </TableCell>
                  </TableRow>
                )}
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
      </Table>}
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
