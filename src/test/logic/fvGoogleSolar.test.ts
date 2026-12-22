import { describe, expect, it } from "vitest";
import {
  type FotoSolarFv,
  leggiFotoSolar,
  leggiRispostaSolar,
  urlTiffSolar,
} from "../../../supabase/functions/_shared/fvGoogleSolar";
import {
  misuraPianoSolarFv,
  misureTettoSolarFv,
  type RasterSolarFv,
} from "@/lib/fotovoltaico/solarRaster";
import {
  coordinateDaMetri,
  leggiMappaFv,
  type MappaFv,
  metriDaCoordinate,
} from "../../../supabase/functions/_shared/fvMappa";
import { disponiModuliAutomaticamente } from "../../../supabase/functions/_shared/fvDisegnoCommerciale";
import { pianoDaMappaFv } from "@/components/fotovoltaico/tetto/mappaGeometria";
import {
  inquadraturaSatellitePdf,
  svgSatelliteDocumento,
} from "../../../supabase/functions/_shared/fvSatelliteDocumento";
const origine = { lat: 45.631109, lng: 11.437419 };
const mappa = (): MappaFv => ({
  versione: 1,
  origine,
  ricerca: { indirizzo: "Demo", posizione: origine },
  distanzaOstacoli: 0.3,
  falde: [
    {
      id: "f1",
      nome: "Falda 1",
      punti: [
        { x: -4, y: -3 },
        { x: 4, y: -3 },
        { x: 4, y: 3 },
        { x: -4, y: 3 },
      ],
      inclinazione: 20,
      azimut: 180,
      inclinazioneStimata: true,
    },
  ],
});
const foto = (): FotoSolarFv => ({
  path: "d2000000-0000-4000-a000-000000000002/bf2e40da-e1eb-4380-be27-750fbcdd2ac1/solar/11111111-1111-4111-8111-111111111111.jpg",
  larghezza: 1000,
  altezza: 1000,
  angoli: [
    coordinateDaMetri({ x: -50, y: 50 }, origine),
    coordinateDaMetri({ x: 50, y: 51 }, origine),
    coordinateDaMetri({ x: -49, y: -50 }, origine),
  ],
  data: "2025-06-15",
  qualita: "HIGH",
  risoluzione: 0.1,
});
const raw = () => ({
  center: { latitude: origine.lat, longitude: origine.lng },
  imageryQuality: "HIGH",
  imageryDate: { year: 2025, month: 6, day: 15 },
  solarPotential: {
    panelCapacityWatts: 400,
    maxArrayPanelsCount: 20,
    maxArrayAreaMeters2: 38,
    maxSunshineHoursPerYear: 1500,
    wholeRoofStats: { areaMeters2: 120 },
    roofSegmentStats: [
      {
        center: { latitude: origine.lat, longitude: origine.lng },
        boundingBox: {
          sw: { latitude: 45.63, longitude: 11.437 },
          ne: { latitude: 45.632, longitude: 11.438 },
        },
        pitchDegrees: 25,
        azimuthDegrees: 170,
        planeHeightAtCenterMeters: 180,
        stats: { areaMeters2: 60, groundAreaMeters2: 54 },
      },
    ],
  },
});
function rasters() {
  const gps = (x: number, y: number) =>
    coordinateDaMetri({ x: (x - 50) * 0.25, y: (50 - y) * 0.25 }, origine);
  const pixel = (p: typeof origine) => {
    const q = metriDaCoordinate(p, origine);
    return { x: q.x / 0.25 + 50, y: 50 - q.y / 0.25 };
  };
  const dsm = new Float32Array(10000),
    mask = new Uint8Array(10000);
  for (let y = 0; y < 100; y++) {
    for (let x = 0; x < 100; x++) {
      const p = { x: (x + 0.5 - 50) * 0.25, y: (50 - y - 0.5) * 0.25 },
        i = y * 100 + x;
      mask[i] = Math.abs(p.x) <= 4 && Math.abs(p.y) <= 3 ? 1 : 0;
      dsm[i] = mask[i] ? 106 + p.y * 0.5 : 100;
    }
  }
  const r = { w: 100, h: 100, nodata: -9999, gps, pixel, passo: 0.25 };
  return {
    dsm: { ...r, valori: dsm } as RasterSolarFv,
    mask: { ...r, valori: mask } as RasterSolarFv,
  };
}
describe("Google Solar autentico e misura delle falde", () => {
  it("usa area tetto e capacità del pannello del provider, senza inventare 540 W", () => {
    const r = leggiRispostaSolar(raw())!;
    expect(r.potenza_max_kwp).toBe(8);
    expect(r.superficie_tetto_disponibile_mq).toBe(120);
    expect(r.segmenti[0].quotaCentro).toBe(180);
    const v = raw();
    delete (v.solarPotential as Partial<typeof v.solarPotential>)
      .panelCapacityWatts;
    expect(leggiRispostaSolar(v)?.potenza_max_kwp).toBeNull();
  });
  it("rifiuta mock, qualità ignota, coordinate e date non reali", () => {
    expect(leggiRispostaSolar({ ...raw(), _mock: true })).toBeNull();
    expect(
      leggiRispostaSolar({ ...raw(), imageryQuality: "UNKNOWN" }),
    ).toBeNull();
    expect(
      leggiRispostaSolar({ ...raw(), center: { latitude: NaN, longitude: 9 } }),
    ).toBeNull();
    expect(
      leggiRispostaSolar({
        ...raw(),
        imageryDate: { year: 2025, month: 2, day: 30 },
      })?.imagery_date,
    ).toBeNull();
    expect(
      leggiRispostaSolar({ ...raw(), imageryQuality: "LOW" })?.qualitaGoogle,
    ).toBe("BASE");
  });
  it("scarica solo GeoTIFF dal servizio Google, senza URL arbitrarie o chiavi nella URL", () => {
    expect(
      urlTiffSolar("https://solar.googleapis.com/v1/geoTiff:get?id=123"),
    ).not.toBeNull();
    for (const url of [
      "https://evil.invalid/v1/geoTiff:get?id=123",
      "http://solar.googleapis.com/v1/geoTiff:get?id=123",
      "https://solar.googleapis.com/v1/geoTiff:get?id=123&key=secret",
      "https://user@solar.googleapis.com/v1/geoTiff:get?id=123",
    ])
      expect(urlTiffSolar(url)).toBeNull();
  });
  it("conserva la foto georeferenziata e le quote nel salvataggio JSON", () => {
    const m = { ...mappa(), fotoSolar: foto() };
    m.falde[0].dislivelloGronda = 1.5;
    expect(leggiMappaFv(JSON.parse(JSON.stringify(m)))).toEqual(m);
    expect(leggiFotoSolar({ ...foto(), data: "2025-02-30" })).toBeNull();
    expect(leggiFotoSolar({ ...foto(), data: "2025-99-99" })).toBeNull();
    expect(
      leggiFotoSolar({ ...foto(), path: "https://evil.invalid/foto.jpg" }),
    ).toBeNull();
  });
  it("il cambio della foto non sposta i pannelli nella vista satellitare PDF", () => {
    const p = disponiModuliAutomaticamente(
      pianoDaMappaFv(mappa(), { corto: 1.134, lungo: 2.278, stimato: false }),
      5,
    );
    expect(p.pannelli).toHaveLength(5);
    const vista = inquadraturaSatellitePdf(p)!;
    const normale = svgSatelliteDocumento(p, { ...vista, provider: "google" }),
      solar = svgSatelliteDocumento(p, {
        ...vista,
        provider: "google",
        img: "data:image/jpeg;base64,QUJD",
        solar: foto(),
      });
    expect(solar.match(/data-fv-satellite-panel[^>]+/g)).toEqual(
      normale.match(/data-fv-satellite-panel[^>]+/g),
    );
    expect(solar).toContain('transform="matrix(');
    expect(solar).toContain("Source: Includes solar data from Google");
  });
  it("stima un piano robusto senza usare il comignolo come pendenza del tetto", () => {
    const ps: Array<{ x: number; y: number; z: number }> = [];
    for (let y = -5; y <= 5; y++) {
      for (let x = -5; x <= 5; x++) {
        ps.push({
          x,
          y,
          z: 100 + x * 0.2 + y * 0.5 + (x === 0 && y === 0 ? 3 : 0),
        });
      }
    }
    const f = misuraPianoSolarFv(ps);
    expect(f.a).toBeCloseTo(0.2, 4);
    expect(f.b).toBeCloseTo(0.5, 4);
    expect(f.c).toBeCloseTo(100, 4);
    expect(() => misuraPianoSolarFv(ps.slice(0, 10))).toThrow();
  });
  it("ricava altezza relativa al terreno e pendenza senza cambiare i vertici", () => {
    const m = mappa(),
      r = rasters(),
      fit = misureTettoSolarFv(m, r.dsm, r.mask);
    expect(fit.altezza).toBeCloseTo(4.5, 3);
    expect(fit.falde[0].inclinazione).toBeCloseTo(26.565, 2);
    expect(fit.falde[0].azimut).toBeCloseTo(180, 2);
    expect(fit.falde[0].punti).toEqual(m.falde[0].punti);
    expect(m.falde[0].inclinazione).toBe(20);
  });
  it("rifiuta terreno irregolare e quote mancanti, senza produrre un'altezza fittizia", () => {
    const r = rasters();
    for (let i = 0; i < 10000; i++) {
      if (r.mask.valori[i] === 0) {
        (r.dsm.valori as Float32Array)[i] = i % 100 < 50 ? 97 : 103;
      }
    }
    const parziale = misureTettoSolarFv(mappa(), r.dsm, r.mask, "2025-06-15");
    expect(parziale.altezza).toBeNull();
    expect(parziale.terreno).toBeNull();
    expect(parziale.avvisoAltezza).toMatch(/terreno.*irregolare/i);
    expect(parziale.falde[0].inclinazione).toBeCloseTo(26.565, 2);
    expect(parziale.falde[0].misuraSolar).toMatchObject({ data: "2025-06-15" });
    const q = rasters();
    (q.dsm.valori as Float32Array).fill(-9999);
    expect(() => misureTettoSolarFv(mappa(), q.dsm, q.mask)).toThrow();
  });
});

