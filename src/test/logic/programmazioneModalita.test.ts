import { it, expect } from "vitest";
import { inizializza } from "@/lib/programmazione/modalita";
import { interventoDaCommessa,type CommessaGiorno } from "@/lib/programmazione/giornata";
const c:CommessaGiorno = {
  id: "a",
  codice: null,
  cliente: "Rossi",
  indirizzo: null,
  descrizione: null,
  inizio: null,
};
const g = { giorno: "2026-12-14", interventi: [interventoDaCommessa(c)] };
it.each(["manuale", "ibrida"] as const)(
  "conserva preparazioni anche parziali in %s",
  (origine) => {
    expect(inizializza(g, null, origine)?.interventi).toEqual([]);
    const s = {
      ...g,
      parziale: true,
      interventi: [interventoDaCommessa({ ...c, id: "b" })],
    };
    expect(inizializza(g, s, origine)).toBe(s);
    expect(inizializza(g, s, "automatica")?.interventi).toHaveLength(2);
    expect(inizializza(g, null, "automatica")).toBe(g);
  },
);
