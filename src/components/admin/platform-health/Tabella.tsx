import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export interface Colonna {
  titolo: string;
  /** Larghezza in pixel; senza, la colonna prende lo spazio che resta. */
  largo?: number;
  /** Compare solo se la tabella è larga almeno così; sotto, il valore passa nel dettaglio della riga. */
  da?: number;
  numero?: boolean;
}
export interface Riga {
  chiave: string;
  /** Nome in chiaro, per chi usa un lettore di schermo. */
  nome: string;
  celle: ReactNode[];
  dettaglio?: ReactNode;
}

/** Una voce per riga, mai a capo: quello che non ci sta si legge aprendo la riga. */
export function Tabella({ titolo, colonne, righe, totale }: {
  titolo: string;
  colonne: Colonna[];
  righe: Riga[];
  /** Riga finale: un valore per colonna, nello stesso ordine di `colonne`. */
  totale?: ReactNode[];
}) {
  const riquadro = useRef<HTMLDivElement>(null);
  const [spazio, misura] = useState(Infinity);
  const [aperte, apri] = useState<ReadonlySet<string>>(new Set());

  // Conta lo spazio della tabella, non dello schermo: accanto c'è il menu laterale.
  useLayoutEffect(() => {
    const elemento = riquadro.current;
    if (!elemento) return;
    const leggi = () => misura(elemento.clientWidth || Infinity);
    leggi();
    if (typeof ResizeObserver === "undefined") return;
    const osservatore = new ResizeObserver(leggi);
    osservatore.observe(elemento);
    return () => osservatore.disconnect();
  }, []);

  const indici = colonne.map((_, i) => i);
  const visibili = indici.filter((i) => (colonne[i].da ?? 0) <= spazio);
  const nascoste = indici.filter((i) => !visibili.includes(i));
  const espandibile = nascoste.length > 0 || righe.some((r) => r.dettaglio);
  const cambia = (chiave: string) => apri((prima) => {
    const nuove = new Set(prima);
    if (!nuove.delete(chiave)) nuove.add(chiave);
    return nuove;
  });

  return (
    <div ref={riquadro} className="min-w-0">
      <table aria-label={titolo} className="w-full table-fixed text-sm">
        <thead>
          <tr className="border-b bg-muted/40 text-xs text-muted-foreground">
            {visibili.map((i) => (
              <th key={i} scope="col" style={{ width: colonne[i].largo }}
                className={cn("truncate px-2 py-2 font-medium first:pl-3 last:pr-3 sm:first:pl-4", colonne[i].numero ? "text-right" : "text-left")}>{colonne[i].titolo}</th>
            ))}
            {espandibile && <th scope="col" className="w-10"><span className="sr-only">Dettagli</span></th>}
          </tr>
        </thead>
        <tbody>
          {righe.map((riga) => {
            const apribile = nascoste.length > 0 || !!riga.dettaglio;
            const aperta = apribile && aperte.has(riga.chiave);
            return (
              <Fragment key={riga.chiave}>
                <tr
                  className={cn("border-b last:border-b-0", apribile && "cursor-pointer hover:bg-muted/40", aperta && "bg-muted/30")}
                  onClick={apribile ? (e) => { if (!(e.target as HTMLElement).closest("a, button")) cambia(riga.chiave); } : undefined}
                >
                  {visibili.map((i) => {
                    const cella = riga.celle[i];
                    const Tag = i === 0 ? "th" : "td";
                    return (
                      <Tag key={i} scope={i === 0 ? "row" : undefined} title={typeof cella === "string" ? cella : undefined}
                        className={cn(aperta && i === 0 ? "break-words" : "truncate", "px-2 py-2 align-middle first:pl-3 last:pr-3 sm:first:pl-4", i === 0 ? "text-left font-medium" : "font-normal", colonne[i].numero && "text-right tabular-nums")}>
                        {cella ?? "—"}
                      </Tag>
                    );
                  })}
                  {espandibile && <td className="text-clip px-1 py-1 text-right">
                    {apribile && <button type="button" aria-expanded={aperta} aria-label={"Dettagli: " + riga.nome} onClick={() => cambia(riga.chiave)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <ChevronDown aria-hidden="true" className={cn("h-4 w-4 transition-transform", aperta && "rotate-180")} />
                    </button>}
                  </td>}
                </tr>
                {aperta && <tr className="border-b bg-muted/30 last:border-b-0">
                  <td colSpan={visibili.length + 1} className="space-y-3 px-3 pb-3 pt-1 sm:px-4">
                    {nascoste.length > 0 && <Dettagli>{nascoste.map((i) => <Voce key={i} nome={colonne[i].titolo}>{riga.celle[i] ?? "—"}</Voce>)}</Dettagli>}
                    {riga.dettaglio}
                  </td>
                </tr>}
              </Fragment>
            );
          })}
        </tbody>
        {totale && <tfoot>
          <tr className="border-t bg-muted/40">
            {visibili.map((i) => {
              const Tag = i === 0 ? "th" : "td";
              return (
                <Tag key={i} scope={i === 0 ? "row" : undefined}
                  className={cn("truncate px-2 py-2 font-semibold first:pl-3 last:pr-3 sm:first:pl-4", i === 0 ? "text-left" : colonne[i].numero && "text-right tabular-nums")}>
                  {totale[i]}
                </Tag>
              );
            })}
            {espandibile && <td />}
          </tr>
        </tfoot>}
      </table>
    </div>
  );
}

export function Dettagli({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-2 gap-2 text-xs lg:grid-cols-4">{children}</dl>;
}

export function Voce({ nome, children }: { nome: string; children: ReactNode }) {
  return <div className="min-w-0"><dt className="text-muted-foreground">{nome}</dt><dd className="mt-0.5 break-words font-medium">{children}</dd></div>;
}