import { posaRapidaMappa } from "@/components/fotovoltaico/tetto/geometriaRotazione";
import {
  propostaSolar,
  rilieviDaVerificare,
  valutaFalde,
} from "@/components/fotovoltaico/tetto/propostaSolar";
describe("Proposta Solar dal pin", () => {
  it.each(["piano", "singola", "colmo", "ruotato"])(
    "%s conserva la posa",
    (tipo) => {
      const { mask, dsm } = rasters();
      for (let i = 0; i < 10000; i++) {
        const x = ((i % 100) - 49.5) * 0.25,
          y = (49.5 - Math.floor(i / 100)) * 0.25;
        const a = tipo === "ruotato" ? 0.54 : 0;
        const v = y * Math.cos(a) - x * Math.sin(a),
          u = x * Math.cos(a) + y * Math.sin(a);
        const dentro = Math.abs(u) <= 4 && Math.abs(v) <= 3;
        (mask.valori as Uint8Array)[i] = Number(dentro);
        (dsm.valori as Float32Array)[i] = dentro
          ? 106 +
            (tipo === "piano"
              ? 0
              : tipo === "singola"
                ? v * 0.5
                : -Math.abs(v) * 0.5)
          : 100;
      }
      const m: MappaFv = { ...mappa(), falde: [] };
      const r = propostaSolar(m, mask, dsm, origine);
      expect(r.falde).toHaveLength(["piano", "singola"].includes(tipo) ? 1 : 2);
      expect(r.falde[0].inclinazione).toBeCloseTo(
        tipo === "piano" ? 0 : 26.565,
        0,
      );
      const piano = pianoDaMappaFv(
        { ...m, falde: r.falde },
        { corto: 1.13, lungo: 1.8, stimato: false },
      );
      expect(posaRapidaMappa(piano, 4).pannelli).toHaveLength(4);
    },
  );
  it("non aggancia il vicino e rifiuta il bordo", () => {
    const { mask, dsm } = rasters();
    expect(() => propostaSolar(mappa(), mask, dsm, mask.gps(5, 5))).toThrow();
    (mask.valori as Uint8Array).fill(1);
    expect(() => propostaSolar(mappa(), mask, dsm, origine)).toThrow();
  });
});
it("segnala un volume sul tetto e non interpreta dati assenti come resa nulla", () => {
  const { mask, dsm } = rasters();
  const r = propostaSolar(mappa(), mask, dsm, origine);
  const m = { ...mappa(), falde: r.falde };
  expect(rilieviDaVerificare(m, dsm)).toHaveLength(0);
  for (let x = 48; x < 52; x++)
    for (let y = 48; y < 52; y++)
      (dsm.valori as Float32Array)[100 * y + x] += 1;
  expect(rilieviDaVerificare(m, dsm)).toHaveLength(1);
  const valori = new Float32Array(10000).fill(1250);
  expect(valutaFalde(m, { ...mask, valori })[0].kwh).toBe(1250);
  valori.fill(-9999);
  expect(valutaFalde(m, { ...mask, valori })[0].kwh).toBeNull();
});

