// Una percentuale non deve arrotondare fino a dire una cosa falsa.
import { describe, expect, it } from "vitest";
import { percentualeSincera } from "@/lib/formatters";

describe("percentuale sincera", () => {
  // Il caso visto su Demo 2 il 09/12/2026: 1.948.331,82 € di ricavi, 692 € di costi.
  // Il margine vero è 99,96 %, e sullo schermo si leggeva «100,0 %» — in verde, grande.
  it("non scrive 100 % quando dei costi ci sono", () => {
    expect(percentualeSincera((1948331.82 - 692) / 1948331.82 * 100)).toBe("99,9");
    expect(percentualeSincera(99.99)).toBe("99,9");
  });

  it("scrive 100 % solo quando è vero", () => {
    expect(percentualeSincera(100)).toBe("100,0");
  });

  // All'altro capo vale lo stesso: un margine che c'è non si scrive «0,0».
  it("non scrive 0 % quando un margine c'è", () => {
    expect(percentualeSincera(0.04)).toBe("0,1");
    expect(percentualeSincera(0)).toBe("0,0");
  });

  it("lascia stare i numeri normali e quelli negativi", () => {
    expect(percentualeSincera(42.37)).toBe("42,4");
    expect(percentualeSincera(-3.14)).toBe("-3,1");
    expect(percentualeSincera(-0.02)).toBe("-0,1");
  });
});
