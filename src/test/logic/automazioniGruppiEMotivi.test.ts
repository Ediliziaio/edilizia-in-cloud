/** Fatture senza fornitore a gruppi, assegnazione a lotti, motivi brevi, come si annulla un'operazione. */
import { describe, expect, it } from "vitest";
import { assegnaALotti, raggruppaPerNome, type FatturaSenzaFornitore } from "@/lib/acquisti/gruppiSenzaFornitore";
import { motiviPrincipali, motivoBreve } from "@/lib/acquisti/motiviRegistrazione";
import { comeSiAnnulla } from "@/lib/acquisti/verificaCollegamenti";

const f = (id: string, nome: string | null, altro: Partial<FatturaSenzaFornitore> = {}): FatturaSenzaFornitore =>
  ({ id, cedente_ragione_sociale: nome, cedente_piva: null, cedente_cf: null, data_fattura: null, totale_documento: 10, ...altro });

describe("fatture senza fornitore, per nome", () => {
  it("maiuscole e spazi non fanno un altro gruppo; il gruppo più grosso è il primo", () => {
    const g = raggruppaPerNome([f("a", "Beta srl"), f("b", "Edil  Alfa SRL", { data_fattura: "2026-03-01" }), f("c", " edil alfa srl ", { data_fattura: "2026-01-01" })], []);
    expect(g.map((x) => [x.nome, x.ids, x.totale])).toEqual([["Edil  Alfa SRL", ["b", "c"], 20], ["Beta srl", ["a"], 10]]);
    expect([g[0].prima, g[0].ultima]).toEqual(["2026-01-01", "2026-03-01"]);
  });
  it("chi ha P.IVA o codice fiscale e chi non ha nome resta fuori; un trattino non è una P.IVA", () => {
    const g = raggruppaPerNome([f("a", "Alfa", { cedente_piva: "IT01234567890" }), f("b", "Alfa", { cedente_cf: "RSSMRA" }), f("c", null), f("d", "Alfa", { cedente_piva: " - " })], []);
    expect(g.map((x) => x.ids)).toEqual([["d"]]);
  });
  it("propone solo l'unico fornitore attivo con lo stesso nome: con due omonimi sceglie la persona", () => {
    const g = raggruppaPerNome([f("a", "Alfa"), f("b", "Beta"), f("c", "Gamma")], [
      { id: "s1", name: "ALFA" }, { id: "s2", name: "Beta" }, { id: "s3", name: "beta" }, { id: "s4", name: "Gamma", is_active: false },
    ]);
    const per = Object.fromEntries(g.map((x) => [x.nome, [x.proposto, x.omonimi]]));
    expect(per).toEqual({ Alfa: ["s1", false], Beta: [null, true], Gamma: [null, false] });
  });
});

describe("assegnazione a lotti", () => {
  const ids = Array.from({ length: 120 }, (_, i) => `f${i}`);
  it("a gruppi di 50, senza perderne", async () => {
    const lotti: number[] = [];
    expect(await assegnaALotti(ids, async (l) => { lotti.push(l.length); })).toEqual({ fatte: 120, doppioni: [] });
    expect(lotti).toEqual([50, 50, 20]);
  });
  it("un doppione non blocca le altre del suo lotto", async () => {
    const scritte: string[] = [];
    const r = await assegnaALotti(ids, async (l) => {
      if (l.includes("f7") || l.includes("f60")) throw { code: "23505", message: "Fattura già registrata" };
      scritte.push(...l);
    });
    expect(r).toEqual({ fatte: 118, doppioni: ["f7", "f60"] });
    expect(new Set(scritte).size).toBe(118);
  });
  it("un altro errore ferma tutto e dice quante erano già passate", async () => {
    let n = 0;
    await expect(assegnaALotti(ids, async () => { if (++n === 2) throw { code: "42501", message: "Permesso negato" }; }))
      .rejects.toMatchObject({ message: "Permesso negato", fatte: 50 });
    expect(n).toBe(2);
  });
});

describe("motivi della registrazione", () => {
  it("i motivi che cambiano solo per il numero dell'ordine si sommano; al massimo tre", () => {
    const m = motiviPrincipali([
      { motivo: "l'ordine ODA-1 non è di nessuna commessa", fatture: 2 },
      { motivo: "l'ordine ODA-2 non è di nessuna commessa", fatture: 3 },
      { motivo: "la fattura non porta né P.IVA né codice fiscale", fatture: 4 },
      { motivo: "senza imponibile: il costo sarebbe zero", fatture: 1 },
      { motivo: "anomalie da guardare: 2", fatture: 2 },
    ]);
    expect(m.map((x) => [x.testo, x.fatture])).toEqual([["Ordine senza commessa", 5], ["Senza partita IVA: le registri tu", 4], ["Anomalie da guardare", 2]]);
  });
  it("un motivo nuovo si mostra com'è", () => expect(motivoBreve("motivo mai visto")).toEqual({ testo: "motivo mai visto" }));
});

describe("come si annulla", () => {
  const r = (x: object) => comeSiAnnulla({ regola: "x", da_tipo: "fattura_ricevuta", a_tipo: "ddt", stato: "collegato", ...x });
  it("ognuna per la sua strada; quello che non torna indietro da qui non ha il pulsante", () => {
    expect(r({})).toBe("annulla");
    expect(r({ regola: "registrazione_automatica", a_tipo: "costo" })).toBe("disfa");
    expect(r({ regola: "tesoreria:R-DOC", da_tipo: "movimento_banca", a_tipo: "fattura_emessa" })).toBe("tesoreria");
    expect(r({ a_tipo: "sal" })).toBeNull();
    expect(r({ stato: "annullato" })).toBeNull();
  });
});