import { pannelliDaRivedere } from "../../../supabase/functions/_shared/fvDisegnoCommerciale";
it.each([
  [8, 5, 0],
  [5, 8, 0],
  [6, 6, 0],
  [8, 5, 0.54],
])("padiglione %s × %s ruotato di %s radianti", (w, h, a) => {
  const { mask, dsm } = rasters();
  for (let i = 0; i < 10000; i++) {
    const x = ((i % 100) - 49.5) * 0.25,
      y = (49.5 - Math.floor(i / 100)) * 0.25;
    const dist = Math.min(
      w - Math.abs(x * Math.cos(a) + y * Math.sin(a)),
      h - Math.abs(y * Math.cos(a) - x * Math.sin(a)),
    );
    (mask.valori as Uint8Array)[i] = Number(dist >= 0);
    (dsm.valori as Float32Array)[i] = dist >= 0 ? 106 + dist * 0.45 : 100;
  }
  const r = propostaSolar(mappa(), mask, dsm, origine);
  expect(r.falde).toHaveLength(4);
  expect(r.altezza).toBeCloseTo(6, 0);
  const piano = pianoDaMappaFv(
    { ...mappa(), falde: r.falde },
    { corto: 1.13, lungo: 1.8, stimato: false },
  );
  const posa = posaRapidaMappa(piano, 8);
  expect(posa.pannelli).toHaveLength(8);
  expect(pannelliDaRivedere(posa)).toEqual([]);
});
it("non estende il tetto sopra un vuoto interno", () => {
  const { mask, dsm } = rasters();
  for (let x = 55; x <= 60; x++)
    for (let y = 47; y <= 52; y++) (mask.valori as Uint8Array)[y * 100 + x] = 0;
  expect(() => propostaSolar(mappa(), mask, dsm, origine)).toThrow(
    /Zona scoperta/,
  );
});
it.each(["L", "T", "H", "L rotata"])(
  "riconosce %s senza moduli nei rientri",
  (tipo) => {
    const { mask, dsm } = rasters();
    const a = tipo === "L rotata" ? 0.35 : 0;
    for (let i = 0; i < 10000; i++) {
      const x = ((i % 100) - 49.5) * 0.25,
        y = (49.5 - Math.floor(i / 100)) * 0.25;
      const u = x * Math.cos(a) + y * Math.sin(a),
        v = y * Math.cos(a) - x * Math.sin(a);
      const ok =
        Math.abs(u) < 8 &&
        Math.abs(v) < 7 &&
        (tipo === "H"
          ? Math.abs(u) > 3 || Math.abs(v) < 2
          : tipo === "T"
            ? Math.abs(u) < 3 || v > 2
            : u < 1 || v < 0);
      (mask.valori as Uint8Array)[i] = Number(ok);
      (dsm.valori as Float32Array)[i] = ok ? 106 + 0.1 * v : 100;
    }
    const r = propostaSolar(mappa(), mask, dsm, origine);
    expect(r.corpi).toBe(tipo === "H" ? 3 : 2);
    const piano = pianoDaMappaFv(
      { ...mappa(), falde: r.falde },
      { corto: 1.13, lungo: 1.8, stimato: false },
    );
    const posa = posaRapidaMappa(piano, 16);
    expect(posa.pannelli).toHaveLength(16);
    expect(pannelliDaRivedere(posa)).toEqual([]);
  },
);

