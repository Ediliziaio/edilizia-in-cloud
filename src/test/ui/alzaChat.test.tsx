import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useAlzaChat, useFondoChat } from "@/hooks/useAlzaChat";

afterEach(() => { vi.unstubAllGlobals(); });

it("sposta solo i pulsanti, anche dopo un cambio di altezza e al cambio pagina", () => {
  let misura: () => void;
  vi.stubGlobal("ResizeObserver", class {
    constructor(fn: () => void) { misura = fn; }
    observe() {}
    disconnect() {}
  });
  const barra = document.createElement("div");
  let altezza = 64;
  Object.defineProperty(barra, "offsetHeight", { get: () => altezza });
  const ref = { current: barra };
  const iniziale = document.documentElement.style.getPropertyValue("--eic-chat-lift");
  const { result, unmount } = renderHook(useFondoChat);
  const fondo = result.current;
  const sticky = renderHook((visibile: boolean) => useAlzaChat(ref, visibile), { initialProps: false });
  expect(result.current).toBe(fondo);
  sticky.rerender(true);
  expect(result.current).toBe("calc(1rem + 72px)");
  altezza = 90;
  act(() => misura());
  expect(result.current).toBe("calc(1rem + 98px)");
  expect(document.documentElement.style.getPropertyValue("--eic-chat-lift")).toBe(iniziale);
  sticky.rerender(false);
  expect(result.current).toBe(fondo);
  sticky.rerender(true);
  sticky.unmount();
  expect(result.current).toBe(fondo);
  unmount();
});
