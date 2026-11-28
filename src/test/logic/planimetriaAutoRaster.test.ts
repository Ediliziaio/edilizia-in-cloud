import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { individuaAutoRaster } from "@/lib/planimetrie/rilevaAutoRaster";
import { aPlanimetria, daPlanimetria } from "@/components/planimetrie/editor/adattatore";
import { duplicaElemento, ruotaElemento } from "@/components/planimetrie/editor/comandi";
import {
  nuovaPlanimetria,
  trattiSimboloValidi,
  validaPlanimetria,
} from "../../../shared/planimetrie/modello";
import { validaAutoRaster } from "../../../shared/planimetrie/autoRaster";
import { associaAutoAlGarage } from "../../../supabase/functions/planimetria-genera/autoNelGarage";
import { costruisciPiani } from "../../../supabase/functions/planimetria-genera/costruisci";
import { leggiRispostaAI } from "../../../supabase/functions/planimetria-genera/rispostaAI";

const garage = readFileSync(resolve("src/test/fixtures/planimetrie/autorimessa-simboli.png"));

async function lettura(immagine = sharp(garage)) {
  const { data, info } = await immagine.greyscale().raw().toBuffer({ resolveWithObject: true });
  return individuaAutoRaster(data, info.width, info.height);
}

describe("importazione dei simboli auto dalla tavola", () => {
  it("separa due auto e conserva il disegno, le dimensioni e il verso", async () => {
    const auto = await lettura();
    expect(auto.map((a) => a.lato)).toEqual(["sinistra", "sinistra"]);
    expect(auto.map((a) => a.box.map((n, i) => Math.round(n * (i % 2 ? 289 : 290) / 1000)))).toEqual([
      [20, 19, 278, 130],
      [20, 166, 278, 278],
    ]);
    for (const a of auto) {
      expect(trattiSimboloValidi(a.tratti)).toBe(true);
      expect(a.tratti.length).toBeLessThan(256);
    }
  });
  it("riproduce almeno il 99% dei pixel di inchiostro di ciascuna auto entro due pixel", async () => {
    const { data, info } = await sharp(garage).greyscale().raw().toBuffer({ resolveWithObject: true });
    for (const auto of individuaAutoRaster(data, info.width, info.height)) {
      const [x0, y0, x1, y1] = auto.box.map((n, i) =>
        Math.round(n * (i % 2 ? info.height : info.width) / 1000)
      );
      const w = x1 - x0, h = y1 - y0;
      // Entrambe le auto di riferimento hanno il cofano a sinistra.
      const linee = auto.tratti.map((tratto) => {
        const punti = tratto.map((p) =>
          [(0.5 - p.y) * (w - 1) + 0.5, (0.5 - p.x) * (h - 1) + 0.5].join(",")
        ).join(" ");
        return `<polyline points="${punti}" />`;
      }).join("");
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
        <rect width="100%" height="100%" fill="white"/>
        <g stroke="black" stroke-width="1" fill="none">${linee}</g></svg>`;
      const disegno = await sharp(Buffer.from(svg)).removeAlpha().greyscale().raw().toBuffer();
      let inchiostro = 0, ritrovati = 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (data[(y0 + y) * info.width + x0 + x] >= 210) continue;
          inchiostro++;
          let vicino = false;
          for (let dy = -2; dy <= 2 && !vicino; dy++) {
            for (let dx = -2; dx <= 2 && !vicino; dx++) {
              if (dx * dx + dy * dy > 4 || x + dx < 0 || x + dx >= w || y + dy < 0 || y + dy >= h) continue;
              vicino = disegno[(y + dy) * w + x + dx] < 210;
            }
          }
          if (vicino) ritrovati++;
        }
      }
      expect(ritrovati / inchiostro).toBeGreaterThan(0.99);
    }
  });
  it("recupera una singola sagoma CAD molto chiara senza duplicarne i tratti", async () => {
    const foto = sharp(resolve("src/test/fixtures/planimetrie/auto-tratto-chiaro.png"));
    const sagome = await lettura(foto);
    expect(sagome).toHaveLength(1);
    expect(sagome[0].box.map((n, i) => Math.round(n * (i % 2 ? 142 : 270) / 1000))).toEqual([18, 18, 253, 128]);
    expect(trattiSimboloValidi(sagome[0].tratti)).toBe(true);
  });

  it("segue la tavola ruotata, speculare o ridotta", async () => {
    expect((await lettura(sharp(garage).rotate(90))).map((a) => a.lato)).toEqual(["alto", "alto"]);
    expect((await lettura(sharp(garage).flop())).map((a) => a.lato)).toEqual(["destra", "destra"]);
    expect(await lettura(sharp(garage).resize(218, 217))).toHaveLength(2);
  });
  it("non inventa un verso se gli specchietti non sono risolvibili", async () => {
    const { data, info } = await sharp(garage).greyscale().raw().toBuffer({ resolveWithObject: true });
    // Copri soltanto le sporgenze sui fianchi, lasciando vetri e carrozzeria.
    for (const [da, a] of [[19, 25], [123, 130], [166, 172], [270, 278]]) {
      data.fill(255, da * info.width, (a + 1) * info.width);
    }
    expect(individuaAutoRaster(data, info.width, info.height)).toEqual([]);
  });
  it("richiede un solo garage che contenga l'auto e unisce un simbolo già letto", async () => {
    const auto = await lettura();
    const garage = { nome: "Autorimessa", contorno: [[0, 0], [1000, 0], [1000, 1000], [0, 1000]] };
    const risposta = (locali: unknown[]) =>
      leggiRispostaAI({
        leggibile: true,
        sistema: "immagine",
        locali,
        quote: [{ da: [0, 0], a: [1000, 0], valore_m: 5.22 }],
        elementi: [{ tipo: "auto", riquadro: auto[0].box, lato_muro: "sinistra" }],
      }, "immagine");
    const unita = associaAutoAlGarage(risposta([garage]), auto);
    expect(unita.elementi).toHaveLength(2);
    expect(unita.elementi?.every((e) => e.trattiSimbolo)).toBe(true);
    const risultato = costruisciPiani(unita, {
      ingresso: "documento",
      larghezzaImmagine: 290,
      altezzaImmagine: 289,
    });
    expect(risultato.planimetria.livelli[0].fatto.elementi.map((e) => [e.larghezza, e.profondita])).toEqual(
      [
        [199.8, 464.4],
        [201.6, 464.4],
      ],
    );
    const garageConRientranza = {
      ...garage,
      contorno: [[0, 0], [1000, 0], [1000, 1000], [700, 1000], [700, 20], [500, 20], [500, 1000], [
        0,
        1000,
      ]],
    };
    // Il riquadro attraversa una rientranza: il pixel non si può attribuire a questo garage.
    const incerta = associaAutoAlGarage(risposta([garageConRientranza]), auto);
    expect(incerta.elementi).toHaveLength(1);
    expect(incerta.elementi?.[0].trattiSimbolo).toBeUndefined();
  });
  it("elimina il veicolo di catalogo ipotizzato nello stesso deposito o in locali ambigui", async () => {
    const [a, b] = await lettura();
    const unLocale = {
      nome: "Garage",
      piano: "PT",
      contorno: [[0, 0], [1000, 0], [1000, 1000], [0, 1000]],
    };
    const autoSuPiano = (nome: string, piano = "PT", riquadro = a.box) => ({
      tipo: "auto",
      etichetta: nome,
      riquadro,
      piano,
    });
    const ingresso = (locali: unknown[]) =>
      leggiRispostaAI({
        sistema: "immagine",
        leggibile: true,
        locali,
        elementi: [
          autoSuPiano("stessa"),
          autoSuPiano("separata", "PT", b.box),
          autoSuPiano("altro piano", "P2"),
        ],
      }, "immagine");
    for (
      const locali of [
        [{ ...unLocale, nome: "Deposito" }],
        [{ ...unLocale, nome: "Ripostiglio", destinazione: "altro" }],
        [{ ...unLocale, nome: "Camera" }],
        [unLocale, { ...unLocale, piano: "P1" }],
        [unLocale, { ...unLocale, nome: "Ripostiglio" }],
      ]
    ) {
      const esito = associaAutoAlGarage(ingresso(locali), [a]);
      expect(esito.elementi?.map((e) => [e.piano, e.riquadro])).toEqual([["PT", b.box], ["P2", a.box]]);
      expect(esito.avvisi?.some((s) => s.includes("Simbolo auto da verificare"))).toBe(true);
    }
    for (const locali of [[{ ...unLocale, nome: "Portico" }], [{ ...unLocale, nome: "Cortile" }], []]) {
      const originale = ingresso(locali);
      expect(associaAutoAlGarage(originale, [a]).elementi).toEqual(originale.elementi);
    }
    const altraScala = leggiRispostaAI({
      leggibile: true,
      sistema: "immagine",
      locali: [unLocale],
      quote: [{ da: [0, 0], a: [1000, 0], valore_m: 1 }],
      elementi: [autoSuPiano("stessa")],
    }, "immagine");
    const g = costruisciPiani(associaAutoAlGarage(altraScala, [a]), {
      ingresso: "documento",
      larghezzaImmagine: 290,
      altezzaImmagine: 289,
    });
    expect(g.planimetria.livelli[0].fatto.elementi).toHaveLength(0);
    expect(g.generazione.avvisi.some((s) => s.includes("scala"))).toBe(true);
  });
  it("preserva le linee in editor, rotazione e riapertura del documento", async () => {
    const [a] = await lettura(), doc = nuovaPlanimetria();
    doc.livelli[0].fatto.elementi.push({
      tipo: "auto",
      id: "auto1",
      posizione: { x: 100, y: 100 },
      larghezza: 195,
      profondita: 458,
      rotazione: 90,
      origine: "stimata",
      stato: "esistente",
      trattiSimbolo: a.tratti,
    });
    const ruotato = ruotaElemento(daPlanimetria(doc), "auto1", 90);
    const copia = duplicaElemento(ruotato, "auto1", "fatto");
    expect(copia.id).toBeTruthy();
    const salvato = aPlanimetria(copia.pianta, doc);
    expect(salvato.livelli[0].fatto.elementi).toHaveLength(2);
    expect(salvato.livelli[0].fatto.elementi[1].trattiSimbolo).toEqual(a.tratti);
    const esito = validaPlanimetria(JSON.parse(JSON.stringify(salvato)));
    expect(esito.ok).toBe(true);
    expect(salvato.livelli[0].fatto.elementi[0].trattiSimbolo).toEqual(a.tratti);
    expect(salvato.livelli[0].fatto.elementi[0].rotazione % 360).toBe(0);
  });
  it("limita numero, dimensioni e coordinate della geometria in ingresso", async () => {
    const [a] = await lettura();
    expect(validaAutoRaster([{ ...a, box: [-1, 0, 250, 500] }])).toEqual([]);
    for (
      const tratti of [
        [[{ x: Infinity, y: 0 }, { x: 0, y: 0 }]],
        [Array(2401).fill({ x: 0, y: 0 })],
        Array(257).fill(a.tratti[0]),
      ]
    ) {
      expect(trattiSimboloValidi(tratti)).toBe(false);
      expect(validaAutoRaster([{ ...a, tratti }])).toEqual([]);
    }
  });
});
