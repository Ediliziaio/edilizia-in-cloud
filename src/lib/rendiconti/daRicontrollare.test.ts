import { expect, it } from "vitest";
import { FILTRI_AZIENDA_VUOTI, filtraRendicontiAzienda, rendicontoDaControllare, type RendicontoAzienda } from "./rendicontiAzienda";

const r = (id: string, stato: string, corretto = false) => ({ id, stato, order_id: id, da_ricontrollare: corretto ? { da: "Anna", il: "2026-12-20T10:00:00Z" } : null } as RendicontoAzienda);

it("«Solo da confermare» tiene le bozze e i confermati corretti da un altro", () => {
  const righe = [r("a", "bozza"), r("b", "confermato"), r("c", "confermato", true), r("d", "annullato")];
  expect(filtraRendicontiAzienda(righe, { ...FILTRI_AZIENDA_VUOTI, stato: "bozza" }).map((x) => x.id)).toEqual(["a", "c"]);
  expect(filtraRendicontiAzienda(righe, { ...FILTRI_AZIENDA_VUOTI, stato: "confermato" }).map((x) => x.id)).toEqual(["b"]);
  expect(filtraRendicontiAzienda(righe, { ...FILTRI_AZIENDA_VUOTI, stato: "ricontrollo" }).map(x => x.id)).toEqual(["c"]);
  expect(rendicontoDaControllare(righe[1])).toBe(false);
});
