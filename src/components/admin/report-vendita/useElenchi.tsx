import { useState } from "react";
import { numero, type Persona } from "@/components/admin/report-lead/dati";
import { ElencoPersone } from "@/components/admin/report-lead/ElencoPersone";
import type { Abbonamento, Trattativa, Vendita, Videochiamata } from "./dati";
import { ElencoAbbonamenti, ElencoVideochiamate } from "./elenchi";
import { ElencoTrattative } from "./ElencoTrattative";

type Aperto = { titolo: string } & ({ tipo: "video"; righe: Videochiamata[] } | { tipo: "trattative"; righe: Trattativa[] } | { tipo: "aziende"; righe: Abbonamento[] } | { tipo: "persone"; righe: Persona[] });
type Righe = { [T in Aperto as T["tipo"]]: T["righe"] };

/** Ogni numero del report si apre sull'elenco che conta: `cella` disegna il numero, `finestra` l'elenco. */
export function useElenchi(vendita: Vendita, salvato: () => void) {
  const [aperto, apri] = useState<Aperto | null>(null);
  const cella = <T extends keyof Righe>(titolo: string, tipo: T, righe: Righe[T]) => righe.length
    ? <button key={titolo} type="button" aria-label={titolo + ": " + numero(righe.length)} onClick={() => apri({ titolo, tipo, righe } as Aperto)}
      className="-mx-1 rounded px-1 py-0.5 text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{numero(righe.length)}</button>
    : <span key={titolo} className="text-muted-foreground">0</span>;
  const chiudi = () => apri(null);
  const finestra = !aperto ? null
    : aperto.tipo === "video" ? <ElencoVideochiamate titolo={aperto.titolo} righe={aperto.righe} chiudi={chiudi} salvato={salvato} />
    : aperto.tipo === "trattative" ? <ElencoTrattative titolo={aperto.titolo} righe={aperto.righe} vendita={vendita} chiudi={chiudi} salvato={salvato} />
    : aperto.tipo === "aziende" ? <ElencoAbbonamenti titolo={aperto.titolo} righe={aperto.righe} vendita={vendita} chiudi={chiudi} />
    : <ElencoPersone titolo={aperto.titolo} persone={aperto.righe} chiudi={chiudi} salvato={salvato} />;
  return { cella, finestra };
}
