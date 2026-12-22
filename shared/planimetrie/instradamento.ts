/**
 * Dove passa una linea (cavo, tubo, canale) fra due punti della casa.
 *
 * Una regola sola per editor, tavole PDF e 3D: tratti a squadra con le pareti, dentro casa, e a parità di
 * metri quello che buca meno muri e resta più vicino alle pareti. Si esce all'aperto solo quando uno dei
 * due capi sta fuori, e per il tratto più corto. Prima la linea faceva sempre un angolo solo («prima x, poi
 * y») e in una casa a L quell'angolo cadeva in giardino.
 *
 * I metri restano quelli della distanza a squadra, tranne quando la casa rientra (una pianta a U) e la via
 * diretta passerebbe da fuori: lì il giro è più lungo davvero.
 */
import { distanza, puntoNelPoligono } from "./geometria.ts";
import type { Apertura, Punto } from "./modello.ts";

export interface StanzaDaAttraversare {
  contorno: Punto[];
  /** Quanto pesa in più ogni centimetro qui dentro: niente per le stanze di casa. */
  peso?: number;
}
export interface MuroDaAttraversare {
  p1: Punto;
  p2: Punto;
  spessore: number;
  /** Porte e varchi: da dove a dove, in cm dall'inizio della parete. */
  vani?: readonly (readonly [number, number])[];
}
export interface CasaDaAttraversare {
  stanze: readonly StanzaDaAttraversare[];
  muri: readonly MuroDaAttraversare[];
}
/** Le svolte fra i due capi, che non sono comprese. */
export type Instrada = (da: Punto, a: Punto) => Punto[];

/** Pesi di chi chiama: una terrazza si attraversa malvolentieri, la casa di un altro ancora meno. */
export const PESO_PERTINENZA = 8;
export const PESO_ALTRA_UNITA = 12;

const DISTACCO = 12; // cm dalla parete a cui corre una linea
const VICINO = 35; // cm: entro questa distanza dalla faccia la linea «segue la parete»
const FUORI = 30; // peso di un centimetro all'aperto
const SENZA_NOME = 2; // spazio chiuso fra i muri ma non disegnato come stanza
const IN_MEZZO = 0.004; // tanto poco da non comprare mai un giro più lungo
const SVOLTA = 1;
const BUCARE = 4;
const LONTANO = 1e6;
const SPESSORE_MINIMO = 5; // cm

/** Porte e varchi di una parete, come vani da cui passare. */
export function vaniDaAttraversare(aperture: readonly Pick<Apertura, "muroId" | "tipo" | "offset" | "larghezza" | "stato">[], muroId: string) {
  return aperture.filter(a => a.muroId === muroId && a.tipo !== "finestra" && a.stato !== "da_demolire")
    .map(a => [a.offset, a.offset + a.larghezza] as const);
}

/** Direzione delle pareti, fra -45° e 45°: una casa disegnata di sbieco ha le linee di sbieco come lei. */
function inclinazione(muri: readonly MuroDaAttraversare[]): number {
  let seno = 0, coseno = 0;
  for (const m of muri) {
    const dx = m.p2.x - m.p1.x, dy = m.p2.y - m.p1.y, l = Math.hypot(dx, dy), quattro = 4 * Math.atan2(dy, dx);
    seno += l * Math.sin(quattro);
    coseno += l * Math.cos(quattro);
  }
  const angolo = Math.atan2(seno, coseno) / 4;
  return Math.abs(angolo) < 3 * Math.PI / 180 ? 0 : angolo;
}

/**
 * Prepara la casa una volta e risponde per ogni linea. `bucare` è quanti centimetri di giro vale evitare un
 * muro: poco per i cavi, tanto per i tubi nel massetto, che passano dalle porte.
 */
