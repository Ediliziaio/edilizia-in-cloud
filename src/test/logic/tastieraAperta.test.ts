import { afterEach, describe, expect, it, vi } from "vitest";
import { seguiTastiera } from "@/lib/mobile/tastieraAperta";

const misura = (w: number, h: number) => { Object.defineProperty(window, "innerWidth", { value: w, configurable: true }); Object.defineProperty(window, "innerHeight", { value: h, configurable: true }); window.dispatchEvent(new Event("resize")); };
const aperta = () => document.documentElement.hasAttribute("data-tastiera");

describe("tastiera aperta nell'app Android", () => {
  afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ""; });
  it("toglie la barra solo mentre si scrive, non quando si gira il telefono", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    misura(390, 844);
    document.body.innerHTML = '<input id="c"><input id="s" type="checkbox">';
    seguiTastiera();
    misura(390, 420);
    expect(aperta()).toBe(false);
    document.getElementById("s")!.focus();
    expect(aperta()).toBe(false);
    document.getElementById("c")!.focus();
    expect(aperta()).toBe(true);
    misura(390, 844);
    expect(aperta()).toBe(false);
    misura(844, 390);
    expect(aperta()).toBe(false);
  });
});
