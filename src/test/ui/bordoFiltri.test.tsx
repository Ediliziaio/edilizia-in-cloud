import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { BordoFiltri } from "@/components/marketing/BordoFiltri";
import { larghezzaFiltriValida } from "@/components/marketing/larghezzaFiltri";

it("stringe i filtri trascinando, li chiude in fondo e torna alla misura di partenza", () => {
  const imposta = vi.fn(), nascondi = vi.fn();
  render(<BordoFiltri larghezza={280} imposta={imposta} nascondi={nascondi} />);
  const bordo = screen.getByRole("separator");
  bordo.setPointerCapture = vi.fn();
  fireEvent.pointerMove(bordo, { clientX: 900 });
  expect(imposta).not.toHaveBeenCalled();
  fireEvent.pointerDown(bordo, { clientX: 1000, pointerId: 1 });
  fireEvent.pointerMove(bordo, { clientX: 1040, pointerId: 1 });
  expect(imposta).toHaveBeenLastCalledWith(240);
  fireEvent.pointerMove(bordo, { clientX: 1100, pointerId: 1 });
  expect(imposta).toHaveBeenLastCalledWith(220);
  fireEvent.pointerMove(bordo, { clientX: 1160, pointerId: 1 });
  expect(nascondi).toHaveBeenCalledOnce();
  fireEvent.keyDown(bordo, { key: "ArrowLeft" });
  expect(imposta).toHaveBeenLastCalledWith(296);
  fireEvent.doubleClick(bordo);
  expect(imposta).toHaveBeenLastCalledWith(280);
  expect([180, 220, 420, 500].map(larghezzaFiltriValida)).toEqual([false, true, true, false]);
});
