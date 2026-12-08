// «Rossi via Manzoni» non trovava la commessa di Costruzioni Rossi in via Manzoni (08/12/2026).
import { describe, expect, it } from "vitest";
import { cercaCommessePerParole } from "../../../supabase/functions/_shared/silvioTools";

const commesse = [
  { order_id: "a", testo: "costruzioni rossi srl via manzoni 8 roma" },
  { order_id: "b", testo: "mario rossi via verdi 3" },
  { order_id: "c", testo: "bianchi via manzoni 12 milano" },
];
const db = {
  rpc: async (_fn: string, a: { p_query: string }) => {
    const q = a.p_query.toLowerCase();
    const risultati = commesse.filter((c) => c.testo.includes(q)).map(({ order_id }) => ({ order_id }));
    return { data: { query: a.p_query, risultati, totale_match: risultati.length }, error: null as unknown };
  },
};

describe("ricerca commesse per parole", () => {
  it("con la frase intera vuota tiene le commesse che hanno tutte le parole", async () => {
    const r = await cercaCommessePerParole(db, "c", "Rossi via Manzoni") as { risultati: Array<{ order_id: string }> };
    expect(r.risultati.map((x) => x.order_id)).toEqual(["a"]);
  });
  it("se la frase intera trova, non cambia niente", async () => {
    const r = await cercaCommessePerParole(db, "c", "manzoni") as { risultati: unknown[]; ricerca_per_parole?: string };
    expect(r.risultati).toHaveLength(2);
    expect(r.ricerca_per_parole).toBeUndefined();
  });
  it("se nessuna commessa ha tutte le parole, usa la parola più precisa", async () => {
    const r = await cercaCommessePerParole(db, "c", "Bianchi via Verdi") as { risultati: Array<{ order_id: string }> };
    expect(r.risultati).toHaveLength(1);
  });
});
