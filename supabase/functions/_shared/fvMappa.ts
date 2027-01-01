import { decodificaSerie, type FaldaOraria } from "./fvSerieOraria.ts";
import { leggiFotoSolar, type FotoSolarFv } from "./fvGoogleSolar.ts";
import { dataMisuraValida } from "./fvVerificaMisure.ts";
/** Riferimenti della mappa, senza immagini o chiavi del provider. Metri est/nord dall'origine. */
export type PosizioneMappaFv = { lat: number; lng: number };
export type MappaFv = {
  versione: 1;
  origine: PosizioneMappaFv;
  ricerca: { indirizzo: string; posizione: PosizioneMappaFv };
  falde: Array<
    {
      id: string;
      nome: string;
      punti: Array<{ x: number; y: number }>;
      inclinazione: number;
      azimut: number;
      inclinazioneStimata: boolean;
      dislivelloGronda?: number;
      misuraSolar?: { data: string; scarto: number; campioni: number };
    }
  >;
  distanzaOstacoli: number;
  fotoSolar?: FotoSolarFv;
  solare?: Array<{ serie2023?: string; faldaId: string; ore: number; pesiMensili: number[] }>;
};
const record = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
const n = (x: unknown): x is number =>
  typeof x === "number" && Number.isFinite(x);
export const posizioneMappaValida = (x: unknown): x is PosizioneMappaFv =>
  record(x) && n(x.lat) && n(x.lng) && Math.abs(x.lat) <= 80 &&
  Math.abs(x.lng) <= 180;
