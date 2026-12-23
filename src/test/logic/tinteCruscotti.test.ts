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

  it("niente rosa e niente viola, in nessuno dei due temi", () => {
    const gradi = (esadecimale: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(esadecimale.slice(i, i + 2), 16));
      const [alto, basso] = [Math.max(r, g, b), Math.min(r, g, b)];
      const giro = alto === r ? (g - b) / (alto - basso) : alto === g ? 2 + (b - r) / (alto - basso) : 4 + (r - g) / (alto - basso);
      return (giro * 60 + 360) % 360;
    };
    const colori = [...css.matchAll(/--tinta-(\w+): (#[0-9a-f]{6})/g)];
    expect(colori).toHaveLength(TINTE.length * 2);
    for (const [, nome, valore] of colori) {
      expect(gradi(valore) > 220 && gradi(valore) < 355, `${nome} ${valore}`).toBe(false);
    }
  });

  it("nel programma cantieri, consegne e appuntamenti hanno tre colori diversi", () => {
    expect(new Set([TINTA_DI.lavori, TINTA_DI.consegne, TINTA_DI.appuntamenti]).size).toBe(3);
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

  it("due fonti visibili insieme non hanno mai lo stesso colore, quante sono le tinte", () => {
    let gia = new Map<string, (typeof TINTE)[number]>();
    for (const visibili of [["a", "b", "c", "d", "e"], ["g", "a", "h", "c", "i"], ["e", "d", "g", "h", "i"]]) {
      gia = assegnaTinte(visibili, gia);
      expect(new Set(visibili.map((v) => gia.get(v))).size).toBe(TINTE.length);
    }
  });
});
