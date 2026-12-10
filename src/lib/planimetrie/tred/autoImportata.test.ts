import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, expect, it, vi } from "vitest";
import { formeSimbolo, simboloElemento } from "../esporta/simboli";
import { scenaConModelliDettagliati } from "./modelliDettagliati";
import { esportaGlb } from "./esporta";
import { misureCambioAuto, CREDITO_STATION_WAGON } from "../../../../shared/planimetrie/modelliArredo";
import { costruisciScena } from "./scena";

afterEach(() => vi.restoreAllMocks());

it("riporta i tratti del documento in scala senza specchiarli o disegnare la sagoma di catalogo sotto", () => {
  const tratti = [[{ x: -.45, y: .4 }, { x: .2, y: .15 }, { x: .5, y: -.35 }]];
  const [segno] = simboloElemento({ id: "auto", tipo: "auto", posizione: { x: 350, y: 190 },
    larghezza: 200, profondita: 480, rotazione: 270, modello: "sagoma_tavola", trattiSimbolo: tratti }, "tecnico");
  if (segno.tipo !== "poligono") throw Error("Il simbolo deve restare vettoriale");
  expect(segno.chiuso).toBe(false);
  // Un cofano in alto nel riferimento locale ruotato di 270° guarda a sinistra.
  expect(segno.punti[0].x).toBeCloseTo(158);
  expect(segno.punti[0].y).toBeCloseTo(280);
  const ridotta = formeSimbolo("auto", 160, 320, tratti, "sagoma_tavola");
  expect(ridotta).toHaveLength(1);
  expect(ridotta[0].punti[2]).toEqual({ x: 80, y: 112 });
});

it.each([0, 180, 35])("in pianta usa il simbolo di catalogo anche dopo l’importazione a %i°", rotazione => {
  const auto = { id: "a", tipo: "auto" as const, posizione: { x: 310, y: 200 }, larghezza: 193.4, profondita: 477, rotazione };
  const trattiSimbolo = [[{ x: -.4, y: .3 }, { x: .15, y: .4 }]];
  expect(simboloElemento({ ...auto, trattiSimbolo }, "tecnico")).toEqual(simboloElemento(auto, "tecnico"));
});

it.each([[150, 325], [220, 490]])("senza il tracciato usa tutto e solo l'ingombro %.0f × %.0f", (l, p) => {
  const punti = formeSimbolo("auto", l, p, []).flatMap(s => s.punti);
  for (const [asse, ampiezza] of [["x", l], ["y", p]] as const) {
    expect(Math.min(...punti.map(q => q[asse]))).toBeCloseTo(-ampiezza / 2);
    expect(Math.max(...punti.map(q => q[asse]))).toBeCloseTo(ampiezza / 2);
  }
});

