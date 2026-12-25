import { afterEach, describe, expect, it, vi } from "vitest";
import { seguiLuce } from "@/lib/luceVetro";

const media = (vere: string[]) =>
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: vere.some((v) => q.includes(v)) }));
const muovi = (el: HTMLElement, clientX = 120, clientY = 40) => el.dispatchEvent(new MouseEvent("pointermove", { clientX, clientY }));
const riquadro = (top: number) => {
  const e = document.createElement("div");
  e.className = "bg-card";
  e.getBoundingClientRect = () => new DOMRect(0, top, 300, 100);
  return e;
};
const pagina = () => {
  const el = document.createElement("div"), vicino = riquadro(0), lontano = riquadro(2000);
  el.append(vicino, lontano);
  return { el, vicino, lontano };
};

describe("luce sul bordo dei pannelli", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("scrive la posizione del mouse e la toglie quando si esce o si chiude la pagina", () => {
    media(["hover: hover"]);
    vi.stubGlobal("requestAnimationFrame", (f: () => void) => { f(); return 0; });
    const { el, vicino } = pagina();
    const stacca = seguiLuce(el);
    muovi(el);
    expect(vicino.style.getPropertyValue("--luce-x")).toBe("120px");
    expect(vicino.style.getPropertyValue("--luce-y")).toBe("40px");
    el.dispatchEvent(new MouseEvent("pointerleave"));
    expect(vicino.style.getPropertyValue("--luce-x")).toBe("");
    stacca();
    muovi(el);
    expect(vicino.style.getPropertyValue("--luce-x")).toBe("");
  });

  // Sulla pagina la ereditava ogni cella delle tabelle, e ogni movimento del mouse le ricalcolava tutte.
  it("accende solo i riquadri vicini, mai la pagina, e spegne quelli da cui il mouse si allontana", () => {
    media(["hover: hover"]);
    vi.stubGlobal("requestAnimationFrame", (f: () => void) => { f(); return 0; });
    const { el, vicino, lontano } = pagina();
    const stacca = seguiLuce(el);
    muovi(el);
    expect(el.getAttribute("style")).toBeNull();
    expect(lontano.style.getPropertyValue("--luce-x")).toBe("");
    muovi(el, 120, 2050);
    expect(vicino.style.getPropertyValue("--luce-x")).toBe("");
    expect(lontano.style.getPropertyValue("--luce-y")).toBe("2050px");
    stacca();
  });

  it("non fa niente col dito, con meno movimento o senza pagina", () => {
    vi.stubGlobal("requestAnimationFrame", (f: () => void) => { f(); return 0; });
    for (const vere of [[], ["hover: hover", "prefers-reduced-motion"]]) {
      media(vere);
      const { el, vicino } = pagina();
      seguiLuce(el);
      muovi(el);
      expect(vicino.style.getPropertyValue("--luce-x")).toBe("");
    }
    expect(() => seguiLuce(null)()).not.toThrow();
  });
});
