/**
 * Dal disegno del tetto ai volumi che fanno ombra: camini, abbaini, alberi e palazzi
 * attorno ai pannelli, tutti nelle stesse coordinate (metri est/nord, quota da terra).
 */
import { limitiDisegno, verticiModulo, type DisegnoCommercialeFv, type PuntoFv } from "./fvDisegnoCommerciale.ts";
import { profiloFalda } from "./fvProfiloFalda.ts";
import { geometriaTettoDocumento } from "./fvTettoDocumento.ts";
import { esposizioneFalde, normalizzaAzimut, perditaAnnuaOmbre, type PannelloAlSole, type VolumeOmbra } from "./fvSoleTetto.ts";

type P3 = { x: number; y: number; z: number };
type Scena = { pannelli: PannelloAlSole[]; ostacoli: Array<{ id: string; punti: P3[] }>; contorno: PuntoFv[] };

/** Altezza proposta per ogni ostacolo: si vede scritta e si corregge. */
export const ALTEZZA_OSTACOLO: Record<string, number> = { camino: 1.2, abbaino: 1.5, antenna: 2, lucernario: 0, impianto: 1, evacuatore: .3, corridoio: 0 };

/** Verso dove guarda (in radianti, 0 nord) il bordo basso di uno schema orientato. */
function bassoDelDisegno(piano: DisegnoCommercialeFv): number | null {
  const esposte = piano.mappa ? null : esposizioneFalde(piano);
  // Le tavole dei rilievi importati affiancano le falde: le distanze fra loro non sono vere.
  if (!esposte || piano.rilievo) return null;
  const { doppia } = profiloFalda(piano);
  // Con tre o quattro falde il foglio non dice come stanno nello spazio: meglio nessun conto che uno sbagliato.
  if (!doppia && piano.falde.length !== 1) return null;
  if (doppia && esposte[0].inclinazione > 0 && Math.abs(normalizzaAzimut(esposte[0].azimut - esposte[1].azimut) - 180) > 1) return null;
  const b = limitiDisegno(piano), centro = b.y + b.h / 2, f = piano.falde[0], esposta = esposte.find((e) => e.faldaId === f.id)!;
  const sotto = f.punti.reduce((s, p) => s + p.y, 0) / f.punti.length > centro;
  // Da che parte scende la prima falda nel disegno: verso il basso (y cresce) o verso l'alto.
  const invertita = piano.schema3d?.invertita === true;
  const scendeGiu = doppia ? sotto !== invertita : invertita;
  return (esposta.azimut + (scendeGiu ? 0 : 180)) * Math.PI / 180;
}

/** Una direzione della bussola, riportata sul foglio dello schema. `null` se non si sa com'è orientato. */
export function versoNelDisegno(piano: DisegnoCommercialeFv, azimut: number): PuntoFv | null {
  const giu = bassoDelDisegno(piano), a = azimut * Math.PI / 180;
  if (giu === null) return null;
  return { x: Math.cos(a) * Math.sin(giu) - Math.sin(a) * Math.cos(giu), y: Math.sin(a) * Math.sin(giu) + Math.cos(a) * Math.cos(giu) };
}

/** Lo schema è disegnato senza nord: lo si gira finché le falde guardano dove è stato scritto. */
function scenaSchema(piano: DisegnoCommercialeFv): Scena | null {
  const giu = bassoDelDisegno(piano);
  if (giu === null) return null;
  const profilo = profiloFalda(piano), b = limitiDisegno(piano), centro = b.y + b.h / 2;
  const mondo = (p: PuntoFv, su = 0): P3 => {
    const x = p.x - b.x - b.w / 2, y = (p.y - centro) * profilo.coseno;
    // Con «giù» a sud, la destra del disegno è est.
    return { x: -x * Math.cos(giu) + y * Math.sin(giu), y: x * Math.sin(giu) + y * Math.cos(giu), z: profilo.quota(p.y) + su };
  };
  const rett = (o: { x: number; y: number; w: number; h: number }) => [{ x: o.x, y: o.y }, { x: o.x + o.w, y: o.y }, { x: o.x + o.w, y: o.y + o.h }, { x: o.x, y: o.y + o.h }];
  return {
    pannelli: piano.pannelli.map((p) => ({ id: p.id, vertici: verticiModulo(p, piano.modulo).map((v) => mondo(v, .055)) })),
    ostacoli: piano.ostacoli.map((o) => ({ id: o.id, punti: rett(o).map((v) => mondo(v)) })),
    contorno: piano.falde.flatMap((q) => q.punti.map((v) => mondo(v))),
  };
}

function scena(piano: DisegnoCommercialeFv): Scena | null {
  if (!piano.mappa) return scenaSchema(piano);
  if (!piano.pannelli.every((p) => piano.mappa!.falde.some((f) => f.id === p.faldaId))) return null;
  const g = geometriaTettoDocumento(piano);
  return g && {
    pannelli: g.pannelli.map((p) => ({ id: p.id, vertici: p.punti })),
    ostacoli: g.ostacoli.map((o) => ({ id: o.id, punti: o.punti })),
    contorno: g.falde.flatMap((f) => f.punti),
  };
}

/** Ci sono camini con un'altezza, alberi o palazzi: c'è qualcosa da calcolare. */
export const haOmbreDisegnate = (piano: DisegnoCommercialeFv) =>
  !!piano.vicini?.length || piano.ostacoli.some((o) => (o.altezza ?? 0) > 0);

/**
 * Perdita annua per ombra del disegno, in frazione. `null` quando manca qualcosa per
 * calcolarla (nessun pannello, oppure non si sa da che parte guarda il tetto).
 */
export function ombreDelDisegno(piano: DisegnoCommercialeFv, latitudine?: number | null) {
  if (!piano.pannelli.length) return null;
  const s = scena(piano);
  if (!s) return null;
  const volumi: VolumeOmbra[] = s.ostacoli.flatMap((o) => {
    const altezza = piano.ostacoli.find((q) => q.id === o.id)?.altezza ?? 0;
    const z = o.punti.map((p) => p.z);
    return altezza > 0 ? [{ id: o.id, base: o.punti.map(({ x, y }) => ({ x, y })), da: Math.min(...z) - .1, a: Math.max(...z) + altezza }] : [];
  });
  const xs = s.contorno.map((p) => p.x), ys = s.contorno.map((p) => p.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  for (const v of piano.vicini ?? []) {
    const a = v.azimut * Math.PI / 180, d = { x: Math.sin(a), y: Math.cos(a) }, lato = { x: d.y, y: -d.x };
    // La distanza si misura dal bordo del tetto in quella direzione, come la vede chi è in giardino.
    const bordo = Math.max(...s.contorno.map((p) => (p.x - cx) * d.x + (p.y - cy) * d.y));
    const vicino = bordo + v.distanza, lontano = vicino + (v.tipo === "albero" ? v.larghezza : Math.max(6, v.larghezza / 2));
    const m = v.larghezza / 2, q = (l: number, w: number) => ({ x: cx + d.x * l + lato.x * w, y: cy + d.y * l + lato.y * w });
    // Sotto la chioma passa luce, ma il tronco e i rami bassi stanno sotto la gronda: si parte da terra.
    volumi.push({ id: v.id, base: [q(vicino, -m), q(vicino, m), q(lontano, m), q(lontano, -m)], da: 0, a: v.altezza });
  }
  return perditaAnnuaOmbre(s.pannelli, volumi, latitudine ?? piano.mappa?.origine.lat ?? 42);
}
