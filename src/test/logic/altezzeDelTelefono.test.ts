import postcss from "postcss";
import { describe, expect, it } from "vitest";
// @ts-expect-error modulo di compilazione senza tipi
import altezzeDelTelefono from "../../../scripts/altezzeDelTelefono.mjs";

const passa = (css: string) => postcss([altezzeDelTelefono()]).process(css, { from: undefined }).css;

describe("altezze con le barre del browser aperte", () => {
  it("aggiunge dopo ogni vh la misura dello spazio visibile e tiene il ripiego", () => {
    expect(passa(".a{max-height:calc(100vh - 2rem)}")).toBe(".a{max-height:calc(100vh - 2rem);max-height:calc(100dvh - 2rem)}");
    expect(passa(".a{height:62.5vh}")).toBe(".a{height:62.5vh;height:62.5dvh}");
  });
  it("l'altezza minima non cresce mentre si scorre", () => {
    expect(passa(".a{min-height:100vh}")).toBe(".a{min-height:100vh;min-height:100svh}");
  });
  it("non tocca chi ha già il proprio ripiego né le altre proprietà", () => {
    for (const css of [".a{height:100vh;height:100dvh}", ".a{height:50dvh}", ".a{width:10vh}", ".a{top:5vh}"]) expect(passa(css)).toBe(css);
  });
});
