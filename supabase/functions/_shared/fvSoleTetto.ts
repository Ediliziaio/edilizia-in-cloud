/**
 * Il sole sul tetto disegnato: da che parte guarda ogni falda, quanto rende rispetto
 * alla posizione migliore e quanta energia si perde per le ombre vicine.
 *
 * Tutto puro, senza rete: serve all'editor mentre si disegna. Le ore di sole usate nei
 * conti del preventivo restano quelle di PVGIS (`resaMappaFv`); qui si decide l'ordine
 * delle falde e la perdita per ombra, dichiarata come stima.
 */
import type { DisegnoCommercialeFv, PuntoFv } from "./fvDisegnoCommerciale.ts";
import { profiloFalda } from "./fvProfiloFalda.ts";
import { PESI_SOLARI_FV } from "./fvSimulazioneEnergetica.ts";

const RAD = Math.PI / 180;
export const normalizzaAzimut = (a: number) => ((a % 360) + 360) % 360;

export type EsposizioneFalda = { faldaId: string; nome: string; azimut: number; inclinazione: number };

/** Orientamento noto di ogni falda, dalla mappa o scritto sullo schema. `null` se ne manca anche uno. */
export function esposizioneFalde(piano: DisegnoCommercialeFv): EsposizioneFalda[] | null {
  if (piano.mappa) {
    const righe = piano.falde.map((f) => {
      const m = piano.mappa!.falde.find((q) => q.id === f.id);
      return m ? { faldaId: f.id, nome: f.nome, azimut: m.azimut, inclinazione: m.inclinazione } : null;
    });
    return righe.every((r) => r) ? righe as EsposizioneFalda[] : null;
  }
  const righe = piano.falde.map((f) => ({ f, inclinazione: f.inclinazione ?? piano.schema3d?.pendenza ?? 20 }));
  // Su un tetto piano la direzione non conta: si può calcolare anche se nessuno l'ha scelta.
  if (righe.some(({ f, inclinazione }) => inclinazione > 0 && f.azimut === undefined)) return null;
  return righe.map(({ f, inclinazione }) => ({ faldaId: f.id, nome: f.nome, azimut: f.azimut ?? 180, inclinazione }));
}

/**
 * Orienta una falda dello schema. Su due falde contrapposte l'altra guarda dalla parte
 * opposta: chi disegna sceglie una volta sola.
 */
export function orientaFalda(piano: DisegnoCommercialeFv, faldaId: string, azimut: number): DisegnoCommercialeFv {
  if (piano.mappa || !Number.isFinite(azimut)) return piano;
  const a = normalizzaAzimut(azimut), { doppia } = profiloFalda(piano);
  return {
    ...piano,
    falde: piano.falde.map((f) =>
      f.id === faldaId ? { ...f, azimut: a } : doppia ? { ...f, azimut: normalizzaAzimut(a + 180) } : f
    ),
  };
}

type Vettore = { e: number; n: number; z: number };
type PosizioneSole = { mese: number; sole: Vettore; diretta: number; diffusa: number };

/** Un giorno tipo al mese, ogni mezz'ora di tempo solare: abbastanza per una media annua. */
export function posizioniSole(lat: number): PosizioneSole[] {
  const giorni = [17, 47, 75, 105, 135, 162, 198, 228, 258, 288, 318, 344];
  const l = lat * RAD, uscita: PosizioneSole[] = [];
  giorni.forEach((n, mese) => {
    const d = 23.45 * RAD * Math.sin(2 * Math.PI * (284 + n) / 365);
    for (let minuti = 255; minuti < 1200; minuti += 30) {
      const h = (minuti - 720) / 4 * RAD;
      const z = Math.sin(l) * Math.sin(d) + Math.cos(l) * Math.cos(d) * Math.cos(h);
      if (z <= .035) continue;
      const massa = 1 / (z + .50572 * Math.pow(96.07995 - Math.acos(z) / RAD, -1.6364));
      const diretta = 1353 * Math.pow(.7, Math.pow(massa, .678));
      uscita.push({
        mese,
        sole: {
          e: -Math.cos(d) * Math.sin(h),
          n: Math.cos(l) * Math.sin(d) - Math.sin(l) * Math.cos(d) * Math.cos(h),
          z,
        },
        diretta: diretta * .55,
        diffusa: 60 + 190 * z,
      });
    }
  });
  return uscita;
}

