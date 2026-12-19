import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { it, expect, vi, afterEach } from "vitest";
import { PosizioneCopertina } from "@/components/computo/PosizioneCopertina";

const v = {
  formatoPredefinito: "cliente",
  sezioni: { copertina: true },
  copertina: "cornice",
  logoAllineamento: "centro",
  titoloX: 0,
  titoloY: 50,
};
afterEach(cleanup);
it("limita il trascinamento all'area di copertina e conferma solo al rilascio", () => {
  const modifica = vi.fn();
  render(<PosizioneCopertina v={v} modifica={modifica} />);
  const el = screen.getByRole("button", { name: "Sposta il titolo" });
  el.setPointerCapture = vi.fn();
  el.hasPointerCapture = () => true;
  vi.spyOn(el.parentElement!, "getBoundingClientRect").mockReturnValue({
    width: 200,
    height: 300,
  } as DOMRect);
  const send = (type: string, n: number) =>
    fireEvent(
      el,
      new MouseEvent(type, {
        bubbles: true,
        clientX: n,
        clientY: -n,
        button: 0,
      }),
    );
  send("pointerdown", 0);
  send("pointermove", 150);
  expect(modifica).not.toHaveBeenCalled();
  send("pointerup", 300);
  expect(modifica).toHaveBeenCalledWith({ titoloX: 100, titoloY: 0 });
});
it("sposta logo e titolo con la tastiera ed esclude il formato tecnico", () => {
  const modifica = vi.fn();
  const { rerender } = render(<PosizioneCopertina v={v} modifica={modifica} />);
  fireEvent.keyDown(screen.getByRole("button", { name: "Sposta il logo" }), {
    key: "ArrowRight",
  });
  expect(modifica).toHaveBeenCalledWith({ logoAllineamento: "destra" });
  fireEvent.keyDown(screen.getByRole("button", { name: "Sposta il titolo" }), {
    key: "ArrowUp",
  });
  expect(modifica).toHaveBeenCalledWith({ titoloX: 0, titoloY: 45 });
  rerender(
    <PosizioneCopertina
      v={{ ...v, formatoPredefinito: "tecnico" }}
      modifica={modifica}
    />,
  );
  expect(screen.queryByRole("button", { name: "Sposta il titolo" })).toBeNull();
});
