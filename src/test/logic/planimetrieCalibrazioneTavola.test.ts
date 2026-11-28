import { describe, expect, it } from "vitest";
import { calibraDaMisuraLocale, calibraRicalco, riallineaPianoAllaTavola } from "@/lib/planimetrie/calibrazioneTavola";
import { validaPlanimetria, nuovaPlanimetria, scalaModelloDaVerificare, statoVuoto, type Apertura, type Muro, type Ricalco } from "../../../shared/planimetrie/modello";
import { controllaPlanimetria } from "../../../shared/planimetrie/controllo";

describe("calibrazione della tavola con disegno", () => {
  it("ancora il primo estremo, ridimensiona i vani lungo il muro e mantiene provvisorie le misure in pianta", () => {
    const prima: Ricalco = { percorso: "test", x: 0, y: 0, opacita: .5, larghezzaCm: 2000, proporzione: .8 };
    const dopo = calibraRicalco(prima, { x: 200, y: -50 }, { x: 1200, y: -50 }, 1200, false);
    expect(dopo).toMatchObject({ larghezzaCm: 2400, calibrata: false });
    expect(dopo.x).toBeCloseTo(-40);
    expect(dopo.y).toBeCloseTo(10);
    const doc = nuovaPlanimetria();
    const muro: Muro = {
      id: "m", p1: { x: 200, y: -50 }, p2: { x: 1200, y: -50 }, spessore: 30, altezza: 290,
      stato: "esistente", tipo: "esterno", origine: "da_documento",
    };
    const vano: Apertura = {
      id: "v", muroId: "m", tipo: "finestra", offset: 200, larghezza: 100, altezza: 150, davanzale: 90,
      stato: "esistente", origine: "da_documento", manovra: "battente", superficieApribileMq: 1,
    };
    doc.livelli[0].ricalco = prima;
    doc.livelli[0].fatto = { ...statoVuoto(), muri: [muro], aperture: [vano] };
    doc.livelli.push({ id: "alto", nome: "Piano superiore", quota: 300, fatto: statoVuoto(), proposte: [] });
    const nuovo = riallineaPianoAllaTavola(doc, doc.livelli[0].id, prima, dopo);
    const [piano] = nuovo.livelli;
    expect(nuovo.livelli[1]).toBe(doc.livelli[1]);
    expect(piano.fatto.muri[0].p1).toEqual(muro.p1);
    expect(piano.fatto.muri[0].p2).toEqual({ x: 1400, y: -50 });
    expect(piano.fatto.aperture[0]).toMatchObject({
      offset: 240, larghezza: 120, altezza: 150, davanzale: 90, superficieApribileMq: 1,
      origineMisure: { offset: "stimata", larghezza: "stimata" },
    });
    expect(scalaModelloDaVerificare(piano)).toBe(true);
    expect(controllaPlanimetria(nuovo).filter(p => p.codice.startsWith("apertura"))).toEqual([]);
    expect(doc.livelli[0].fatto.aperture[0]).toBe(vano);
  });
});

it("simula la scala da una dimensione interna, conserva gli impianti e verifica la misura dopo la riapertura", () => {
  const doc = nuovaPlanimetria();
  const piano = doc.livelli[0];
  const contorno = [{ x: 80, y: 10 }, { x: 580, y: 10 }, { x: 580, y: 410 }, { x: 80, y: 410 }];
  piano.fatto.locali.push({ id: "garage", nome: "Autorimessa", destinazione: "garage", contorno, altezza: 260, origine: "da_documento" });
  piano.fatto.pavimentoRadiante = [{ localeId: "garage", passoCm: 15, superficieEsclusaMq: 2 }];
  piano.proposte = [{ ...structuredClone(piano.fatto), id: "A", nome: "Variante" }];
  piano.ricalco = { percorso: "test", x: 0, y: 10, opacita: .5, larghezzaCm: 1000, proporzione: .8 };
  const originale = structuredClone(doc);
  const risultato = calibraDaMisuraLocale(doc, piano.id, "garage", "x", 600);
  expect(doc).toEqual(originale);
  expect(risultato.primaCm).toBe(500);
  const copia = JSON.parse(JSON.stringify(risultato.documento)) as typeof doc;
  expect(validaPlanimetria(copia).ok).toBe(true);
  const modificato = copia.livelli[0];
  expect(scalaModelloDaVerificare(modificato)).toBe(false);
  expect(modificato.ricalco?.larghezzaCm).toBe(1200);
  expect(modificato.fatto.locali[0].contorno[1].x).toBe(680);
  expect(modificato.proposte[0].locali[0].contorno).toEqual(modificato.fatto.locali[0].contorno);
  expect(modificato.fatto.pavimentoRadiante).toEqual(piano.fatto.pavimentoRadiante);
  modificato.fatto.locali[0].contorno[1].x += 20;
  expect(scalaModelloDaVerificare(modificato)).toBe(true);
  expect(() => calibraDaMisuraLocale(doc, piano.id, "garage", "x", 0)).toThrow();
});

it("alla calibrazione del piano conserva il catalogo e la misura manuale di ciascun asse", () => {
  const doc = nuovaPlanimetria();
  const p = doc.livelli[0];
  p.fatto.locali.push({ id: "st", nome: "Camera", destinazione: "camera", altezza: 270, origine: "stimata",
    contorno: [{x: 0, y: 0}, {x: 400, y: 0}, {x: 400, y: 300}, {x: 0, y: 300}] });
  const e = { id: "letto", tipo: "letto_singolo", posizione: { x: 80, y: 100 },
    larghezza: 100, profondita: 190, rotazione: 0, origine: "stimata" as const };
  p.fatto.elementi = [{ ...e, fonteIngombro: "riquadro_tavola", origineMisure: { larghezza: "rilevata" } },
    { ...e, id: "catalogo", fonteIngombro: "catalogo" }];
  const [sagoma, catalogo] = calibraDaMisuraLocale(doc, p.id, "st", "x", 500).documento.livelli[0].fatto.elementi;
  expect(sagoma).toMatchObject({ posizione: { x: 100, y: 125 }, larghezza: 100, profondita: 237.5,
    origineMisure: { larghezza: "rilevata", profondita: "da_documento" } });
  expect(catalogo).toMatchObject({ larghezza: 100, profondita: 190, origine: "stimata" });
});
