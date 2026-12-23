/** Un anello con l'elenco accanto (23/12/2026): l'anello dice le proporzioni, l'elenco i numeri. */
import { useState } from "react";
import { Link } from "react-router-dom";
import { assegnaTinte, coloreTinta, type Tinta } from "@/lib/cruscotto/tinte";
import { cn } from "@/lib/utils";

export interface Parte {
  id: string;
  nome: string;
  valore: number;
  /** La cifra come si legge. */
  testo: string;
  colore: string;
  sotto?: string;
  to?: string;
}

const GIRO = 100;
/** Lo stacco fra due fette, in centesimi di giro. */
const STACCO = 1.2;

/** Dove comincia e quanto è lunga ogni fetta: solo le voci che valgono qualcosa. */
function fetteDi(parti: readonly Parte[], totale: number) {
  const piene = parti.filter((p) => p.valore > 0);
  const stacco = piene.length > 1 ? STACCO : 0;
  const fette: Array<{ parte: Parte; inizio: number; lunga: number }> = [];
  let da = 0;
  for (const parte of piene) {
    const quanto = (parte.valore / totale) * GIRO;
    fette.push({ parte, inizio: da + stacco / 2, lunga: Math.max(0.6, quanto - stacco) });
    da += quanto;
  }
  return fette;
}

/** Ogni voce tiene il suo colore anche cambiando periodo: è della voce, non del suo posto in classifica. */
export function useTinteStabili(visibili: readonly string[]): (id: string) => string {
  const [viste, setViste] = useState<ReadonlyMap<string, Tinta>>(new Map());
  const tinte = assegnaTinte(visibili, viste);
  if (visibili.some((id) => tinte.get(id) !== viste.get(id))) setViste(new Map([...viste, ...tinte]));
  return (id) => coloreTinta(tinte.get(id) ?? "blu");
}

export function AnelloParti({ parti, centro, unita, etichetta }: {
  parti: readonly Parte[];
  /** Il totale, in mezzo: corto, se no non ci sta. */
  centro: string;
  unita?: string;
  /** Per chi non vede l'anello. */
  etichetta: string;
}) {
  const totale = parti.reduce((somma, p) => somma + Math.max(0, p.valore), 0);
  const quota = (p: Parte) => (totale > 0 && p.valore > 0 ? `${Math.round((p.valore / totale) * 100)}%` : "");
  return (
    <div className="flex flex-1 items-center gap-5 max-sm:gap-3">
      {totale > 0 && (
        <svg viewBox="0 0 42 42" role="img" aria-label={etichetta} className="h-36 w-36 shrink-0 max-sm:h-24 max-sm:w-24">
          {fetteDi(parti, totale).map(({ parte: p, inizio, lunga }) => (
            <circle
              key={p.id} data-fetta={p.id} cx="21" cy="21" r="15.915" fill="none" strokeWidth="5"
              style={{ stroke: p.colore }} strokeDasharray={`${lunga} ${GIRO - lunga}`} strokeDashoffset={GIRO / 4 - inizio}
            >
              <title>{`${p.nome}: ${p.testo} (${quota(p)})`}</title>
            </circle>
          ))}
          <text x="21" y={unita ? "21.4" : "23.4"} textAnchor="middle" className={cn("fill-foreground font-extrabold tabular-nums", centro.length > 5 ? "text-[5.4px]" : "text-[7.5px]")}>{centro}</text>
          {unita && <text x="21" y="26" textAnchor="middle" className="fill-muted-foreground text-[3.4px]">{unita}</text>}
        </svg>
      )}
      <ul className="-mx-1.5 min-w-0 flex-1 divide-y divide-border/60">
        {parti.map((p) => {
          const corpo = (
            <>
              <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: p.colore }} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm leading-snug text-foreground">{p.nome}</span>
                {p.sotto && <span className="block truncate text-xs leading-4 text-muted-foreground">{p.sotto}</span>}
              </span>
              <span className="shrink-0 text-right text-sm font-bold tabular-nums text-foreground">{p.testo}</span>
              <span className="w-9 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{quota(p)}</span>
            </>
          );
          const classi = "flex items-center gap-2.5 rounded-lg px-1.5 py-1.5";
          return (
            <li key={p.id} data-voce={p.id}>
              {p.to
                ? <Link to={p.to} className={cn(classi, "hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring")}>{corpo}</Link>
                : <div className={classi}>{corpo}</div>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