import { bordoVicino } from "@/components/fotovoltaico/tetto/aggancioMappa";
describe("Posa residenziale sulla mappa",()=>{
 const casa=()=>{
 const m=mappa(),sud=m.falde[0];
 m.falde.unshift({...sud,id:"nord",azimut:0,punti:sud.punti.map(p=>({...p,y:p.y+6}))});
 return pianoDaMappaFv(m,{corto:1.134,lungo:1.8,stimato:false});
 };
 it("centra i moduli sulla falda sud anche se è disegnata dopo",()=>{
 const base=casa();
 const q=posaRapidaMappa(base,8);
 expect(q.pannelli).toHaveLength(8);
 expect(q.pannelli.every(p=>p.faldaId==="f1")).toBe(true);
 expect(pannelliDaRivedere(q)).toEqual([]);
 expect(base.pannelli).toHaveLength(0);
 });
 it("privilegia i dati di irraggiamento completi",()=>{
 const base=casa();
 base.mappa!.solare=base.falde.map(f=>({faldaId:f.id,ore:f.id==="nord"?1200:900,pesiMensili:Array(12).fill(1/12)}));
 expect(posaRapidaMappa(base,4).pannelli[0].faldaId).toBe("nord");
 });
 it("evita ostacoli e mantiene identificativi unici su più falde",()=>{
 const base=casa();base.ostacoli=[{id:"finestra",x:12,y:2,w:1,h:1}];
 const q=posaRapidaMappa(base,22);
 expect(new Set(q.pannelli.map(p=>p.id)).size).toBe(22);
 expect(pannelliDaRivedere(q)).toEqual([]);
 });
 it("aggancia solo i segmenti reali",()=>{
 expect(bordoVicino({x:1,y:3.1},mappa().falde,.2)).toEqual({x:1,y:3});
 expect(bordoVicino({x:5,y:3.1},mappa().falde,.2)).toBeUndefined();
 });
});
it("isola il corpo selezionato senza cancellare la maschera dei vicini",()=>{
 const {mask,dsm}=rasters(), m=mappa();
 for(let x=66;x<100;x++)for(let y=42;y<57;y++)(mask.valori as Uint8Array)[100*y+x]=1;
 expect(()=>propostaSolar(m,mask,dsm,origine)).toThrow();
 expect(propostaSolar(m,mask,dsm,origine,undefined,m.falde[0]).falde).toHaveLength(1);
 expect(mask.valori[5099]).toBe(1);
 expect(()=>propostaSolar(m,mask,dsm,mask.gps(75,50),undefined,m.falde[0])).toThrow(/perimetro/);
});