const normale = (azimut: number, inclinazione: number): Vettore => {
  const s = Math.sin(inclinazione * RAD);
  return { e: s * Math.sin(azimut * RAD), n: s * Math.cos(azimut * RAD), z: Math.cos(inclinazione * RAD) };
};
const punto = (a: Vettore, b: Vettore) => a.e * b.e + a.n * b.n + a.z * b.z;

const cacheResa = new Map<string, number>();
function energiaRelativa(azimut: number, inclinazione: number, lat: number) {
  const chiave = `${Math.round(azimut)}:${Math.round(inclinazione)}:${Math.round(lat)}`;
  const presente = cacheResa.get(chiave);
  if (presente !== undefined) return presente;
  const n = normale(Math.round(azimut), Math.round(inclinazione));
  const cielo = (1 + n.z) / 2;
  const valore = posizioniSole(Math.round(lat)).reduce((s, p) => s + p.diretta * Math.max(0, punto(n, p.sole)) + p.diffusa * cielo, 0);
  if (cacheResa.size > 4000) cacheResa.clear();
  cacheResa.set(chiave, valore);
  return valore;
}

/** Quota (0..1) della resa rispetto a una falda a sud inclinata di 30°. Serve a confrontare, non a preventivare. */
export function resaRelativaFalda(azimut: number, inclinazione: number, lat = 42) {
  return Math.min(1, energiaRelativa(normalizzaAzimut(azimut), inclinazione, lat) / energiaRelativa(180, 30, lat));
}

/** Le falde da riempire, dalla più soleggiata. Senza orientamento resta l'ordine del disegno. */
export function faldePerSole<T extends { id: string }>(piano: DisegnoCommercialeFv, falde: T[]): T[] {
  // Coi supporti inclinati i pannelli non seguono la falda: l'ordine lo decide chi disegna.
  if (falde.length < 2 || (piano.industriale && piano.industriale.posa !== "aderente")) return falde;
  const esposte = esposizioneFalde(piano);
  if (!esposte) return falde;
  const lat = piano.mappa?.origine.lat ?? 42;
  // Differenze sotto il 2% non giustificano di cambiare falda: contano come pari.
  const voto = new Map(esposte.map((f) => [f.faldaId, Math.round(resaRelativaFalda(f.azimut, f.inclinazione, lat) * 50)]));
  return falde.map((f, i) => ({ f, i })).sort((a, b) => (voto.get(b.f.id) ?? 0) - (voto.get(a.f.id) ?? 0) || a.i - b.i).map((v) => v.f);
}

/** Un ostacolo che fa ombra: base in pianta (metri est/nord) e quote di base e cima. */
export type VolumeOmbra = { id: string; base: PuntoFv[]; da: number; a: number };
/** Un pannello nello spazio: quattro vertici (est, nord, quota), nell'ordine del contorno. */
export type PannelloAlSole = { id: string; vertici: Array<{ x: number; y: number; z: number }> };

/** Il raggio verso il sole attraversa il volume? Base convessa. */
function copre(v: VolumeOmbra, x: number, y: number, z: number, s: Vettore) {
  let entra = 0, esce = Infinity;
  const verso = Math.sign(v.base.reduce((t, p, i) => {
    const q = v.base[(i + 1) % v.base.length];
    return t + p.x * q.y - q.x * p.y;
  }, 0)) || 1;
  for (let i = 0; i < v.base.length; i++) {
    const p = v.base[i], q = v.base[(i + 1) % v.base.length];
    // Distanza con segno dal lato (positiva dentro) e quanto cambia lungo il raggio.
    const nx = -(q.y - p.y) * verso, ny = (q.x - p.x) * verso;
    const dentro = (x - p.x) * nx + (y - p.y) * ny, passo = s.e * nx + s.n * ny;
    if (Math.abs(passo) < 1e-12) {
      if (dentro < 0) return false;
      continue;
    }
    const t = -dentro / passo;
    if (passo > 0) entra = Math.max(entra, t);
    else esce = Math.min(esce, t);
    if (entra >= esce) return false;
  }
  const basso = z + s.z * entra, alto = esce === Infinity ? Infinity : z + s.z * esce;
  return basso <= v.a && alto >= v.da;
}

