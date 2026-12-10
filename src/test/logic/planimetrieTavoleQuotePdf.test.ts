import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Buffer } from "node:buffer";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { accodaFoglioImpianti, accodaTavole, impaginaDisegni } from "@/lib/planimetrie/tavole";
import type { Disegno2D } from "@/lib/planimetrie/prospetti";
import trilocale from "../../../shared/planimetrie/esempi/trilocale.json";
import type { StatoPianta } from "../../../shared/planimetrie/modello";

beforeAll(() => vi.stubGlobal("Uint8Array", Object.getPrototypeOf(Buffer.prototype).constructor));
afterAll(() => vi.unstubAllGlobals());

describe("quote delle tavole nel PDF effettivo", () => {
  it("riporta per intero i nomi lunghi dei circuiti radianti nelle celle a capo", async () => {
    const stato = structuredClone(trilocale.livelli[0].fatto) as unknown as StatoPianta;
    const locale = stato.locali[0];
    locale.nome = "Soggiorno con cucina e zona pranzo della famiglia - ZONA FINALE DA CONSERVARE";
    stato.pavimentoRadiante = [{ localeId: locale.id, passoCm: 15, superficieEsclusaMq: 0 }];
    stato.collettoreRadiante = { posizione: { x: 420, y: 450 }, quotaCm: 55, limiteCircuitoM: 90 };
    const r = await accodaFoglioImpianti(null, stato, {
      formato: "A4", intestazione: "Casa di prova", ambito: "riscaldamento", numero: 3, mostraNumeroFoglio: false,
    });
    const task = getDocument({ data: r!.dati, useSystemFonts: true });
    try {
      const pdf = await task.promise;
      expect(pdf.numPages).toBeGreaterThanOrEqual(2);
      const tabella = await pdf.getPage(pdf.numPages);
      const items = (await tabella.getTextContent()).items.filter(item => "str" in item);
      const testo = items.map(item => item.str).join(" ");
      expect(testo).toContain("ZONA FINALE DA CONSERVARE");
      expect(testo).toContain("CIRCUITI RADIANTI");
      expect(testo).toContain("Portate, perdite di carico");
      expect(testo).not.toMatch(/Foglio \d/);
    } finally { await task.destroy(); }
  });

  it.each(["A4", "A3"] as const)("centra la composizione %s conservando un metro a 20 mm e gli avvisi", async formato => {
    const disegno: Disegno2D = {
      titolo: "Scala reale", minU: 0, maxU: 500, minZ: 0, maxZ: 300,
      avvisi: ["Misure stimate: verificare sul posto."],
      primitive: [
        { tipo: "testo", u: 0, z: 100, testo: "ORIGINE", stile: "quota", ancora: "inizio" },
        { tipo: "testo", u: 100, z: 100, testo: "UN METRO", stile: "quota", ancora: "inizio" },
        { tipo: "testo", u: 0, z: 0, testo: "Misure stimate: verificare sul posto.", stile: "etichetta", ancora: "inizio" },
      ],
    };
    const imp = impaginaDisegni([disegno], formato, 50);
    expect(imp.posti[0].x + imp.posti[0].larghezza / 2).toBeCloseTo(imp.foglio.larghezza / 2, 6);
    const { dati } = await accodaTavole(null, [disegno], {
      formato, scala: 50, intestazione: "Casa di prova", mostraNumeroFoglio: false,
    });
    const task = getDocument({ data: dati, useSystemFonts: true });
    try {
      const pdf = await task.promise;
      const page = await pdf.getPage(1);
      const items = (await page.getTextContent()).items.filter(item => "str" in item);
      const origine = items.find(item => item.str === "ORIGINE")!;
      const metro = items.find(item => item.str === "UN METRO")!;
      expect(metro.transform[4] - origine.transform[4]).toBeCloseTo(20 * 72 / 25.4, 5);
      const testo = items.map(item => item.str).join(" ");
      expect(testo).toContain("Misure stimate: verificare sul posto.");
      expect(testo).toContain("SCALA 1:50");
      expect(testo).not.toMatch(/Foglio \d/);
      expect(page.getViewport({ scale: 1 }).width).toBeCloseTo(imp.foglio.larghezza * 72 / 25.4, 5);
    } finally { await task.destroy(); }
  });

  it("mantiene orientamento verticale, segno dei livelli interrati e unità corrette", async () => {
    const disegno: Disegno2D = {
      titolo: "Prospetto", minU: -180, maxU: 400, minZ: -300, maxZ: 300,
      primitive: [
        { tipo: "rett", u1: 0, u2: 400, z1: -300, z2: 270, stile: "muro" },
        { tipo: "testo", u: -66, z: 135, testo: "270", stile: "quota", ruota: true },
        { tipo: "testo", u: -115, z: -294, testo: "−3,00 Interrato", stile: "etichetta", ancora: "fine" },
      ],
    };
    const { dati } = await accodaTavole(null, [disegno], { formato: "A4", scala: 100, intestazione: "Casa" });
    const task = getDocument({ data: dati, useSystemFonts: true });
    try {
      const pdf = await task.promise;
      const content = await (await pdf.getPage(1)).getTextContent();
      const items = content.items.filter((item) => "str" in item);
      const verticale = items.find((item) => item.str === "270");
      expect(verticale).toBeDefined();
      expect(Math.abs(verticale!.transform[0])).toBeLessThan(0.001);
      expect(verticale!.transform[1]).toBeGreaterThan(0);
      expect(items.map((item) => item.str).join(" ")).toContain("-3,00 Interrato");
      expect(items.map((item) => item.str).join(" ")).toContain("Quote senza unità in cm");
      // La quota di livello è allineata a destra: finisce prima della catena verticale.
      const livello = items.find((item) => item.str === "-3,00 Interrato")!;
      expect(livello.transform[4] + livello.width).toBeLessThan(verticale!.transform[4]);
    } finally {
      await task.destroy();
    }
  });
});