export function instradatore(casa: CasaDaAttraversare, bucare = BUCARE): Instrada {
  if (!casa.stanze.length && !casa.muri.length) return (da, a) => (da.x === a.x || da.y === a.y ? [] : [{ x: a.x, y: da.y }]);
  const angolo = inclinazione(casa.muri);
  if (angolo) {
    const c = Math.cos(angolo), s = Math.sin(angolo);
    const avanti = (p: Punto) => ({ x: p.x * c + p.y * s, y: p.y * c - p.x * s });
    const indietro = (p: Punto) => ({ x: Math.round((p.x * c - p.y * s) * 100) / 100, y: Math.round((p.x * s + p.y * c) * 100) / 100 });
    const dritta = instradatoreDritto({
      stanze: casa.stanze.map(l => ({ ...l, contorno: l.contorno.map(avanti) })),
      muri: casa.muri.map(m => ({ ...m, p1: avanti(m.p1), p2: avanti(m.p2) })),
    }, bucare);
    return (da, a) => dritta(avanti(da), avanti(a)).map(indietro);
  }
  return instradatoreDritto(casa, bucare);
}

interface Riga {
  /** Dove cambia ciò che la riga attraversa. */
  t: number[];
  /** Peso per centimetro da t[i] a t[i + 1], oltre alla lunghezza. */
  peso: number[];
  /** Peso accumulato fino a t[i]. */
  somma: number[];
}

