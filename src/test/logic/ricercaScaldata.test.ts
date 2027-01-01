import { afterEach, describe, expect, it, vi } from "vitest";
import { creaRicerca, scaldaRicerca, type GuidaIndicizzata } from "@/lib/guide/ricerca";

const guide = (): GuidaIndicizzata[] => Array.from({ length: 120 }, (_, i) => ({
  id: String(i), percorso: "/azienda", titolo: i === 77 ? "Come registro un incasso" : `Come trovo il cantiere numero ${i}`,
}));
const prima = (r: ReturnType<typeof creaRicerca>) => {
  const e = r.cerca("come registro un incasso");
  return e.tipo === "trovata" ? e.guida.id : e.tipo;
};

describe("ricerca preparata in sottofondo", () => {
  afterEach(() => vi.useRealTimers());

  it("finita in sottofondo è la stessa che userebbe chi scrive", () => {
    vi.useFakeTimers();
    const elenco = guide();
    scaldaRicerca(elenco);
    vi.runAllTimers();
    const pronta = creaRicerca(elenco);
    expect(creaRicerca(elenco)).toBe(pronta);
    expect(prima(pronta)).toBe(prima(creaRicerca(guide())));
  });

  it("chi scrive a metà preparazione trova tutto, e fermarla non rompe niente", () => {
    vi.useFakeTimers();
    let ora = 0;
    const orologio = vi.spyOn(performance, "now").mockImplementation(() => (ora += 20));
    const elenco = guide();
    const ferma = scaldaRicerca(elenco);
    vi.advanceTimersByTime(600); // un pezzo solo
    ferma();
    orologio.mockRestore();
    expect(prima(creaRicerca(elenco))).toBe("77");
  });
});
