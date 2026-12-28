import { describe, expect, it } from "vitest";
import { avanzamentoControllo, opzioniControllo, prossimoDaControllare, type VoceControllo } from "./avanzamentoControllo";

const v = (cantiere: string, esito: VoceControllo["esito"], committente = "k1"): VoceControllo =>
  ({ cantiere, nomeCantiere: cantiere.toUpperCase(), committente, nomeCommittente: committente.toUpperCase(), esito });

describe("avanzamento del controllo", () => {
  it("conta controllati, in attesa e cantieri finiti; rifiutati e annullati restano fuori", () => {
    expect(avanzamentoControllo([v("a", "fatto"), v("a", "fatto"), v("b", "fatto"), v("b", "attesa"), v("c", null)]))
      .toEqual({ totale: 4, fatti: 3, attesa: 1, percento: 75, cantieri: 2, cantieriCompletati: 1, committenti: 1, committentiCompletati: 0 });
  });
  it("niente da controllare non è 100%", () => {
    expect(avanzamentoControllo([])).toBeNull();
    expect(avanzamentoControllo([v("a", null)])).toBeNull();
  });
  it("il 100% arriva solo quando non resta niente", () => {
    const quasi = [...Array.from({ length: 999 }, () => v("a", "fatto")), v("b", "attesa")];
    expect(avanzamentoControllo(quasi)?.percento).toBe(99);
    expect(avanzamentoControllo(quasi.slice(0, 999))?.percento).toBe(100);
  });
});

describe("tendine del controllo", () => {
  const voci = [v("monza", "attesa"), v("monza", "attesa"), v("como", "fatto"), v("lecco", "attesa", "k2"), v("lecco", null, "k2")];
  it("senza filtro ci sono tutti, senza numeri", () => {
    expect(opzioniControllo(voci, "cantiere", false).map((o) => o.label)).toEqual(["COMO", "LECCO", "MONZA"]);
  });
  it("con «solo da controllare» restano quelli aperti, col numero", () => {
    expect(opzioniControllo(voci, "cantiere", true).map((o) => o.label)).toEqual(["LECCO (1)", "MONZA (2)"]);
    expect(opzioniControllo(voci, "committente", true).map((o) => o.label)).toEqual(["K1 (2)", "K2 (1)"]);
  });
  it("il cantiere scelto e finito resta visibile con zero", () => {
    expect(opzioniControllo(voci, "cantiere", true, "como")[0].label).toBe("COMO (0)");
  });
  it("il menu dice anche su quanti cantieri sono sparsi", () => {
    const altri = [...voci, v("arese", "attesa")];
    expect(opzioniControllo(altri, "committente", true).map((o) => [o.value, o.cantieriAperti, o.attesa])).toEqual([["k1", 2, 3], ["k2", 1, 1]]);
  });
  it("il prossimo resta sullo stesso committente finché ne ha, poi passa agli altri; se non c'è più niente è null", () => {
    const o = opzioniControllo(voci, "cantiere", true, "como");
    expect(prossimoDaControllare(o, "como")?.value, "Monza è dello stesso committente di Como").toBe("monza");
    expect(prossimoDaControllare(o, "monza")?.value).toBe("lecco");
    expect(prossimoDaControllare(opzioniControllo([v("a", "fatto")], "cantiere", true, "a"), "a")).toBeNull();
  });
});
