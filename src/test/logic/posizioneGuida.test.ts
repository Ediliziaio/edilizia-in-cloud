import { expect, it } from "vitest";
import { areaLuce, posizioneGuida } from "@/lib/silvio/posizioneGuida";

it("lascia disponibili il campo e il menu a discesa su entrambi i lati", () => {
  const cliente = new DOMRect(90, 275, 610, 80);
  const pagamento = new DOMRect(774, 280, 370, 250);
  expect(posizioneGuida(cliente, 1240, 840, 0).scheda.left).toBeGreaterThan(cliente.right);
  expect(Number(posizioneGuida(pagamento, 1240, 840, 0).scheda.left) + 364).toBeLessThan(pagamento.left);
});

it("su telefono rispetta la barra inferiore e si sposta sopra i campi bassi", () => {
  const alto = posizioneGuida(new DOMRect(28, 100, 330, 80), 390, 840, 72);
  expect(Number(alto.scheda.top) + Number(alto.scheda.maxHeight)).toBeLessThanOrEqual(768);
  const basso = posizioneGuida(new DOMRect(28, 500, 330, 180), 390, 840, 72);
  expect(840-Number(basso.scheda.bottom)).toBeLessThan(500);
  expect(Number(basso.scheda.left)+Number(basso.scheda.width)).toBeLessThan(390);
});

it("non punta a un campo fuori schermo", () => {
  expect(posizioneGuida(new DOMRect(10, -300, 240, 40), 390, 840, 0).freccia).toBeUndefined();
});

it("lascia leggibile l’inizio di una sezione più alta dello schermo", () => {
  const box = areaLuce(new DOMRect(12, -300, 366, 1350), 390, 844);
  expect(box.top).toBe(0);
  expect(Number(posizioneGuida(box, 390, 844, 72).scheda.top)).toBeGreaterThan(box.bottom);
  const laterale = new DOMRect(12, 14, 420, 1200);
  expect(areaLuce(laterale, 1240, 900)).toBe(laterale);
});

it.each([
  ["Clienti",17,105,1294,1155],
  ["Sicurezza e privacy",31,-1834,1154,5032],
  ["Calendari lavori",17,-182,1182,1729],
  ["Categorie costi",31,40,1154,1285],
  ["Fornitori",17,-894,2078,3153],
] as const)("non copre l’area indicata in %s", (_,x,y,w,h) => {
  const box=areaLuce(new DOMRect(x,y,w,h),1328,1365);
  const {scheda}=posizioneGuida(box,1328,1365,0);
  expect(Number(scheda.top)).toBeGreaterThan(box.bottom+6);
  expect(Number(scheda.top)+Number(scheda.maxHeight)).toBeLessThan(1365);
});
