import { describe, expect, it } from "vitest";
import { alternaTutti, contaArretrato, giorniFermo, inArretrato, selezionabile, selezioneValida } from "./approvazioneMultipla";

const r = (o: Record<string, unknown> = {}) => ({ data_lavoro: "2026-11-20", user_id: "u1", stato: "inviato", approvato: false, ...o }) as never;
const tutti = () => true;

describe("approvazione a lotti", () => {
  it("conta i giorni di attesa", () => expect(giorniFermo({ data_lavoro: "2026-11-20" }, "2026-11-30")).toBe(10));
  it("arretrato: oltre 7 giorni e solo da approvare", () => {
    expect(inArretrato(r({ data_lavoro: "2026-11-22" }), "2026-11-30")).toBe(true);
    expect(inArretrato(r({ data_lavoro: "2026-11-23" }), "2026-11-30")).toBe(false); // 7 giorni: non ancora
    expect(inArretrato(r({ stato: "approvato", approvato: true }), "2026-11-30")).toBe(false);
    expect(contaArretrato([r(), r({ data_lavoro: "2026-11-29" }), r({ stato: "rifiutato" })], "2026-11-30")).toBe(1);
  });
  it("seleziona solo i da approvare che si possono decidere", () => {
    expect(selezionabile(r(), tutti)).toBe(true);
    expect(selezionabile(r({ stato: "approvato", approvato: true }), tutti)).toBe(false);
    expect(selezionabile(r({ stato: "rifiutato" }), tutti)).toBe(false);
    expect(selezionabile(r({ annullato_at: "2026-11-01" }), tutti)).toBe(false);
    expect(selezionabile(r({ user_id: "io" }), (a) => a !== "io")).toBe(false);
  });
  it("la selezione perde ciò che non è più visibile", () => {
    expect([...selezioneValida(new Set(["a", "b"]), [{ id: "b" }, { id: "c" }])]).toEqual(["b"]);
  });
  it("seleziona tutti alterna", () => {
    const v = [{ id: "a" }, { id: "b" }];
    expect(alternaTutti(new Set(["a"]), v).size).toBe(2);
    expect(alternaTutti(new Set(["a", "b"]), v).size).toBe(0);
    expect(alternaTutti(new Set(), []).size).toBe(0);
  });
});
