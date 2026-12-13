import {
  dettaglioRisorse,
  risorsaVuota,
  soldi,
  type RisorsaCosto,
} from "./analisiCosti";
import type { Riga } from "./modelliLavoro";

export type AnalisiFirenze = {
  codice: string;
  titolo: string;
  categoria: string;
  um: string;
  diretto: string;
  risorse: [
    "materiale" | "manodopera" | "nolo",
    string,
    string,
    string,
    string,
    string,
  ][];
};
export function componiAnalisi(
  a: AnalisiFirenze,
  prezzi: Record<number, string> = {},
): RisorsaCosto[] {
  return a.risorse.map(([tipo, codice, nome, unita, quantita, prezzo], i) => ({
    ...risorsaVuota(tipo),
    nome,
    unita,
    quantita,
    base: "unitaria",
    prezzo: prezzi[i] ?? prezzo,
    fonte: `Regione Toscana · Firenze 2026 · ${a.codice} · ${codice}${prezzi[i] !== undefined ? " · personalizzato da " + prezzo + " €" : ""}`,
  }));
}
export function componentiModello(risorse: RisorsaCosto[]) {
  const d = dettaglioRisorse(risorse, 1);
  if (
    d.incompleto ||
    d.diretto <= 0 ||
    d.righe.some(
      (r) =>
        !r.prezzo ||
        !["manodopera", "materiale", "nolo"].includes(r.risorsa.tipo),
    )
  )
    return { risorse, materiali: NaN, lavoro: NaN, extra: NaN };
  const totale = (tipo: string) =>
    soldi(
      d.righe.reduce(
        (s, r) => s + (r.risorsa.tipo === tipo ? (r.importo ?? 0) : 0),
        0,
      ),
    );
  return {
    risorse,
    materiali: totale("materiale"),
    lavoro: totale("manodopera"),
    extra: totale("nolo"),
  };
}
export function rigaAnalisi(a: AnalisiFirenze, risorse: RisorsaCosto[]): Riga {
  const componenti = componentiModello(risorse);
  if (!Number.isFinite(componenti.lavoro))
    throw new Error("Controlla i prezzi delle risorse");
  return {
    nome: a.titolo,
    settore: "rst",
    um: a.um,
    regola: "manuale",
    q: 1,
    inclusa: true,
    modo: "interna",
    sfrido: false,
    ...componenti,
    fonte: "Regione Toscana · Firenze 2026",
    origine: a.codice,
  };
}
