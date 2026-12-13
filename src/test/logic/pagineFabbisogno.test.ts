import { expect, it } from "vitest";
import { leggiFabbisognoCompleto } from "@/lib/acquisti/pagineFabbisogno";

it.each([0, 499, 500, 501, 1000, 1456])("raggiunge tutte le %i righe senza perdere le ultime commesse", async n => {
  const righe = Array.from({length:n}, (_,i) => ({order_item_id:String(i)}));
  const dati = await leggiFabbisognoCompleto(async (offset, limite) => righe.slice(offset,offset+limite));
  expect(dati).toEqual(righe);
});
it("blocca il calcolo se le pagine si sovrappongono", async () => {
  const righe = Array.from({length:500}, (_,i) => ({order_item_id:String(i)}));
  await expect(leggiFabbisognoCompleto(async () => righe)).rejects.toThrow("Ricarica");
});
