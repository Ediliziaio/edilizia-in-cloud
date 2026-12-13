import { describe, expect, it } from "vitest";
import { cameraPerFotogramma } from "@/components/planimetrie/tred/scenaThree";
import { OrthographicCamera, Vector3 } from "three";
import { isolaAmbienteCliente } from "./ambienteVistaCliente";
import { cameraConfronto, preparaVistaCliente } from "./vistaCliente";
import { scenaConVarianti } from "./variantiRender";
import { proietta } from "./telecamera";
import { pianteDaPlanimetria } from "./adattatore";
import { BILOCALE_DA_RISTRUTTURARE } from "./esempio";
import { costruisciScena } from "./scena";
import type { Mesh3D, Scena3D } from "./tipi";

const maxY = (m: Mesh3D) => Math.max(...m.posizioni.filter((_, i) => i % 3 === 1));
const muro = (s: Scena3D, id: string) => s.mesh.find(m => m.id === "muro:" + id)!;

describe("Viste per il cliente", () => {
  const pianta = pianteDaPlanimetria(BILOCALE_DA_RISTRUTTURARE).fatto;
  it("seziona i muri e gli infissi a 130 cm e conserva appartamento e arredi", () => {
    const prima = structuredClone(pianta);
    const origine = costruisciScena(pianta, { vista: "fatto" });
    const { scena } = preparaVistaCliente(pianta, { tipo: "alto", vista: "fatto", aspetto: 1.5 });
    expect(pianta).toEqual(prima);
    expect(scena.mesh.some(m => m.genere === "soffitto")).toBe(false);
    expect(maxY(muro(scena, "m1"))).toBeCloseTo(1.3);
    const finestre = scena.mesh.filter(m => m.riferimento === "f1");
    expect(finestre.some(m => m.genere === "vetro")).toBe(true);
    for (const m of finestre) expect(maxY(m)).toBeLessThanOrEqual(1.301);
    expect(scena.avvisi).toEqual([]);
    expect(scena.mesh.filter(m => pianta.elementi.some(e => e.id === m.riferimento)))
      .toEqual(origine.mesh.filter(m => pianta.elementi.some(e => e.id === m.riferimento)));
  });
  it("isola la camera, accorcia la facciata comune e conserva il centro delle sue aperture", () => {
    const prima = structuredClone(pianta);
    const { pianta: stanza, scena, telecamera } = preparaVistaCliente(pianta, { tipo: "spaccato", localeId: "l2", vista: "fatto", aspetto: 1.25 });
    expect(stanza.locali.map(l => l.id)).toEqual(["l2"]);
    expect(stanza.elementi.length).toBeGreaterThan(0);
    expect(stanza.elementi.every(e => e.localeId === "l2")).toBe(true);
    expect(stanza.muri.map(m => m.id).sort()).toEqual(["m1", "m2", "m5", "m6"]);
    const facciata = stanza.muri.find(m => m.id === "m1")!;
    expect(facciata.a.x).toBeCloseTo(500);
    expect(facciata.b.x).toBeCloseTo(900);
    expect(stanza.aperture.some(a => a.id === "f1")).toBe(false);
    expect(stanza.aperture.find(a => a.id === "f3")!.posizione + facciata.a.x).toBeCloseTo(700);
    expect(scena.mesh.some(m => m.id === "pavimento:l1")).toBe(false);
    for (const m of scena.mesh) {
      for (let i = 0; i < m.posizioni.length; i += 3) {
        const p = proietta(telecamera, 1.25, [m.posizioni[i], m.posizioni[i + 1], m.posizioni[i + 2]]);
        expect(Math.max(Math.abs(p.x), Math.abs(p.y))).toBeLessThanOrEqual(.931);
      }
    }
    expect(pianta).toEqual(prima);
    expect(() => preparaVistaCliente(pianta, { tipo: "spaccato", localeId: "inesistente", aspetto: 1.3 })).toThrow(/ambiente/);
  });
  it("conserva nel render il taglio dei rivestimenti e rende modificabile un arredo preesistente senza stanza", () => {
    const letto = pianta.elementi.find(e => e.id === "e5")!;
    const sorgente: typeof pianta = { ...pianta, elementi: [{ ...letto, localeId: undefined }] };
    const opzioni = { tipo: "alto", vista: "fatto", aspetto: 1.25 } as const;
    const preparata = preparaVistaCliente(sorgente, { ...opzioni, localeId: "l2" });
    expect(preparata.pianta.elementi[0].localeId).toBe("l2");
    expect(sorgente.elementi[0].localeId).toBeUndefined();
    const modificata = scenaConVarianti(preparata.pianta, preparata.scena, "fatto", "l2", { pareti: "salvia" },
      p => preparaVistaCliente(p, opzioni).scena);
    const finiture = modificata.scena.mesh.filter(m => m.id.startsWith("finitura:pareti:"));
    expect(finiture.length).toBeGreaterThan(0);
    expect(finiture.every(m => maxY(m) <= 1.301)).toBe(true);
  });
  it("ricongiunge i muri della camera ricalcata Foto 6 quando il pavimento dista 4,9 cm dalla faccia interna", () => {
    const punto = (x: number, y: number) => ({ x, y });
    const locale = { ...pianta.locali[0], contorno: [punto(277.1, 624.1), punto(670.3, 624.1), punto(670.3, 224.5), punto(277.1, 224.5)] };
    const parete = (id: string, x1: number, y1: number, x2: number, y2: number, spessore: number) =>
      ({ ...pianta.muri[0], id, a: punto(x1, y1), b: punto(x2, y2), spessore });
    const muri = [parete("mur-4", 264.3, 1152.6, 264.3, -7.6, 30), parete("mur-14", 264.3, 637, 676.8, 637, 16),
      parete("mur-19", 676.8, 501.6, 676.8, 224.5, 16), parete("mur-20", 264.3, 218, 605.9, 218, 16),
      parete("estraneo", 277, 645, 671, 645, 16), parete("trasversale", 500, 650, 500, 730, 16)];
    const stanza = isolaAmbienteCliente({ locali: [locale], muri, aperture: [], elementi: [] }, locale);
    expect(stanza.muri.map(m => m.id)).toEqual(["mur-4", "mur-14", "mur-19", "mur-20"]);
    const [ovest, sud, est, nord] = stanza.muri;
    expect(ovest.a.x).toBeCloseTo(sud.a.x); expect(ovest.a.y).toBeCloseTo(sud.a.y);
    expect(ovest.b.x).toBeCloseTo(nord.a.x); expect(ovest.b.y).toBeCloseTo(nord.a.y);
    expect(sud.b.x).toBeCloseTo(676.8);
    expect(est.a.y).toBeCloseTo(501.6);
  });
  it("in una stanza concava conserva i tratti separati del muro senza collegarli attraverso la stanza vicina", () => {
    const contorno = [[0, 0], [400, 0], [400, 400], [280, 400], [280, 80], [120, 80], [120, 400], [0, 400]]
      .map(([x, y]) => ({ x, y }));
    const locale = { id: "u", nome: "Stanza a U", destinazione: "altro", altezza: 270, contorno };
    const parete = { ...pianta.muri[0], a: { x: 450, y: 405 }, b: { x: -50, y: 405 }, spessore: 10 };
    const apertura = (id: string, posizione: number) => ({ ...pianta.aperture[0], id, muroId: parete.id, posizione, larghezza: 40 });
    const stanza = isolaAmbienteCliente({ muri: [parete], locali: [locale], elementi: [],
      aperture: [apertura("destra", 110), apertura("altra-stanza", 250), apertura("sinistra", 400)] }, locale);
    expect(stanza.muri.map(m => [m.a.x, m.b.x])).toEqual([[400, 280], [120, 0]]);
    expect(stanza.aperture.map(a => a.id)).toEqual(["destra", "sinistra"]);
    for (const ap of stanza.aperture) {
      const m = stanza.muri.find(p => p.id === ap.muroId)!;
      expect(m.a.x - ap.posizione).toBe(ap.id === "destra" ? 340 : 50);
    }
  });
  it("la rotazione inverte le facciate sezionate, lasciando interi i tramezzi", () => {
    const crea = (rotazione: number, paretiBasse = true) => preparaVistaCliente(pianta, { tipo: "spaccato", vista: "fatto", rotazione, paretiBasse, aspetto: 1.6 }).scena;
    const sud = crea(0), nord = crea(180);
    expect(maxY(muro(sud, "m3"))).toBeCloseTo(.72);
    expect(maxY(muro(sud, "m1"))).toBeCloseTo(2.7);
    expect(maxY(muro(sud, "m5"))).toBeCloseTo(2.7);
    expect(maxY(muro(nord, "m1"))).toBeCloseTo(.72);
    expect(maxY(muro(nord, "m3"))).toBeCloseTo(2.7);
    expect(maxY(muro(crea(0, false), "m3"))).toBeCloseTo(2.7);
    expect(sud.mesh.find(m => m.id === "vetro:f4")).toBeUndefined();
  });
  it("taglia gli accessori con la parete che li sostiene, anche dopo un giro di 180°", () => {
    const sud = pianta.muri.find(m => m.id === "m3")!, nord = pianta.muri.find(m => m.id === "m1")!;
    const elementi = ["quadro", "specchio_parete", "tenda"].flatMap(tipo =>
      [sud, nord].map(m => ({
        id: tipo + m.id, tipo, rotazione: 0,
        centro: { x: 230, y: m.a.y + (m === sud ? -21 : 21) },
      })));
    elementi.push({ id: "libero", tipo: "quadro", rotazione: 0, centro: { x: 100, y: sud.a.y - 80 } });
    const stanza = { ...pianta, elementi };
    const sorgente = structuredClone(stanza);
    const viste = (rotazione: number, paretiBasse: boolean) =>
      preparaVistaCliente(stanza, { tipo: "spaccato", rotazione, paretiBasse, aspetto: 1.4 }).scena;
    const completa = viste(0, false);
    for (const [rotazione, sezionato] of [[0, "m3"], [180, "m1"]] as const) {
      const scena = viste(rotazione, true);
      for (const e of elementi) {
        const parti = scena.mesh.filter(m => m.riferimento === e.id);
        if (e.id.endsWith(sezionato)) {
          if (e.tipo === "tenda") expect(parti.length).toBeGreaterThan(0);
          expect(parti.every(m => maxY(m) <= .720001)).toBe(true);
        } else {
          const originali = completa.mesh.filter(m => m.riferimento === e.id);
          expect(originali.length).toBeGreaterThan(0);
          expect(parti).toEqual(originali);
        }
      }
    }
    expect(stanza).toEqual(sorgente);
  });
  it("un punto a pavimento e alla quota di un pensile coincidono nella pianta ortografica", () => {
    const { telecamera } = preparaVistaCliente(pianta, { tipo: "alto", aspetto: 1.5 });
    const camera = cameraPerFotogramma(telecamera, 1.5);
    expect(camera).toBeInstanceOf(OrthographicCamera);
    camera.updateMatrixWorld();
    const giu = new Vector3(1.4, 0, -1.2).project(camera), su = new Vector3(1.4, 2, -1.2).project(camera);
    const misura = proietta(telecamera, 1.5, [1.4, 2, -1.2]);
    expect(giu.x).toBeCloseTo(su.x, 8);
    expect(giu.y).toBeCloseTo(su.y, 8);
    expect(misura.x).toBeCloseTo(su.x, 8);
    expect(misura.y).toBeCloseTo(su.y, 8);
  });
  it.each([.55, 1.6, 2.5])("tutto il giardino resta nel fotogramma di proporzioni %s", aspetto => {
    const conGiardino = { ...pianta, aree: [{ id: "prato", tipo: "giardino", contorno: [{ x: -1000, y: -1000 }, { x: -400, y: -1000 }, { x: -400, y: -200 }, { x: -1000, y: -200 }] }] };
    for (const tipo of ["alto", "spaccato"] as const) {
      const { telecamera, scena } = preparaVistaCliente(conGiardino, { tipo, aspetto, rotazione: 225 });
      expect(scena.mesh.some(m => m.id === "area:prato")).toBe(true);
      let estremo = 0, profonditaMinima = Infinity;
      for (const m of scena.mesh) {
        for (let i = 0; i < m.posizioni.length; i += 3) {
          const p = proietta(telecamera, aspetto, [m.posizioni[i], m.posizioni[i + 1], m.posizioni[i + 2]]);
          estremo = Math.max(estremo, Math.abs(p.x), Math.abs(p.y));
          profonditaMinima = Math.min(profonditaMinima, p.profondita);
        }
      }
      expect(estremo).toBeCloseTo(1 / 1.08, 5);
      expect(profonditaMinima).toBeGreaterThan(0);
    }
  });
});

it("inquadra sia la stanza che la pianta intera con la stessa camera",()=>{
  const base=pianteDaPlanimetria(BILOCALE_DA_RISTRUTTURARE).fatto;
  for(const tipo of ["alto","spaccato"] as const){
    const scene=[undefined,"l2"].map(localeId=>preparaVistaCliente(base,{tipo,vista:"fatto",localeId,aspetto:1.5}).scena);
    const camera=cameraConfronto(scene,tipo,1.5);
    for(const scena of scene){
      let estremo=0;
      for(const m of scena.mesh){
        if(m.id==="terreno")continue;
        for(let i=0;i<m.posizioni.length;i+=3){
          const p=proietta(camera,1.5,[m.posizioni[i],m.posizioni[i+1],m.posizioni[i+2]]);
          estremo=Math.max(estremo,Math.abs(p.x),Math.abs(p.y));
        }
      }
      expect(estremo).toBeLessThan(1);
    }
  }
});