it.each([
  { rotazione: 270, larghezza: 192, profondita: 470, modello: undefined, atteso: "berlina" },
  { rotazione: 35, larghezza: 178, profondita: 388, modello: undefined, atteso: "compatta" },
  { rotazione: 35, larghezza: 208, profondita: 470, modello: "station_wagon_tevy", atteso: "station_wagon_tevy" },
  { rotazione: 180, larghezza: 196, profondita: 467, modello: "suv", atteso: "suv" },
])("allinea il verso della $atteso 3D al cofano del 2D anche con rotazione $rotazione", async ({ rotazione, larghezza, profondita, modello, atteso }) => {
  const colore = "#488abd";
  const centro = { x: 321, y: 532 };
  const base = costruisciScena({ muri: [], aperture: [], locali: [], elementi: [
    { id: "a", tipo: "auto", centro, larghezza, profondita, rotazione, modello, colore, altezza: 148, trattiSimbolo: [[{ x: -.4, y: .3 }, { x: .15, y: .4 }]] },
  ] });
  expect(base.mesh.find(m => m.auto)?.auto?.modello).toBe(atteso);
  const angolo = rotazione * Math.PI / 180;
  const avanti = (x: number, z: number) => (x - centro.x / 100) * Math.sin(angolo) - (z - centro.y / 100) * Math.cos(angolo);
  const fari = base.mesh.find(m => m.materiale === "faro_auto")!;
  expect(avanti(fari.posizioni[0], fari.posizioni[2])).toBeGreaterThan(profondita / 100 * .45);
  // Passa gli stessi GLB del visore al vero decoder, anche nei test offline.
  vi.spyOn(GLTFLoader.prototype, "loadAsync").mockImplementation(function (this: GLTFLoader, url) {
    const file = readFileSync(resolve("public", url.replace(/^\//, "")));
    return this.parseAsync(Uint8Array.from(file).buffer, "");
  });
  const scena = await scenaConModelliDettagliati(base);
  expect(scena.avvisi).not.toContainEqual(expect.stringMatching(/non disponibile/));
  const parti = scena.mesh.filter(m => m.riferimento === "a");
  expect(parti.map(m => m.materiale)).toContain(`auto:${atteso}:carrozzeria:${colore}`);
  const posFanali = parti.find(m => /:(lightRed|light_rear_body):/.test(m.materiale))!.posizioni;
  const estremi = [Infinity, -Infinity, Infinity, -Infinity];
  for (const pezzo of parti) for (let i = 0; i < pezzo.posizioni.length; i += 3) {
    const x = pezzo.posizioni[i] - centro.x / 100, z = pezzo.posizioni[i + 2] - centro.y / 100;
    const l = x * Math.cos(angolo) + z * Math.sin(angolo);
    const p = avanti(pezzo.posizioni[i], pezzo.posizioni[i + 2]);
    estremi[0] = Math.min(estremi[0], l); estremi[1] = Math.max(estremi[1], l);
    estremi[2] = Math.min(estremi[2], p); estremi[3] = Math.max(estremi[3], p);
  }
  expect(estremi[1] - estremi[0]).toBeCloseTo(larghezza / 100, 4);
  expect(estremi[3] - estremi[2]).toBeCloseTo(profondita / 100, 4);
  expect(avanti(posFanali[0], posFanali[2])).toBeLessThan(-profondita / 100 * .39);
});

it("la ricostruzione con tracciato originale selezionato segue le sezioni della sagoma e conserva l'ingombro registrato", () => {
  const ingombro = (semilarghezza: number) => {
    const trattiSimbolo = [-1, 1].map(s => [{ x: s*semilarghezza, y: -.5 }, { x: s*semilarghezza, y: .5 }]);
    return costruisciScena({ muri: [], aperture: [], locali: [], elementi: [{
      id:"a", tipo:"auto", centro:{x:0,y:0}, rotazione:270, larghezza:192, profondita:459, altezza:145,
      modello: "sagoma_tavola", trattiSimbolo,
    }] }).mesh.filter(m => m.riferimento === "a");
  };
  const larga = ingombro(.45), stretta = ingombro(.36);
  expect(larga.every(m => !m.auto)).toBe(true);
  expect(larga.map(m=>m.materiale)).toEqual(expect.arrayContaining(["carrozzeria","vetro_auto","inox","guarnizione","faro_auto","fanale_auto"]));
  expect(larga.find(m=>m.materiale==="carrozzeria")!.posizioni).not.toEqual(stretta.find(m=>m.materiale==="carrozzeria")!.posizioni);
  for (const gruppo of [larga, stretta]) {
    const x = gruppo.flatMap(m=>m.posizioni.filter((_,i)=>i%3===0));
    const z = gruppo.flatMap(m=>m.posizioni.filter((_,i)=>i%3===2));
    expect(Math.max(...x)-Math.min(...x)).toBeCloseTo(4.59, 3);
    expect(Math.max(...z)-Math.min(...z)).toBeCloseTo(1.92, 3);
    expect(gruppo.every(m=>m.normali.every(Number.isFinite))).toBe(true);
    expect(gruppo.find(m=>m.materiale==="faro_auto")!.posizioni[0]).toBeLessThan(-2);
  }
});

it.each([
  { modello: "passat_variant", larghezza: 209, profondita: 491.7, altezza: 152.1 },
  { modello: "volvo_v60", larghezza: 204, profondita: 477.8, altezza: 143.2 },
  { modello: "volvo_v90", larghezza: 201.9, profondita: 494.5, altezza: 147.8 },
  { modello: "volvo_ex30", larghezza: 203.2, profondita: 423.3, altezza: 155 },
  { modello: "volvo_xc90", larghezza: 214, profondita: 495.3, altezza: 177.1 },
  { modello: "fiat_500e", larghezza: 190, profondita: 363.2, altezza: 152.7 },
  { modello: "model_y", larghezza: 212.9, profondita: 479, altezza: 162.4 },
])("costruisce il profilo 3D di $modello nelle tre dimensioni di catalogo", ({ modello, larghezza, profondita, altezza }) => {
  const scena = costruisciScena({ muri: [], aperture: [], locali: [], elementi: [{
    id: "auto", tipo: "auto", centro: { x: 0, y: 0 }, rotazione: 0, modello, larghezza, profondita, altezza,
  }] });
  const auto = scena.mesh.filter(m => m.riferimento === "auto");
  expect(auto.every(m => !m.auto)).toBe(true);
  expect(auto.map(m => m.materiale)).toEqual(expect.arrayContaining(["carrozzeria", "vetro_auto", "inox", "faro_auto", "fanale_auto"]));
  for (const [asse, misura] of [larghezza, altezza, profondita].entries()) {
    const valori = auto.flatMap(m => m.posizioni.filter((_, i) => i % 3 === asse));
    expect(Math.max(...valori) - Math.min(...valori)).toBeCloseTo(misura / 100, 3);
  }
  const fari = auto.find(m => m.materiale === "faro_auto")!;
  expect(fari.posizioni.filter((_, i) => i % 3 === 2).every(z => z < 0)).toBe(true);
});

it("il colore scelto per la station wagon si applica alla carrozzeria e la targa resta bianca", () => {
  const scena = costruisciScena({ muri: [], aperture: [], locali: [], elementi: [{
    id: "variant", tipo: "auto", modello: "passat_variant", centro: { x: 30, y: 40 }, rotazione: 45,
    colore: "#345563", larghezza: 209, profondita: 491.7, altezza: 152.1,
  }] });
  expect(scena.mesh.map(m => m.materiale)).toEqual(expect.arrayContaining(["arredo:carrozzeria:#345563", "targa_auto"]));
});

it("usa lo stesso ingombro nel simbolo della familiare, nel suo modello di dettaglio e nel GLB esportato", async () => {
  const modello = "station_wagon_tevy";
  const misure = misureCambioAuto({ tipo: "auto", modello: "compatta" }, modello)!;
  expect(misure).toMatchObject({ larghezza: 208, profondita: 470, altezza: 150 });
  const forme = formeSimbolo("auto", misure.larghezza, misure.profondita, undefined, modello);
  const punti = forme[0].punti;
  expect(Math.max(...punti.map(p => p.x)) - Math.min(...punti.map(p => p.x))).toBe(208);
  expect(Math.max(...punti.map(p => p.y)) - Math.min(...punti.map(p => p.y))).toBe(470);
  expect(forme.filter(f => f.riempimento === "#ADB2B7")).toHaveLength(2);
  const fanali = forme.filter(f => f.riempimento === "#C98D88");
  expect(fanali).toHaveLength(2);
  expect(fanali.every(f => f.punti.every(p => p.y > 0))).toBe(true);

  vi.spyOn(GLTFLoader.prototype, "loadAsync").mockImplementation(function (this: GLTFLoader, url) {
    return this.parseAsync(Uint8Array.from(readFileSync(resolve("public", url.replace(/^\//, "")))).buffer, "");
  });
  const scena = await scenaConModelliDettagliati(costruisciScena({ muri: [], aperture: [], locali: [], elementi: [
    { id: "familiare", tipo: "auto", modello, ...misure, centro: { x: 0, y: 0 }, rotazione: 0 },
  ] }));
  const parti = scena.mesh.filter(m => m.riferimento === "familiare");
  expect(parti.every(m => m.materiale.startsWith("auto:station_wagon_tevy:"))).toBe(true);
  expect(parti.reduce((n, m) => n + m.facce, 0)).toBeGreaterThan(40000);
  const vetro = parti.find(m => m.id.endsWith(":vetro_glass"))!;
  expect(scena.materiali[vetro.materiale].opacita).toBeCloseTo(.57);
  const bytes = esportaGlb(scena);
  const n = new DataView(bytes.buffer, bytes.byteOffset).getUint32(12, true);
  expect(JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + n))).asset.extras.crediti).toContainEqual(CREDITO_STATION_WAGON);
});
