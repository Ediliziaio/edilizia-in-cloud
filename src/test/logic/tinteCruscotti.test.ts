import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { assegnaTinte, TINTA_DI, TINTA_SCHEDA, TINTE } from "@/lib/cruscotto/tinte";

const css = readFileSync("src/styles/cruscotti.css", "utf8");
const blocco = (selettore: string) => css.slice(css.indexOf(`${selettore} {`), css.indexOf("}", css.indexOf(`${selettore} {`)));

describe("i colori delle dashboard", () => {
  it("ogni area ha il suo, diverso dagli altri", () => {
    expect(new Set(Object.values(TINTA_SCHEDA)).size).toBe(Object.keys(TINTA_SCHEDA).length);
  });

  it("ogni tinta esiste nel tema chiaro e in quello scuro, e sono valori diversi", () => {
    for (const tinta of TINTE) {
      const [chiaro, scuro] = [":root", ".dark"].map((s) => new RegExp(`--tinta-${tinta}:\\s*(#[0-9a-f]{6})`).exec(blocco(s))?.[1]);
      expect(chiaro, `${tinta} chiaro`).toBeTruthy();
      expect(scuro, `${tinta} scuro`).toBeTruthy();
      expect(scuro).not.toBe(chiaro);
      expect(css).toContain(`[data-tinta="${tinta}"] { --tinta: var(--tinta-${tinta}); }`);
    }
  });

  it("i quattro numeri in cima a una pagina non hanno mai due colori uguali", () => {
    const { acquisito, incassato, scaduto, margine, lavori, consegne, appuntamenti, ritardi, lead, contratti, opportunita, chiamate, contatti, presenti } = TINTA_DI;
    for (const riga of [[acquisito, incassato, scaduto, margine], [lavori, consegne, appuntamenti, ritardi], [lead, appuntamenti, contratti, opportunita], [chiamate, contatti, appuntamenti, presenti]]) {
      expect(new Set(riga).size).toBe(4);
    }
  });
});

describe("il colore di una fonte resta suo", () => {
  it("alla prima lettura segue l'ordine della tavolozza", () => {
    expect([...assegnaTinte(["Google", "Meta", "Fiera"], new Map())]).toEqual([["Google", TINTE[0]], ["Meta", TINTE[1]], ["Fiera", TINTE[2]]]);
  });

  it("cambiando periodo chi resta non cambia colore, chi arriva prende il primo libero", () => {
    const prima = assegnaTinte(["Google", "Meta", "Fiera"], new Map());
    const dopo = assegnaTinte(["Fiera", "Sito", "Google"], prima);
    expect(dopo.get("Fiera")).toBe(TINTE[2]);
    expect(dopo.get("Google")).toBe(TINTE[0]);
    expect(dopo.get("Sito")).toBe(TINTE[1]);
    // Meta torna: il suo colore l'ha preso il Sito, ne trova un altro libero
    expect(assegnaTinte(["Sito", "Meta"], dopo).get("Meta")).not.toBe(dopo.get("Sito"));
  });

  it("due fonti visibili insieme non hanno mai lo stesso colore, fino a sei", () => {
    let gia = new Map<string, (typeof TINTE)[number]>();
    for (const visibili of [["a", "b", "c", "d", "e", "f"], ["g", "a", "h", "c", "i", "b"], ["f", "e", "d", "g", "h", "i"]]) {
      gia = assegnaTinte(visibili, gia);
      expect(new Set(visibili.map((v) => gia.get(v))).size).toBe(6);
    }
  });
});
