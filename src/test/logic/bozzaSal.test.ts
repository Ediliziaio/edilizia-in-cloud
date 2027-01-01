import { beforeEach, describe, expect, it, vi } from "vitest";
import { chiaveBozzaSal, leggiBozzaSal, salvaBozzaSal, togliBozzaSal, type DatiSal } from "@/lib/subappaltatori/bozzaSal";

const dati: DatiSal = { numero_sal: "", data_emissione: "2027-01-01", importo_lordo: "550,00", ritenuta_pct: "5", note: "", stato: "ricevuto", origine: "preparato_impresa" };
const k = chiaveBozzaSal("u1", "az", "ditta", "c1");
beforeEach(() => localStorage.clear());

describe("bozza del SAL preparato dall'impresa", () => {
  it("torna com'era, con lo stesso id della richiesta (chi riprova non registra due SAL)", () => {
    expect(salvaBozzaSal(k, dati, "r-1", 1000)).toBe(true);
    expect(leggiBozzaSal(k, 2000)).toEqual({ dati, richiesta: "r-1", salvata: 1000 });
    togliBozzaSal(k);
    expect(leggiBozzaSal(k)).toBeNull();
  });
  it("ogni utente, azienda e contratto ha la sua; senza un pezzo non si salva", () => {
    salvaBozzaSal(k, dati, "r-1");
    expect(leggiBozzaSal(chiaveBozzaSal("u2", "az", "ditta", "c1"))).toBeNull();
    expect(leggiBozzaSal(chiaveBozzaSal("u1", "az", "ditta", "c2"))).toBeNull();
    expect(chiaveBozzaSal("u1", "az", "ditta", null)).toBeNull();
    expect(salvaBozzaSal(null, dati, "r")).toBe(false);
  });
  it("una bozza scaduta o rovinata non si riprende", () => {
    salvaBozzaSal(k, dati, "r-1", 0);
    expect(leggiBozzaSal(k, 31 * 864e5)).toBeNull();
    localStorage.setItem(k!, "{rotto");
    expect(leggiBozzaSal(k)).toBeNull();
    salvaBozzaSal(k, { ...dati, stato: "pagato" as never }, "r-1");
    expect(leggiBozzaSal(k)).toBeNull();
  });
  it("se il browser non conserva, lo dice", () => {
    const rotto = vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("quota"); });
    expect(salvaBozzaSal(k, dati, "r-1")).toBe(false);
    rotto.mockRestore();
  });
});