/** Direzioni del cielo, ognuna col suo pezzo di volta: dodici rotte per sei altezze. */
const VOLTA: Array<Vettore & { peso: number }> = [0, 1, 2, 3, 4, 5].flatMap((k) => {
  const basso = k * 15 * RAD, alto = (k + 1) * 15 * RAD, h = (basso + alto) / 2;
  return Array.from({ length: 12 }, (_, i) => {
    const a = (i * 30 + 15) * RAD;
    return { e: Math.cos(h) * Math.sin(a), n: Math.cos(h) * Math.cos(a), z: Math.sin(h), peso: Math.sin(alto) - Math.sin(basso) };
  });
});
/** Un muro davanti toglie il cielo che copre, ma un po' di luce la rimanda. */
const LUCE_RIMANDATA = .2;

/**
 * Perdita annua per ombra (0..0,6). Ogni pannello è diviso nelle tre strisce dei suoi
 * diodi: una striscia toccata dall'ombra si conta ferma. È una stima prudente.
 */
export function perditaAnnuaOmbre(pannelli: PannelloAlSole[], volumi: VolumeOmbra[], lat: number, pesiMensili: readonly number[] = PESI_SOLARI_FV) {
  const vuoto = { perdita: 0, perPannello: pannelli.map((p) => ({ id: p.id, perdita: 0 })) };
  const attivi = volumi.filter((v) => v.a > v.da && v.base.length >= 3);
  if (!pannelli.length || !attivi.length || !Number.isFinite(lat)) return vuoto;
  const posizioni = posizioniSole(lat), somma = pesiMensili.reduce((a, b) => a + b, 0) || 1;
  const uno = (p: PannelloAlSole) => {
    const [a, b, , d] = p.vertici;
    const u = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z }, v = { x: d.x - a.x, y: d.y - a.y, z: d.z - a.z };
    let n: Vettore = { e: u.y * v.z - u.z * v.y, n: u.z * v.x - u.x * v.z, z: u.x * v.y - u.y * v.x };
    const lung = Math.hypot(n.e, n.n, n.z) || 1;
    if (n.z < 0) n = { e: -n.e, n: -n.n, z: -n.z };
    n = { e: n.e / lung, n: n.n / lung, z: n.z / lung };
    // Le strisce corrono lungo il lato lungo.
    const [corto, lungo] = Math.hypot(u.x, u.y, u.z) <= Math.hypot(v.x, v.y, v.z) ? [u, v] : [v, u];
    const punti = [0, 1, 2].map((s) => [.1, .37, .63, .9].map((l) => {
      const k = (s + .5) / 3;
      return { x: a.x + corto.x * k + lungo.x * l, y: a.y + corto.y * k + lungo.y * l, z: a.z + corto.z * k + lungo.z * l + .02 };
    }));
    // Quota di energia che arriva dal sole diretto su questa falda: il resto è luce del cielo, che si perde solo per il pezzo coperto.
    let diretta = 0, cielo = 0;
    const pieno = Array(12).fill(0) as number[], perso = Array(12).fill(0) as number[];
    for (const q of posizioni) {
      const incidenza = punto(n, q.sole);
      cielo += q.diffusa * (1 + n.z) / 2;
      if (incidenza <= 0) continue;
      const peso = q.diretta * incidenza;
      pieno[q.mese] += peso;
      diretta += peso;
      const ferme = punti.filter((ps) => ps.some((r) => attivi.some((o) => copre(o, r.x, r.y, r.z, q.sole)))).length;
      perso[q.mese] += peso * ferme / 3;
    }
    const centro = { x: (a.x + p.vertici[2].x) / 2, y: (a.y + p.vertici[2].y) / 2, z: (a.z + p.vertici[2].z) / 2 + .02 };
    let volta = 0, coperta = 0;
    for (const d of VOLTA) {
      const peso = d.peso * Math.max(0, punto(n, d));
      if (!peso) continue;
      volta += peso;
      if (attivi.some((o) => copre(o, centro.x, centro.y, centro.z, d))) coperta += peso;
    }
    const totale = diretta + cielo;
    if (!(totale > 0)) return 0;
    return pieno.reduce((t, x, m) => t + (x > 0 ? pesiMensili[m] / somma * perso[m] / x : 0), 0) * diretta / totale
      + (volta > 0 ? coperta / volta : 0) * (1 - LUCE_RIMANDATA) * cielo / totale;
  };
  const perPannello = pannelli.map((p) => ({ id: p.id, perdita: Math.min(1, uno(p)) }));
  const perdita = perPannello.reduce((s, p) => s + p.perdita, 0) / perPannello.length;
  return { perdita: Math.min(.6, Math.round(perdita * 1000) / 1000), perPannello };
}