function instradatoreDritto(casa: CasaDaAttraversare, bucare: number): Instrada {
  const stanze = casa.stanze.filter(l => l.contorno.length >= 3);
  const muri = casa.muri.flatMap(m => {
    const l = distanza(m.p1, m.p2);
    if (!l) return [];
    const u = { x: (m.p2.x - m.p1.x) / l, y: (m.p2.y - m.p1.y) / l };
    // Dai DWG arrivano muri senza spessore: si attraversano come un tramezzo sottile, non gratis.
    const spessore = Math.max(m.spessore, SPESSORE_MINIMO);
    return [{ ...m, spessore, l, u, meta: spessore / 2, vani: m.vani ?? [] }];
  });
  const lungo = (m: (typeof muri)[number], t: number, n: number): Punto =>
    ({ x: m.p1.x + m.u.x * t - m.u.y * n, y: m.p1.y + m.u.y * t + m.u.x * n });
  const lati: [Punto, Punto][] = [];
  for (const { contorno } of stanze) contorno.forEach((p, i) => lati.push([p, contorno[(i + 1) % contorno.length]]));
  const latiCasa = lati.length;
  for (const m of muri) {
    const [da, a, n] = [-m.meta, m.l + m.meta, m.meta];
    lati.push([lungo(m, da, n), lungo(m, a, n)], [lungo(m, da, -n), lungo(m, a, -n)], [lungo(m, da, n), lungo(m, da, -n)], [lungo(m, a, n), lungo(m, a, -n)]);
    for (const [v, w] of m.vani) lati.push([lungo(m, v, n), lungo(m, v, -n)], [lungo(m, w, n), lungo(m, w, -n)]);
  }

  /** Cortile o rientranza: da almeno un lato si esce senza incontrare la casa. */
  const chiuso = (p: Punto) => {
    let su = false, giu = false, destra = false, sinistra = false;
    for (const [a, b] of lati) {
      if ((a.y > p.y) !== (b.y > p.y)) {
        if (a.x + (p.y - a.y) * (b.x - a.x) / (b.y - a.y) > p.x) destra = true; else sinistra = true;
      }
      if ((a.x > p.x) !== (b.x > p.x)) {
        if (a.y + (p.x - a.x) * (b.y - a.y) / (b.x - a.x) > p.y) su = true; else giu = true;
      }
    }
    return su && giu && destra && sinistra;
  };
  const pesoIn = (p: Punto, verticale: boolean): number => {
    let accanto = false;
    for (const m of muri) {
      const dx = p.x - m.p1.x, dy = p.y - m.p1.y;
      const t = dx * m.u.x + dy * m.u.y, n = Math.abs(dy * m.u.x - dx * m.u.y);
      if (n < m.meta && t > -m.meta && t < m.l + m.meta) {
        return m.vani.some(([v, w]) => t >= v && t <= w) ? 0 : bucare / m.spessore + 0.5;
      }
      if (n < m.meta + VICINO && t >= 0 && t <= m.l && Math.abs(verticale ? m.u.x : m.u.y) < 0.2) accanto = true;
    }
    const stanza = stanze.find(l => puntoNelPoligono(p, l.contorno));
    if (stanza) return (stanza.peso ?? 0) + (accanto ? 0 : IN_MEZZO);
    return chiuso(p) ? SENZA_NOME : FUORI;
  };

  /** Che cosa attraversa la riga y = c (o la colonna x = c), da un capo all'altro. */
  const calcolate = [new Map<number, Riga>(), new Map<number, Riga>()];
  const riga = (c: number, verticale: boolean): Riga => {
    const gia = calcolate[+verticale].get(c);
    if (gia) return gia;
    const tagli = [-LONTANO, LONTANO];
    for (const [a, b] of lati) {
      const [ca, cb, ta, tb] = verticale ? [a.x, b.x, a.y, b.y] : [a.y, b.y, a.x, b.x];
      if ((ca > c) !== (cb > c)) tagli.push(ta + (c - ca) * (tb - ta) / (cb - ca));
    }
    for (const m of muri) {
      // dove comincia e dove finisce una parete accanto alla riga
      if (Math.abs(verticale ? m.u.x : m.u.y) < 0.2) tagli.push(...(verticale ? [m.p1.y, m.p2.y] : [m.p1.x, m.p2.x]));
    }
    tagli.sort((x, y) => x - y);
    const r: Riga = { t: [tagli[0]], peso: [], somma: [0] };
    for (let i = 1; i < tagli.length; i++) {
      const prima = r.t[r.t.length - 1], cm = tagli[i] - prima;
      if (cm < 1e-6) continue;
      const t = prima + cm / 2, peso = pesoIn(verticale ? { x: c, y: t } : { x: t, y: c }, verticale);
      r.somma.push(r.somma[r.somma.length - 1] + cm * peso);
      r.peso.push(peso);
      r.t.push(tagli[i]);
    }
    calcolate[+verticale].set(c, r);
    return r;
  };
  const accumulato = (r: Riga, t: number) => {
    let da = 0, a = r.peso.length - 1;
    while (da < a) {
      const m = (da + a + 1) >> 1;
      if (r.t[m] <= t) da = m; else a = m - 1;
    }
    return r.somma[da] + (t - r.t[da]) * r.peso[da];
  };
  /** Quanto pesa, oltre ai suoi centimetri, il tratto da `da` ad `a` della riga (o colonna) c. */
  const extra = (c: number, verticale: boolean, da: number, a: number) => {
    const r = riga(c, verticale);
    return Math.abs(accumulato(r, a) - accumulato(r, da));
  };

  // Le righe su cui può correre una linea: accosto alle pareti e in asse con le porte.
  const griglia = (asse: "x" | "y") => {
    const valori: number[] = [];
    for (const [a] of lati.slice(0, latiCasa)) valori.push(a[asse] - DISTACCO, a[asse] + DISTACCO);
    for (const m of muri) {
      for (const p of [m.p1, m.p2]) valori.push(p[asse] - m.meta - DISTACCO, p[asse] + m.meta + DISTACCO);
      if (Math.abs(m.u[asse]) > 0.7) for (const [v, w] of m.vani) valori.push(lungo(m, (v + w) / 2, 0)[asse]);
    }
    valori.sort((x, y) => x - y);
    return valori.filter((v, i) => i === 0 || v - valori[i - 1] > 1);
  };
  let righe: { x: number[]; y: number[] } | undefined;
  const conCapi = (valori: number[], ...capi: number[]) =>
    [...new Set([...valori.filter(v => capi.every(c => Math.abs(c - v) > 1)), ...capi])].sort((x, y) => x - y);

  return (da, a) => {
    const dx = Math.abs(a.x - da.x), dy = Math.abs(a.y - da.y);
    const accettabile = 3;
    if (dx < 1 || dy < 1) {
      const peso = dx < 1 ? extra(da.x, true, da.y, a.y) : extra(da.y, false, da.x, a.x);
      if (peso <= accettabile) return [];
    } else {
      // Quasi sempre basta un angolo solo, da una parte o dall'altra.
      const orizzontale = extra(da.y, false, da.x, a.x) + extra(a.x, true, da.y, a.y);
      const verticale = extra(da.x, true, da.y, a.y) + extra(a.y, false, da.x, a.x);
      if (Math.min(orizzontale, verticale) <= accettabile) {
        return [orizzontale <= verticale ? { x: a.x, y: da.y } : { x: da.x, y: a.y }];
      }
    }
    righe ??= { x: griglia("x"), y: griglia("y") };
    const xs = conCapi(righe.x, da.x, a.x), ys = conCapi(righe.y, da.y, a.y);
    return percorsoMinimo(xs, ys, da, a, extra);
  };
}

