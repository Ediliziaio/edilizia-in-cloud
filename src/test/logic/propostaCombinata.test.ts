import { it, expect } from "vitest";
import {
  riepilogo,
  scadenze,
  validaRiga,
  videoValido,
} from "@/lib/moduli-vendita/propostaCombinata";
const base = {
  modello: "scavi/scavi-sbancamento",
  descrizione: "Scavo",
  quantita: 3,
  unita: "mc",
  prezzo: 12.5,
  costo: 7,
  iva: 22,
  livello: 0,
  optional: false,
  incluso: false,
  giorni: 2,
};
it("separa prezzi, costi e optional per livello", () => {
  const righe = [
    base,
    { ...base, livello: 1, iva: 10 },
    { ...base, livello: 2, optional: true },
  ];
  expect(riepilogo(righe, 0)).toMatchObject({
    totale: 4575,
    margine: 1650,
    giorni: 2,
  });
  expect(riepilogo(righe, 2)).toMatchObject({
    totale: 8700,
    margine: 3300,
    giorni: 4,
  });
  righe[2].incluso = true;
  expect(riepilogo(righe, 2).totale).toBe(13275);
  expect(riepilogo(righe, 1).totale).toBe(8700);
});
it("ripartisce anche l'ultimo centesimo", () => {
  for (let n = 1; n <= 36; n++)
    expect(scadenze(245901, n).reduce((a, b) => a + b, 0)).toBe(245901);
  expect(() => scadenze(500, 0)).toThrow();
});
it("esclude input non validi", () => {
  expect(validaRiga(base)).toBe(true);
  for (const patch of [
    { iva: 110 },
    { prezzo: 10.123 },
    { quantita: -1 },
    { giorni: 0 },
    { costo: NaN },
  ])
    expect(validaRiga({ ...base, ...patch })).toBe(false);
  expect(videoValido("javascript:alert(1)")).toBe(false);
  expect(videoValido("https://example.invalid/video")).toBe(true);
});

it("la versione cliente protegge i dati interni, accetta gli optional e ricalcola i totali", async () => {
  const { propostaInterattiva } =
    await import("@/lib/moduli-vendita/propostaInterattiva");
  const { createRequire } = await import("node:module");
  const { JSDOM } = createRequire(import.meta.url)("jsdom") as {
    JSDOM: new (html: string, options: {runScripts: "dangerously"}) => { window: Window };
  };
  const html = propostaInterattiva({
    azienda: "Demo",
    cliente: "<img src=x>",
    video: "",
    rate: 3,
    righe: [
      { ...base, costo: 17.19 },
      { ...base, livello: 2, optional: true },
    ],
  });
  expect(html).not.toMatch(/17[.,]19|<img|scavi-sbancamento/);
  const dom = new JSDOM(html, { runScripts: "dangerously" });
  try {
    const doc = dom.window.document;
    const total = () => doc.querySelector("output")?.textContent;
    expect(total()).toContain("45,75");
    doc.querySelectorAll<HTMLButtonElement>("nav button")[2].click();
    doc.querySelector("input")!.click();
    expect(total()).toContain("91,50");
    doc.querySelectorAll<HTMLButtonElement>("nav button")[0].click();
    expect(total()).toContain("45,75");
  } finally {
    dom.window.close();
  }
});
