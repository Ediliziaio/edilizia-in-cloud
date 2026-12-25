import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SilvioVivo } from "@/components/silvio/SilvioVivo";

const gesto = (c: HTMLElement) => c.querySelector("[data-gesto]")?.getAttribute("data-gesto") ?? null;
let ridotto = false;

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  ridotto = false;
  vi.stubGlobal("matchMedia", () => ({ matches: ridotto }));
  // L'immagine del gesto «si scarica» subito.
  vi.stubGlobal("Image", class { onload?: () => void; set src(_: string) { this.onload?.(); } });
  vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("SilvioVivo", () => {
  it("saluta una volta per sessione e torna fermo", () => {
    const { container, unmount } = render(<SilvioVivo benvenuto="saluto" />);
    act(() => { vi.advanceTimersByTime(1600); });
    expect(gesto(container)).toBe("saluto");
    // jsdom non conosce AnimationEvent: lì React ascolta il nome col prefisso.
    act(() => { for (const nome of ["animationend", "webkitAnimationEnd"]) container.querySelector("[data-gesto]")?.dispatchEvent(new Event(nome, { bubbles: true })); });
    expect(gesto(container)).toBeNull();
    unmount();
    const secondo = render(<SilvioVivo benvenuto="saluto" />);
    act(() => { vi.advanceTimersByTime(1600); });
    expect(gesto(secondo.container)).toBeNull();
  });

  it("se è nascosto non saluta e lascia il saluto a quello visibile", () => {
    vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([] as unknown as DOMRectList);
    const { container } = render(<SilvioVivo benvenuto="saluto" />);
    act(() => { vi.advanceTimersByTime(1600); });
    expect(gesto(container)).toBeNull();
    expect(sessionStorage.length).toBe(0);
  });

  it("fa l'occhiolino al richiamo, ma resta fermo con «riduci movimento»", () => {
    const { container, rerender } = render(<SilvioVivo />);
    rerender(<SilvioVivo richiamo />);
    expect(gesto(container)).toBe("occhiolino");
    ridotto = true;
    const fermo = render(<SilvioVivo richiamo benvenuto="saluto" />);
    act(() => { vi.advanceTimersByTime(1600); });
    expect(gesto(fermo.container)).toBeNull();
  });
});