import { pianiSolar } from "@/components/fotovoltaico/tetto/pianiSolar";
it("separa piani contigui da gradienti DSM e non inventa il terreno",()=>{
 const {mask,dsm}=rasters();
 for(let i=0;i<10000;i++){
 const x=(i%100-49.5)*.25,y=(Math.floor(i/100)-49.5)*.25;
 const inside=Math.abs(x)<9&&Math.abs(y)<7;
 (mask.valori as Uint8Array)[i]=Number(inside);
 (dsm.valori as Float32Array)[i]=inside?110-Math.abs(x)*.35:100;
 }
 const r=pianiSolar(mappa(),mask,dsm,origine);
 expect(r?.falde).toHaveLength(2);
 expect(r?.parziale).toBeGreaterThan(50);
 expect(r?.altezza).toBeGreaterThan(6);
 for(let i=0;i<10000;i++)if(!mask.valori[i])(dsm.valori as Float32Array)[i]=-9999;
 expect(pianiSolar(mappa(),mask,dsm,origine)?.altezza).toBeNull();
});
it("riconosce una base stabile anche con vegetazione rialzata",()=>{
 const {mask,dsm}=rasters();
 for(let i=0;i<10000;i++)if(!mask.valori[i]&&i%100<24)(dsm.valori as Float32Array)[i]=107+Math.sin(i);
 expect(misureTettoSolarFv(mappa(),dsm,mask).altezza).toBeCloseTo(4.5,2);
});
