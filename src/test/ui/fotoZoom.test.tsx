import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FotoZoom } from "@/components/ui/FotoZoom";

beforeEach(() => vi.stubGlobal("PointerEvent", class extends MouseEvent {
  isPrimary: boolean;
  constructor(tipo: string, dati: PointerEventInit = {}) { super(tipo, dati); this.isPrimary = dati.isPrimary ?? true; }
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.documentElement.dir = ""; });

function prepara() {
  const scorri = vi.fn();
  const { container } = render(<FotoZoom src="/prova.png" alt="Prova" onScorri={scorri} />);
  return { scorri, el: container.firstElementChild as HTMLElement };
}
const dito = (el: HTMLElement, da: [number, number], a: [number, number]) => {
  fireEvent.pointerDown(el, { clientX: da[0], clientY: da[1] });
  fireEvent.pointerUp(el, { clientX: a[0], clientY: a[1] });
};

it("il dito di lato cambia foto, un tocco o un gesto in verticale no", () => {
  const { scorri, el } = prepara();
  dito(el, [200, 100], [100, 110]);
  expect(scorri).toHaveBeenLastCalledWith(1);
  dito(el, [100, 100], [200, 110]);
  expect(scorri).toHaveBeenLastCalledWith(-1);
  dito(el, [100, 100], [120, 100]);
  dito(el, [100, 100], [160, 300]);
  expect(scorri).toHaveBeenCalledTimes(2);
});

it("con due dita non cambia foto", () => {
  const { scorri, el } = prepara();
  fireEvent.pointerDown(el, { clientX: 100, clientY: 100 });
  fireEvent.pointerDown(el, { clientX: 200, clientY: 100, isPrimary: false });
  fireEvent.pointerUp(el, { clientX: 20, clientY: 100 });
  expect(scorri).not.toHaveBeenCalled();
});

it("nelle lingue da destra a sinistra il verso si inverte", () => {
  const { scorri, el } = prepara();
  document.documentElement.dir = "rtl";
  dito(el, [200, 100], [100, 100]);
  expect(scorri).toHaveBeenCalledWith(-1);
});
