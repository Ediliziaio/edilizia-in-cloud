import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ testata: {} as Record<string, unknown>, righe: [] as unknown[], conferma: vi.fn() }));
vi.mock("./rendicontiGiornalieri", () => ({ confermaRendiconto: m.conferma, leggiRendiconto: async () => ({ testata: m.testata, righe: m.righe }) }));
import { confermaScelto } from "./confermaMolti";

const visto = { id: "a", totale: 100, righe: 2 };
const bozza = { ...visto, senza_prezzo: 0, rapportini_nuovi: 0, stato: "bozza" };
beforeEach(() => { m.testata = bozza; m.righe = []; m.conferma.mockReset().mockResolvedValue({}); });

it("conferma quello che si è visto", async () => {
  expect(await confermaScelto(visto)).toEqual({ id: "a", fatto: true });
  expect(m.conferma).toHaveBeenCalledWith("a");
});
it.each([
  ["cambiato da un collega", { totale: 120 }], ["righe diverse", { righe: 3 }], ["annullato", { stato: "annullato" }], ["senza prezzo", { senza_prezzo: 1 }], ["rapportini del giorno fuori", { rapportini_nuovi: 1 }],
])("non conferma alla cieca: %s", async (_n, diverso) => {
  m.testata = { ...bozza, ...diverso };
  expect(await confermaScelto(visto)).toMatchObject({ id: "a", fatto: false, motivo: expect.any(String) });
  expect(m.conferma).not.toHaveBeenCalled();
});
it("già confermato da un altro è fatto; un errore di rete non lo segna", async () => {
  m.testata = { ...bozza, stato: "confermato" };
  expect(await confermaScelto(visto)).toEqual({ id: "a", fatto: true });
  m.testata = bozza;
  m.conferma.mockRejectedValue(new Error("Failed to fetch"));
  expect(await confermaScelto(visto)).toMatchObject({ fatto: false });
});
it("due righe uguali le guarda una persona, come nel singolo", async () => {
  const riga = (chiave: string) => ({ chiave, categoria: "manodopera", descrizione: "Mario", unita: "ora", quantita: 8, prezzo_unitario: 40 });
  m.righe = [riga("1"), riga("2")];
  expect(await confermaScelto(visto)).toMatchObject({ fatto: false, motivo: expect.stringContaining("Possibile duplicato") });
  expect(m.conferma).not.toHaveBeenCalled();
});
