import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useAnimazioneVisibile } from "@/hooks/useAnimazioneVisibile";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("ferma e riprende la scena solo se visibile e rispetta la preferenza di movimento", () => {
  const media = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal("matchMedia", () => media);
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const disconnect = vi.fn();
  let mostra: (visibile: boolean) => void;
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
      mostra = visibile => callback([{ isIntersecting: visibile }]);
    }
    observe() {}
    disconnect = disconnect;
  });
  const ref = { current: document.createElement("div") };
  const { result, unmount } = renderHook(() => useAnimazioneVisibile(ref));
  expect(result.current).toBe(false);
  act(() => mostra(true));
  expect(result.current).toBe(true);
  act(() => mostra(false));
  expect(result.current).toBe(false);
  expect(ref.current.hasAttribute("data-animazione-ferma")).toBe(true);
  act(() => mostra(true));
  hidden.mockReturnValue(true);
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
  expect(result.current).toBe(false);
  hidden.mockReturnValue(false);
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
  expect(result.current).toBe(true);
  media.matches = true;
  act(() => { media.dispatchEvent(new Event("change")); });
  expect(result.current).toBe(false);
  unmount();
  expect(disconnect).toHaveBeenCalledOnce();
  expect(ref.current.hasAttribute("data-animazione-ferma")).toBe(false);
});
