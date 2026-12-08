import { describe, expect, it } from "vitest";
import { leggiOrdinamento, ordinaPer, prossimoOrdinamento, scriviOrdinamento } from "@/lib/tabelle/ordinamento";

describe("ordinare cliccando la testa della colonna", () => {
  it("un clic sale, il secondo scende, il terzo torna all'ordine di serie", () => {
    const primo = prossimoOrdinamento(null, "prezzo");
    expect(primo).toEqual({ chiave: "prezzo", crescente: true });
    const secondo = prossimoOrdinamento(primo, "prezzo");
    expect(secondo).toEqual({ chiave: "prezzo", crescente: false });
    expect(prossimoOrdinamento(secondo, "prezzo")).toBeNull();
    expect(prossimoOrdinamento(secondo, "stato")).toEqual({ chiave: "stato", crescente: true });
  });

  it("nell'indirizzo si scrive «chiave» o «-chiave»", () => {
    expect(scriviOrdinamento({ chiave: "margine", crescente: false })).toBe("-margine");
    expect(leggiOrdinamento("-margine")).toEqual({ chiave: "margine", crescente: false });
    expect(leggiOrdinamento("listino")).toEqual({ chiave: "listino", crescente: true });
    expect(leggiOrdinamento("")).toBeNull();
    expect(leggiOrdinamento("-")).toBeNull();
  });

  it("i vuoti restano in fondo in tutti e due i versi, i nomi in ordine naturale", () => {
    const righe = [{ n: "Unità 10", v: null }, { n: "Unità 2", v: 300 }, { n: "Unità 1", v: 100 }];
    const valore = (r: (typeof righe)[number], k: string) => (k === "v" ? r.v : r.n);
    expect(ordinaPer(righe, { chiave: "v", crescente: true }, valore).map((r) => r.v)).toEqual([100, 300, null]);
    expect(ordinaPer(righe, { chiave: "v", crescente: false }, valore).map((r) => r.v)).toEqual([300, 100, null]);
    expect(ordinaPer(righe, { chiave: "n", crescente: true }, valore).map((r) => r.n)).toEqual(["Unità 1", "Unità 2", "Unità 10"]);
    expect(ordinaPer(righe, null, valore)).toEqual(righe);
  });
});