export function leggiMappaFv(raw: unknown): MappaFv | null {
  if (
    !record(raw) || raw.versione !== 1 || !posizioneMappaValida(raw.origine) ||
    !record(raw.ricerca) || !posizioneMappaValida(raw.ricerca.posizione) ||
    typeof raw.ricerca.indirizzo !== "string" ||
    raw.ricerca.indirizzo.length > 500 || !Array.isArray(raw.falde) ||
    raw.falde.length > 12 || !n(raw.distanzaOstacoli) ||
    raw.distanzaOstacoli < 0 || raw.distanzaOstacoli > 5
  ) return null;
  const falde: MappaFv["falde"] = [];
  for (const f of raw.falde) {
    if (
      !record(f) || typeof f.id !== "string" || !f.id || f.id.length > 80 ||
      falde.some((q) => q.id === f.id) || typeof f.nome !== "string" ||
      f.nome.length > 80 || !Array.isArray(f.punti) || f.punti.length < 3 ||
      f.punti.length > 64 || !f.punti.every((p) =>
        record(p) && n(p.x) && n(p.y) && Math.abs(p.x) <= 400 &&
        Math.abs(p.y) <= 400
      ) || !n(f.inclinazione) || f.inclinazione < 0 || f.inclinazione > 75 ||
      !n(f.azimut) || f.azimut < 0 || f.azimut >= 360
    ) {
      return null;
    }
    const misura = record(f.misuraSolar) && dataMisuraValida(f.misuraSolar.data) &&
        n(f.misuraSolar.scarto) && f.misuraSolar.scarto >= 0 && f.misuraSolar.scarto <= .5 &&
        n(f.misuraSolar.campioni) && Number.isInteger(f.misuraSolar.campioni) && f.misuraSolar.campioni >= 20
      ? { data: f.misuraSolar.data, scarto: f.misuraSolar.scarto, campioni: f.misuraSolar.campioni } : undefined;
    falde.push({
      id: f.id,
      nome: f.nome,
      punti: f.punti.map((p) => ({ x: p.x, y: p.y })),
      inclinazione: f.inclinazione,
      azimut: f.azimut,
      inclinazioneStimata: f.inclinazioneStimata !== false,
      ...(misura ? { misuraSolar: misura } : {}),
      ...(n(f.dislivelloGronda) && f.dislivelloGronda >= 0 && f.dislivelloGronda <= 100 ? {dislivelloGronda:f.dislivelloGronda} : {}),
    });
  }
  let solare: MappaFv["solare"];
  if (raw.solare !== undefined) {
    if (!Array.isArray(raw.solare) || raw.solare.length !== falde.length) {
      return null;
    }
    solare = [];
    for (const s of raw.solare) {
      if (
        !record(s) || typeof s.faldaId !== "string" || !falde.some((f) =>
          f.id === s.faldaId
        ) || solare.some((f) => f.faldaId === s.faldaId) || !n(s.ore) ||
        s.ore <= 0 || s.ore > 4000 || !Array.isArray(s.pesiMensili) ||
        s.pesiMensili.length !== 12 || !s.pesiMensili.every((x) =>
          n(x) && x >= 0 && x <= 1
        ) || Math.abs(
            s.pesiMensili.reduce((a: number, b: number) => a + b, 0) - 1,
          ) > .00001
      ) return null;
      solare.push({
        ...(decodificaSerie(s.serie2023) ? {serie2023: String(s.serie2023)} : {}),
        faldaId: s.faldaId,
        ore: s.ore,
        pesiMensili: s.pesiMensili as number[],
      });
    }
  }
  return {
    versione: 1,
    origine: { lat: raw.origine.lat, lng: raw.origine.lng },
    ricerca: {
      indirizzo: raw.ricerca.indirizzo,
      posizione: {
        lat: raw.ricerca.posizione.lat,
        lng: raw.ricerca.posizione.lng,
      },
    },
    falde,
    distanzaOstacoli: raw.distanzaOstacoli,
    ...(solare ? { solare } : {}),
    ...(leggiFotoSolar(raw.fotoSolar) ? {fotoSolar:leggiFotoSolar(raw.fotoSolar)!} : {}),
  };
}
/** Le ore di sole di una falda di uno schema, con la posizione per cui sono state chieste. */
export type SoleFaldaFv = { serie2023?: string; faldaId: string; ore: number; pesiMensili: number[]; azimut: number; inclinazione: number };
/** La pendenza di uno schema senza misure scritte: la stessa che si vede nel disegno. */
const PENDENZA_SCHEMA = 20;
/** Il nome della fonte delle ore di sole, come si scrive a schermo e nel PDF. */
export const fontePvgis = (qualita: string | null | undefined) => qualita === "nasa" ? "NASA POWER" : "PVGIS";
/** Come stanno i pannelli su una falda di uno schema: sui supporti decide la posa, altrimenti la falda. */
export function posaFaldaFv(raw: Record<string, unknown>, falda: Record<string, unknown>): { azimut?: number; inclinazione: number; coppie?: true } {
  const cfg = raw.industriale;
  if (record(cfg) && n(cfg.inclinazione) && (cfg.posa === "sud" || cfg.posa === "est_ovest"))
    return cfg.posa === "sud" ? { azimut: 180, inclinazione: cfg.inclinazione } : { azimut: 90, inclinazione: cfg.inclinazione, coppie: true };
  return {
    ...(n(falda.azimut) ? { azimut: falda.azimut } : {}),
    inclinazione: n(falda.inclinazione) ? falda.inclinazione : record(raw.schema3d) && n(raw.schema3d.pendenza) ? raw.schema3d.pendenza : PENDENZA_SCHEMA,
  };
}
/**
 * Ore per falda di uno schema senza mappa. Valgono solo se coprono tutte le falde come
 * sono adesso: girata o inclinata una falda, la stima vecchia non è più la sua.
 */
