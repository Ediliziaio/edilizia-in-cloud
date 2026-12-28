import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ letto: null as unknown, errore: null as unknown, conferma: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: m.letto, error: m.errore }) }) }) }) } }));
vi.mock("./rendicontiGiornalieri", () => ({ confermaRendiconto: m.conferma }));
import { confermaScelto } from "./confermaMolti";

const visto = { id: "a", totale: 100, righe: 2, senza_prezzo: 0 };
beforeEach(() => { m.letto = { ...visto, stato: "bozza" }; m.errore = null; m.conferma.mockReset().mockResolvedValue({}); });

it("conferma quello che si è visto", async () => {
  expect(await confermaScelto(visto)).toEqual({ id: "a", fatto: true });
  expect(m.conferma).toHaveBeenCalledWith("a");
});
it.each([
  ["cambiato da un collega", { totale: 120 }], ["righe diverse", { righe: 3 }], ["annullato", { stato: "annullato" }], ["senza prezzo", { senza_prezzo: 1 }],
])("non conferma alla cieca: %s", async (_n, diverso) => {
  m.letto = { ...visto, stato: "bozza", ...diverso };
  expect(await confermaScelto(visto)).toMatchObject({ id: "a", fatto: false, motivo: expect.any(String) });
  expect(m.conferma).not.toHaveBeenCalled();
});
it("già confermato da un altro è fatto; un errore di rete non lo segna", async () => {
  m.letto = { ...visto, stato: "confermato" };
  expect(await confermaScelto(visto)).toEqual({ id: "a", fatto: true });
  m.letto = { ...visto, stato: "bozza" };
  m.conferma.mockRejectedValue(new Error("Failed to fetch"));
  expect(await confermaScelto(visto)).toMatchObject({ fatto: false });
});
