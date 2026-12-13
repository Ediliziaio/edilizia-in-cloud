import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  componiAnalisi,
  rigaAnalisi,
  type AnalisiFirenze,
} from "@/lib/preventivi/catalogoAnalisi";
import {
  analisiCostiSchema,
  analisiVuota,
  dettaglioRisorse,
  soldi,
} from "@/lib/preventivi/analisiCosti";
import { base, prepara } from "@/lib/preventivi/modelliLavoro";
import { vociDaModello } from "@/lib/computo/modelliLavoro";
import { ripristinaModello } from "@/lib/preventivi/libreriaModelli";

const catalogo: AnalisiFirenze[] = JSON.parse(
  readFileSync("src/lib/preventivi/firenze2026.json", "utf8"),
).analisi;
it("verifica il costo diretto e il passaggio al computo delle 2.000 analisi", () => {
  expect(new Set(catalogo.map((a) => a.codice)).size).toBe(2000);
  expect(new Set(catalogo.map((a) => a.titolo)).size).toBe(2000);
  let count = 0;
  for (const a of catalogo) {
    const risorse = componiAnalisi(a);
    count += risorse.length;
    const lordo = risorse.reduce(
      (s, r) => s + Number(r.prezzo) * Number(r.quantita),
      0,
    );
    if (Math.abs(lordo - Number(a.diretto)) > 0.001001)
      throw new Error(a.codice);
    analisiCostiSchema.parse({ ...analisiVuota(), voci: { qa: risorse } });
    const r = rigaAnalisi(a, risorse);
    const modello = ripristinaModello("QA", { misure: base, righe: [r] });
    expect(modello.righe[0].risorse).toEqual(risorse);
    const [v] = vociDaModello(
      prepara(
        modello,
        base,
        { struttura: 8, riserva: 0, minimo: 18, obiettivo: 30, sconto: 0 },
        0,
      ),
    );
    expect(v.tariffa).toBe(a.codice);
    expect(Number(v.costo), a.codice).toBe(
      soldi(dettaglioRisorse(risorse, 1).costo),
    );
  }
  expect(count).toBe(13980);
}, 60000);
it("isola le modifiche aziendali dal riferimento e ricalcola con quantità diverse", () => {
  const a = catalogo[0];
  const originale = componiAnalisi(a);
  const modificata = componiAnalisi(a, { 0: "125,4" });
  expect(modificata[0].fonte).toContain("personalizzato");
  expect(componiAnalisi(a)[0].prezzo).toEqual(originale[0].prezzo);
  expect(dettaglioRisorse(modificata, 400).righe[0].importo).toBe(
    Math.round(400 * 12540 * Number(originale[0].quantita)),
  );
  expect(() => rigaAnalisi(a, componiAnalisi(a, { 0: "" }))).toThrow();
});