export function leggiSoleFalde(raw: unknown): SoleFaldaFv[] | null {
  if (!record(raw) || raw.mappa || !Array.isArray(raw.soleFalde) || !Array.isArray(raw.falde) || !raw.falde.length) return null;
  const righe = raw.soleFalde as unknown[];
  const uscita: SoleFaldaFv[] = [];
  for (const f of raw.falde) {
    if (!record(f)) return null;
    const s = righe.find((r) => record(r) && r.faldaId === f.id), posa = posaFaldaFv(raw, f);
    if (
      !record(s) || typeof s.faldaId !== "string" || !n(s.ore) || s.ore <= 0 || s.ore > 4000 ||
      !n(s.azimut) || !n(s.inclinazione) || s.inclinazione !== posa.inclinazione ||
      (posa.inclinazione > 0 && s.azimut !== posa.azimut) ||
      !Array.isArray(s.pesiMensili) || s.pesiMensili.length !== 12 ||
      !s.pesiMensili.every((x) => n(x) && x >= 0 && x <= 1) ||
      Math.abs((s.pesiMensili as number[]).reduce((a, b) => a + b, 0) - 1) > .00001
    ) return null;
    uscita.push({ ...(decodificaSerie(s.serie2023) ? {serie2023: String(s.serie2023)} : {}), faldaId: s.faldaId, ore: s.ore, pesiMensili: s.pesiMensili as number[], azimut: s.azimut, inclinazione: s.inclinazione });
  }
  return uscita;
}
/** Media delle falde di uno schema, pesata sui pannelli posati (o sulla superficie, prima della posa). */
function resaSchemaFv(raw: Record<string, unknown>) {
  const sole = leggiSoleFalde(raw);
  if (!sole) return null;
  const pannelli = raw.pannelli as unknown[], falde = raw.falde as Array<Record<string, unknown>>;
  let peso = 0, ore = 0;
  const mesi = Array(12).fill(0) as number[];
  const orientamento = Array<number>(12).fill(0);
  const faldeOrarie: FaldaOraria[] = [];
  let completa = true;
  for (const s of sole) {
    const punti = falde.find((f) => f.id === s.faldaId)?.punti as Array<{ x: number; y: number }> | undefined;
    const area = Array.isArray(punti) ? Math.abs(punti.reduce((v, p, i) => {
      const q = punti[(i + 1) % punti.length];
      return v + p.x * q.y - q.x * p.y;
    }, 0)) / 2 : 0;
    const w = pannelli.length ? pannelli.filter((p) => record(p) && p.faldaId === s.faldaId).length : area;
    peso += w;
    // Per le coppie est/ovest il dato solare comprende già entrambe le esposizioni.
    const ovest = record(raw.industriale) && raw.industriale.posa === "est_ovest"
      ? 0 : componenteOvest(s.azimut, s.inclinazione);
    if (w > 0) {
      if (s.serie2023) faldeOrarie.push({serie2023:s.serie2023, pesi:s.pesiMensili.map(v => v*s.ore*w)});
      else completa = false;
    }
    ore += s.ore * w;
    for (let i = 0; i < 12; i++) {
      const energia = s.pesiMensili[i] * s.ore * w;
      mesi[i] += energia;
      orientamento[i] += energia * ovest;
    }
  }
  return peso > 0 && ore > 0 ? { ore: ore / peso, pesiMensili: mesi.map((x) => x / ore), profiloSolare: { ...(completa && faldeOrarie.length ? {faldeOrarie} : {}), ovest: mesi.map((v, i) => v ? orientamento[i] / v : 0) } } : null;
}
// Componente est-ovest della normale alla falda. Nessun anticipo o ritardo su un piano.
function componenteOvest(azimut: number, inclinazione: number) {
  return Math.sin((azimut - 180) * Math.PI / 180) * Math.sin(inclinazione * Math.PI / 180);
}
export function resaMappaFv(raw: unknown) {
  if (!record(raw) || !Array.isArray(raw.pannelli)) return null;
  if (!raw.mappa) return resaSchemaFv(raw);
  const m = leggiMappaFv(raw.mappa);
  if (!m?.solare?.length) return null;
  let peso = 0, ore = 0;
  const mesi = Array(12).fill(0) as number[];
  const orientamento = Array<number>(12).fill(0);
  const faldeOrarie: FaldaOraria[] = [];
  let completa = true;
  for (const s of m.solare) {
    const f = m.falde.find((f) => f.id === s.faldaId)!,
      conta = raw.pannelli.filter((p) =>
        record(p) && p.faldaId === f.id
      ).length;
    const area = Math.abs(f.punti.reduce((v, p, i) => {
      const q = f.punti[(i + 1) % f.punti.length];
      return v + p.x * q.y - q.x * p.y;
    }, 0)) / 2 / Math.cos(f.inclinazione * Math.PI / 180);
    const w = raw.pannelli.length ? conta : area;
    peso += w;
    // Per le coppie est/ovest il dato solare comprende già entrambe le esposizioni.
    const ovest = record(raw.industriale) && raw.industriale.posa === "est_ovest"
      ? 0 : componenteOvest(f.azimut, f.inclinazione);
    if (w > 0) {
      if (s.serie2023) faldeOrarie.push({serie2023:s.serie2023, pesi:s.pesiMensili.map(v => v*s.ore*w)});
      else completa = false;
    }
    ore += s.ore * w;
    for (let i = 0; i < 12; i++) {
      const energia = s.pesiMensili[i] * s.ore * w;
      mesi[i] += energia;
      orientamento[i] += energia * ovest;
    }
  }
  if (!(peso > 0 && ore > 0)) return null;
  return { ore: ore / peso, pesiMensili: mesi.map((x) => x / ore), profiloSolare: { ...(completa && faldeOrarie.length ? {faldeOrarie} : {}), latitudine: m.origine.lat, ovest: mesi.map((v, i) => v ? orientamento[i] / v : 0) } };
}
const R = 6378137, rad = Math.PI / 180;
export function metriDaCoordinate(
  p: PosizioneMappaFv,
  origine: PosizioneMappaFv,
) {
  return {
    x: (p.lng - origine.lng) * rad * R * Math.cos(origine.lat * rad),
    y: (p.lat - origine.lat) * rad * R,
  };
}
export function coordinateDaMetri(
  p: { x: number; y: number },
  origine: PosizioneMappaFv,
): PosizioneMappaFv {
  return {
    lat: origine.lat + p.y / R / rad,
    lng: origine.lng + p.x / (R * Math.cos(origine.lat * rad)) / rad,
  };
}
const mondo = (p: PosizioneMappaFv) => ({
  x: (p.lng + 180) / 360,
  y: (1 -
    Math.log(Math.tan(p.lat * rad) + 1 / Math.cos(p.lat * rad)) / Math.PI) / 2,
});
export function coordinateDaPixel(
  p: { x: number; y: number },
  centro: PosizioneMappaFv,
  zoom: number,
  w = 640,
  h = 440,
): PosizioneMappaFv {
  const c = mondo(centro),
    scala = 256 * 2 ** zoom,
    x = c.x + (p.x - w / 2) / scala,
    y = c.y + (p.y - h / 2) / scala;
  return {
    lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / rad,
    lng: x * 360 - 180,
  };
}
export function pixelDaCoordinate(
  p: PosizioneMappaFv,
  centro: PosizioneMappaFv,
  zoom: number,
  w = 640,
  h = 440,
) {
  const a = mondo(p), b = mondo(centro), s = 256 * 2 ** zoom;
  return { x: w / 2 + (a.x - b.x) * s, y: h / 2 + (a.y - b.y) * s };
}
export function rettangoloRuotatoFv(
  centro: { x: number; y: number },
  w: number,
  h: number,
  rotazione: number,
) {
  const a = rotazione * rad;
  return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]
    .map(([x, y]) => ({
      x: centro.x + x * Math.cos(a) - y * Math.sin(a),
      y: centro.y + x * Math.sin(a) + y * Math.cos(a),
    }));
}
