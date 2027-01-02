import { expect, it } from "vitest";
import { posizioneGuida } from "@/lib/silvio/posizioneGuida";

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