/** Il giro più leggero sulla griglia (A*), contando centimetri, attraversamenti e svolte. */
function percorsoMinimo(xs: number[], ys: number[], da: Punto, a: Punto,
  extra: (c: number, verticale: boolean, da: number, a: number) => number): Punto[] {
  const nx = xs.length, ny = ys.length;
  // Uno stato è un nodo più la direzione con cui ci si arriva: pari in orizzontale, dispari in verticale.
  const costo = new Float64Array(nx * ny * 2).fill(Infinity), prima = new Int32Array(nx * ny * 2).fill(-1);
  const chiusi = new Uint8Array(nx * ny * 2);
  const inizio = ys.indexOf(da.y) * nx + xs.indexOf(da.x), fine = ys.indexOf(a.y) * nx + xs.indexOf(a.x);
  const coda = new Coda();
  const stima = (nodo: number) => Math.abs(xs[nodo % nx] - a.x) + Math.abs(ys[Math.floor(nodo / nx)] - a.y);
  for (const verso of [0, 1]) {
    costo[inizio * 2 + verso] = 0;
    coda.metti(stima(inizio), inizio * 2 + verso);
  }
  let arrivo = -1;
  for (let s = coda.togli(); s !== undefined; s = coda.togli()) {
    if (chiusi[s]) continue;
    chiusi[s] = 1;
    const nodo = s >> 1, verso = s & 1;
    if (nodo === fine) { arrivo = s; break; }
    const ix = nodo % nx, iy = Math.floor(nodo / nx);
    for (const [vx, vy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const jx = ix + vx, jy = iy + vy;
      if (jx < 0 || jy < 0 || jx >= nx || jy >= ny) continue;
      const verticale = vx === 0, prossimo = (jy * nx + jx) * 2 + +verticale;
      if (chiusi[prossimo]) continue;
      const cm = verticale ? Math.abs(ys[jy] - ys[iy]) : Math.abs(xs[jx] - xs[ix]);
      const peso = costo[s] + cm + (verso === +verticale ? 0 : SVOLTA)
        + (verticale ? extra(xs[ix], true, ys[iy], ys[jy]) : extra(ys[iy], false, xs[ix], xs[jx]));
      if (peso >= costo[prossimo] - 1e-9) continue;
      costo[prossimo] = peso;
      prima[prossimo] = s;
      coda.metti(peso + stima(prossimo >> 1), prossimo);
    }
  }
  const punti: Punto[] = [];
  for (let s = arrivo; s >= 0; s = prima[s]) punti.unshift({ x: xs[(s >> 1) % nx], y: ys[Math.floor((s >> 1) / nx)] });
  return punti.slice(1, -1).filter((p, i) => {
    const prec = punti[i], succ = punti[i + 2];
    return !((prec.x === p.x && p.x === succ.x) || (prec.y === p.y && p.y === succ.y));
  });
}

/** Coda di priorità minima: prima il giro che promette di costare meno. */
class Coda {
  private pesi: number[] = [];
  private voci: number[] = [];
  metti(peso: number, voce: number) {
    let i = this.pesi.length;
    while (i > 0) {
      const su = (i - 1) >> 1;
      if (this.pesi[su] <= peso) break;
      this.pesi[i] = this.pesi[su];
      this.voci[i] = this.voci[su];
      i = su;
    }
    this.pesi[i] = peso;
    this.voci[i] = voce;
  }
  togli(): number | undefined {
    if (!this.voci.length) return undefined;
    const prima = this.voci[0], peso = this.pesi.pop()!, voce = this.voci.pop()!;
    const n = this.voci.length;
    if (n) {
      let i = 0;
      for (;;) {
        let figlio = 2 * i + 1;
        if (figlio >= n) break;
        if (figlio + 1 < n && this.pesi[figlio + 1] < this.pesi[figlio]) figlio++;
        if (this.pesi[figlio] >= peso) break;
        this.pesi[i] = this.pesi[figlio];
        this.voci[i] = this.voci[figlio];
        i = figlio;
      }
      this.pesi[i] = peso;
      this.voci[i] = voce;
    }
    return prima;
  }
}
