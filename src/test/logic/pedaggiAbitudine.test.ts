import { describe, expect, it } from "vitest";
import { abitudine, giornate, type Pedaggio } from "@/lib/mezzi/pedaggi";

let n = 0;
const p = (giorno: string, x: Partial<Pedaggio> = {}): Pedaggio => ({ id: `p${++n}`, lotto: "l", giorno, ora: "08:00", apparato: null, targa: null, entrata: "Napoli Nord", uscita: "Caserta Sud",
  descrizione: null, importo: 3, mezzo_id: "f1", destinazione: "commessa", order_id: "a", ...x });
const nuovo = p("2026-10-20", { destinazione: "da_decidere", order_id: null });
const tre = [p("2026-10-01"), p("2026-10-05", { entrata: "CASERTA SUD", uscita: "Napoli  Nord" }), p("2026-10-09", { mezzo_id: "f2" })];

describe("strada fatta di solito", () => {
  it("tre giorni sulla stessa strada, anche al ritorno, bastano per proporre", () => {
    expect(abitudine([nuovo], tre)).toBe("a");
    expect(giornate([nuovo], [], tre)[0].proposta).toEqual({ certezza: "probabile", order_id: "a", candidate: ["a"], fonti: ["abitudine"] });
  });
  it("due giorni, o tre passaggi nello stesso giorno, non bastano", () => {
    expect(abitudine([nuovo], tre.slice(0, 2))).toBeNull();
    expect(abitudine([nuovo], [p("2026-10-01"), p("2026-10-01"), p("2026-10-01")])).toBeNull();
  });
  it("una sola scelta diversa ferma la proposta, anche se erano spese generali", () => {
    expect(abitudine([nuovo], [...tre, p("2026-10-12", { order_id: "b" })])).toBeNull();
    expect(abitudine([nuovo], [...tre, p("2026-10-12", { destinazione: "generale", order_id: null })])).toBeNull();
  });
  it("scelte vecchie, altre strade e caselli vuoti non contano", () => {
    expect(abitudine([nuovo], tre.map((x) => ({ ...x, giorno: x.giorno.replace("-10-", "-08-") })))).toBeNull();
    expect(abitudine([{ ...nuovo, uscita: "Salerno" }], tre)).toBeNull();
    const vuoti: Pick<Pedaggio, "entrata" | "uscita"> = { entrata: null, uscita: null };
    expect(abitudine([{ ...nuovo, ...vuoti }], tre.map((x) => ({ ...x, ...vuoti })))).toBeNull();
  });
  it("un fatto del giorno vince sempre sull'abitudine", () => {
    const [g] = giornate([nuovo], [{ mezzo_id: "f1", giorno: "2026-10-20", order_id: "b", fonte: "rapportino" }], tre);
    expect(g.proposta).toMatchObject({ certezza: "sicura", order_id: "b" });
  });
});
