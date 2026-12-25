/** Correzione di più giornate insieme: gli stessi valori che scriverebbe la rettifica di una giornata sola. */
import type { CellaMensile } from "./hrMensile";

const centesimi = (n: number) => Math.round(n * 100) / 100;
export type ComeCorreggere = { stato: "presente"; /** null = le ore previste di ognuno. */ ore: number | null } | { stato: "assente" };

/** Perché una giornata non si corregge in gruppo, da tradurre. Ferie e ore di cantiere restano com'erano. */
export function bloccoInsieme(cella?: CellaMensile): string | null {
  const stato = cella?.giornata?.stato;
  if ((stato && stato !== "presente" && stato !== "assente") || cella?.richieste.some((r) => r.stato === "approvata")) return "Ha un'assenza approvata: si cambia da Ferie e permessi";
  if (cella?.oreCantiere.length) return "Ha ore di cantiere: correggila da sola";
  return null;
}

/** I valori da salvare, o il motivo per cui non si può. Straordinario: come nella rettifica singola, segue le ore salvo decisione dell'ufficio. */
export function valoriInsieme(cella: CellaMensile | undefined, previste: number | null, come: ComeCorreggere) {
  if (come.stato === "assente") return { stato: "assente", ore: 0, straordinario: 0, entrata: null as string | null, uscita: null as string | null };
  const g = cella?.giornata;
  const ore = come.ore ?? previste;
  if (ore == null || !(ore > 0)) return null;
  const oltre = (n: number) => previste == null ? 0 : centesimi(Math.max(0, n - previste));
  const prima = Number(g?.ore_straordinario ?? 0);
  const straordinario = !g || centesimi(prima) === oltre(Number(g.ore_lavorate ?? 0)) ? oltre(ore) : Math.min(prima, ore);
  const entrata = g?.prima_entrata?.slice(0, 5) ?? cella?.timbrature.find((p) => p.tipo === "entrata")?.ora_evento?.slice(0, 5) ?? null;
  const uscita = g?.ultima_uscita?.slice(0, 5) ?? cella?.timbrature.filter((p) => p.tipo === "uscita").at(-1)?.ora_evento?.slice(0, 5) ?? null;
  const orari = !!entrata && !!uscita && uscita > entrata;
  return { stato: "presente", ore: centesimi(ore), straordinario, entrata: orari ? entrata : null, uscita: orari ? uscita : null };
}
