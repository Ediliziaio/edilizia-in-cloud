import { afterEach, describe, expect, it, vi } from "vitest";
import { seguiLuce } from "@/lib/luceVetro";

const media = (vere: string[]) =>
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: vere.some((v) => q.includes(v)) }));
const muovi = (el: HTMLElement) => el.dispatchEvent(new MouseEvent("pointermove", { clientX: 120, clientY: 40 }));

describe("luce sul bordo dei pannelli", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("scrive la posizione del mouse e la toglie quando si esce o si chiude la pagina", () => {
    media(["hover: hover"]);
    vi.stubGlobal("requestAnimationFrame", (f: () => void) => { f(); return 0; });
    const el = document.createElement("div");
    const stacca = seguiLuce(el);
    muovi(el);
    expect(el.style.getPropertyValue("--luce-x")).toBe("120px");
    expect(el.style.getPropertyValue("--luce-y")).toBe("40px");
    el.dispatchEvent(new MouseEvent("pointerleave"));
    expect(el.style.getPropertyValue("--luce-x")).toBe("");
    stacca();
    muovi(el);
    expect(el.style.getPropertyValue("--luce-x")).toBe("");
  });

  it("non fa niente col dito, con meno movimento o senza pagina", () => {
    vi.stubGlobal("requestAnimationFrame", (f: () => void) => { f(); return 0; });
    for (const vere of [[], ["hover: hover", "prefers-reduced-motion"]]) {
      media(vere);
      const el = document.createElement("div");
      seguiLuce(el);
      muovi(el);
      expect(el.style.getPropertyValue("--luce-x")).toBe("");
    }
    expect(() => seguiLuce(null)()).not.toThrow();
  });
});
