/**
 * Planimetrie — di chi è ogni pezzo di pavimento quando i muri cambiano. Funzioni pure (cm).
 *
 * I muri da soli non bastano: soggiorno e cucina stanno spesso nello stesso spazio, senza una parete
 * in mezzo, e per i muri sono una stanza sola. Quando una parete si sposta, si aggiunge o si toglie:
 *   1. `abitanti` dice quali stanze continuano a vivere in ogni spazio nuovo;
 *   2. `ripartisci` divide lo spazio fra le stanze che ci vivono, senza buchi e senza sovrapposizioni.
 */
import { areaConSegno, areaPoligono, contornoIncrociato, distanza, distanzaPuntoSegmento, puntoNelPoligono, ricostruisciLocali, type ContornoRicostruito } from "./geometria.ts";
import type { Muro, Punto } from "./modello.ts";
import { ritagliaRegioniFinitura } from "./superficiFiniture.ts";

const riquadro = (pts: readonly Punto[]) => pts.reduce((r, p) => ({
  x0: Math.min(r.x0, p.x), y0: Math.min(r.y0, p.y), x1: Math.max(r.x1, p.x), y1: Math.max(r.y1, p.y),
}), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
const siToccano = (a: readonly Punto[], b: readonly Punto[]) => {
  const r = riquadro(a), s = riquadro(b);
  return r.x0 < s.x1 && s.x0 < r.x1 && r.y0 < s.y1 && s.y0 < r.y1;
};

/** La superficie che due contorni hanno in comune, in cm². */
export function areaComune(a: Punto[], b: Punto[]): number {
  if (a.length < 3 || b.length < 3 || !siToccano(a, b)) return 0;
  return ritagliaRegioniFinitura([a, b], p => puntoNelPoligono(p, a) && puntoNelPoligono(p, b))
    .reduce((somma, r) => somma + areaPoligono(r), 0);
}

export interface Residente {
  id: string;
  /** Il suo pavimento prima della modifica. */
  prima: Punto[];
  /** Se in questo passaggio la stanza è stata ritoccata: il contorno da cui si parte e quello a cui si arriva. */
  ritocco?: { da: Punto[]; a: Punto[] };
  /** Dov'è oggi: tolta una parete del progetto, la stanza riprende il suo posto. */
  oggi?: Punto[];
  /** Disegnata adesso: lo spazio che racchiude è suo. */
  nuova?: boolean;
  /** Ha ancora il nome dato dall'app («Stanza 6»): unita a una stanza con un nome vero, resta quella. */
  provvisoria?: boolean;
}

export interface SpaziChiusi {
  /** Gli spazi chiusi dai muri dopo la modifica. */
  facce: Punto[][];
  /** Quelli di prima, nella stessa versione. */
  faccePrima: Punto[][];
  /** Quelli di oggi, quando si lavora sul progetto. */
  facceOggi?: Punto[][];
}

/** Lo spazio che contiene la parte più grande di un contorno; -1 se nessuno. */
export function spazioDi(contorno: Punto[] | undefined, spazi: readonly Punto[][]): number {
  let quale = -1, massimo = 1;
  if (contorno) spazi.forEach((s, i) => { const comune = areaComune(contorno, s); if (comune > massimo) { massimo = comune; quale = i; } });
  return quale;
}

/** Il grosso della stanza non sta in nessuno spazio chiuso: intorno le manca una parete. */
export function restaAperta(contorno: Punto[], facce: readonly Punto[][]): boolean {
  let fuori = areaPoligono(contorno), massimo = 0;
  for (const f of facce) { const comune = areaComune(contorno, f); fuori -= comune; massimo = Math.max(massimo, comune); }
  return fuori > massimo;
}

/** Quello che resta di una stanza aperta quando un pezzo diventa uno spazio chiuso di altri, `via` con le sue pareti. Lo stesso contorno se non cambia niente. */
export function ritaglia(contorno: Punto[], via: readonly Punto[][]): Punto[] {
  const tolti = via.filter(v => areaComune(contorno, v) > 100);
  if (!tolti.length) return contorno;
  const [resto] = contorniDelleCelle(ritagliaRegioniFinitura([contorno, ...tolti], p => puntoNelPoligono(p, contorno) && !tolti.some(v => puntoNelPoligono(p, v))))
    .filter(c => areaConSegno(c) > 0).sort((a, b) => areaPoligono(b) - areaPoligono(a));
  return resto && areaPoligono(resto) > areaPoligono(contorno) / 10 ? resto : contorno;
}

/** L'ingombro di una parete sulla pianta; con `oltre` si allunga di quei centimetri ai due capi. */
export function ingombroParete(m: Pick<Muro, "p1" | "p2" | "spessore">, oltre = 0): Punto[] {
  const l = distanza(m.p1, m.p2) || 1, u = { x: (m.p2.x - m.p1.x) / l, y: (m.p2.y - m.p1.y) / l };
  const punto = (p: Punto, lungo: number, lato: number) => ({ x: p.x + u.x * lungo - u.y * lato, y: p.y + u.y * lungo + u.x * lato }), h = m.spessore / 2;
  return [punto(m.p1, -oltre, -h), punto(m.p2, oltre, -h), punto(m.p2, oltre, h), punto(m.p1, -oltre, h)];
}

/**
 * Chi vive in ogni faccia dopo la modifica.
 *   - Tagliata da una parete, una stanza resta nel pezzo più grande, anche quando quel pezzo non è chiuso da pareti.
 *   - Due stanze senza una parete in mezzo (prima della modifica, o oggi) convivono, anche se il loro spazio era ancora aperto. Due che una parete divideva no: tolta
 *     quella resta la più grande (o quella che ha un nome vero), a meno che l'altra parte della casa non le salvi tutte e due (parete demolita qui e rifatta là).
 *   - Le stanze `assenti` (oggi ci sono, nel progetto un'altra si è presa il loro posto) tornano quando il posto si libera.
 */
export function abitanti({ facce, faccePrima, facceOggi = [] }: SpaziChiusi, vive: readonly Residente[], assenti: readonly Residente[] = []): Residente[][] {
  const aree = facce.map(areaPoligono), tutte = facce.map((_, f) => f);
  const quanto = (contorno?: Punto[]) => facce.map(f => contorno ? areaComune(contorno, f) : 0);
  const stanze = vive.map(s => {
    const area = areaPoligono(s.prima), oggi = quanto(s.oggi), ritocco = quanto(s.ritocco?.a);
    // Una striscia rimasta di qua dal muro spostato non è la stanza.
    const comune = quanto(s.prima).map((c, f) => Math.max(c, ritocco[f])).map((c, f) => c < Math.min(area, aree[f]) / 4 ? 0 : c);
    const oggiIn = spazioDi(s.oggi, facceOggi), eraIn = spazioDi(s.prima, faccePrima);
    // Disegnata adesso: se riempie una faccia è chiusa da pareti sue, altrimenti è un'altra zona dello spazio in cui sta.
    const tutta = s.nuova ? facce.findIndex((_, f) => comune[f] >= aree[f] * 0.9 && comune[f] >= area / 2) : -1;
    const spazio = tutta >= 0 ? `sua ${s.id}` : eraIn >= 0 ? `prima ${eraIn}` : oggiIn >= 0 ? `oggi ${oggiIn}` : s.nuova ? `sua ${s.id}` : "aperto";
    return { s, area, oggi, comune, tutta, oggiIn, spazio, aperta: tutta < 0 && restaAperta(s.ritocco?.a ?? s.prima, facce) };
  });
  type Stanza = typeof stanze[number];
  for (const a of stanze) for (const b of stanze) if (a.oggiIn >= 0 && a.oggiIn === b.oggiIn && a.spazio !== b.spazio) {
    const da = b.spazio;
    for (const x of stanze) if (x.spazio === da) x.spazio = a.spazio;
  }
  const migliore = (x: Stanza, fra: readonly number[]) => fra.reduce((m, f) =>
    x.comune[f] > 0 && (m < 0 || x.comune[f] + x.oggi[f] > x.comune[m] + x.oggi[m] + 1e-6) ? f : m, -1);

  // Lo spazio appena chiuso da chi disegna è della sua stanza: le altre ci vanno solo se non hanno altro posto.
  const rivendicate = new Map(stanze.filter(x => x.tutta >= 0).map(x => [x.tutta, x.spazio]));
  const ammesse = stanze.map(x => {
    if (x.aperta) return [];
    if (x.tutta >= 0) return rivendicate.get(x.tutta) === x.spazio ? [x.tutta] : [];
    const libere = tutte.filter(f => !rivendicate.has(f) || rivendicate.get(f) === x.spazio);
    const casa = migliore(x, libere);
    if (casa < 0) return [migliore(x, tutte)].filter(f => f >= 0);
    // Un altro posto va bene se ci resta una buona parte della stanza: non si manda il soggiorno in un ritaglio per salvarne un'altra.
    return libere.filter(f => f === casa || x.comune[f] >= x.area / 3);
  });

  // Si guardano tutte insieme: decidendo una faccia alla volta, spostando un tramezzo i nomi si scambiavano di posto.
  const inGara = tutte.map(f => [...new Set(stanze.filter((_, i) => ammesse[i].includes(f)).map(x => x.spazio))]);
  const contese = tutte.filter(f => inGara[f].length > 1);
  const vince = inGara.map(s => s[0]);
  const disponi = () => {
    const casa = stanze.map((x, i) => migliore(x, ammesse[i].filter(f => vince[f] === x.spazio)));
    const somma = (che: (x: Stanza, f: number) => number) => casa.reduce((t, f, i) => f < 0 ? t : t + che(stanze[i], f), 0);
    return { casa, punti: [somma(x => x.s.provvisoria ? 0 : 1), somma(() => 1), somma(x => x.area), somma((x, f) => x.comune[f] + x.oggi[f])] };
  };
  let esito = disponi();
  const prova = () => {
    const nuovo = disponi(), i = nuovo.punti.findIndex((p, k) => Math.abs(p - esito.punti[k]) > 1e-6);
    if (i < 0 || nuovo.punti[i] < esito.punti[i]) return false;
    esito = nuovo;
    return true;
  };
  if (contese.reduce((n, f) => n * inGara[f].length, 1) <= 2000) {
    const combina = (i: number) => {
      if (i === contese.length) { prova(); return; }
      const f = contese[i], iniziale = vince[f];
      for (const s of inGara[f]) { vince[f] = s; combina(i + 1); }
      vince[f] = iniziale;
    };
    combina(0);
  } else {
    for (let giro = 0, cambiato = true; cambiato && giro < 10; giro++) {
      cambiato = false;
      for (const f of contese) for (const s of inGara[f]) {
        const prima = vince[f];
        if (s === prima) continue;
        vince[f] = s;
        if (prova()) cambiato = true; else vince[f] = prima;
      }
    }
  }
  const dentro = tutte.map(f => vive.filter((_, i) => esito.casa[i] === f));

  for (const b of [...assenti].sort((x, y) => areaPoligono(y.prima) - areaPoligono(x.prima))) {
    const comune = quanto(b.prima), area = areaPoligono(b.prima), f = spazioDi(b.prima, facce);
    if (f < 0 || comune[f] < area / 2) continue;
    const copre = (r: Residente) => areaComune(r.prima, b.prima) >= area / 2;
    const padroni = dentro[f].filter(copre), altri = dentro[f].filter(r => !copre(r)), oggiIn = spazioDi(b.prima, facceOggi);
    if (altri.some(r => oggiIn < 0 || spazioDi(r.oggi, facceOggi) !== oggiIn)) continue;
    if (comune[f] < (aree[f] - altri.reduce((t, r) => t + areaComune(r.prima, facce[f]), 0)) / 2) continue;
    // Chi si era preso il suo posto deve averne un altro, con una buona parte del pavimento che ha oggi.
    const traslochi = padroni.map(r => {
      const oggi = quanto(r.oggi), g = tutte.reduce((m, x) => x !== f && !dentro[x].length && oggi[x] > (m < 0 ? 0 : oggi[m]) ? x : m, -1);
      return g >= 0 && oggi[g] >= areaPoligono(r.oggi!) / 3 ? g : -1;
    });
    if (traslochi.includes(-1) || new Set(traslochi).size < traslochi.length) continue;
    padroni.forEach((r, i) => { dentro[f] = dentro[f].filter(x => x !== r); dentro[traslochi[i]].push(r); });
    dentro[f].push(b);
  }
  return dentro;
}

interface Cella { poligono: Punto[]; centro: Punto; area: number; di?: string; presa?: boolean; parete?: Muro }

/** Distanza di un punto da una cella, zero se è dentro. */
const distanzaDallaCella = (p: Punto, c: Punto[]) => puntoNelPoligono(p, c) ? 0
  : Math.min(...c.map((a, i) => distanzaPuntoSegmento(p, a, c[(i + 1) % c.length])));

/** Due quote sulla stessa verticale più vicine di così sono lo stesso punto. */
const VICINO = 1e-4;
/** I contorni di un gruppo di celle di `ritagliaRegioniFinitura`, in verso antiorario quelli esterni e orario i buchi. */
function contorniDelleCelle(celle: readonly Punto[][]): Punto[][] {
  // Le celle sono trapezi fra due verticali. Su ogni verticale le quote quasi uguali diventano un nodo solo: così ogni lato o si
  // annulla con quello della cella accanto o resta, e i giri si chiudono sempre, anche dove due pareti quasi combaciano.
  const quote = new Map<number, number[]>();
  for (const c of celle) for (const p of c) {
    const ys = quote.get(p.x);
    if (ys) ys.push(p.y); else quote.set(p.x, [p.y]);
  }
  const nodi: Punto[] = [], colonne = new Map<number, { primo: number; ys: number[] }>();
  for (const [x, tutte] of quote) {
    tutte.sort((a, b) => a - b);
    const ys = tutte.filter((y, i) => !i || y - tutte[i - 1] > VICINO);
    colonne.set(x, { primo: nodi.length, ys });
    for (const y of ys) nodi.push({ x, y });
  }
  const nodo = (p: Punto) => {
    const { primo, ys } = colonne.get(p.x)!;
    let i = ys.length - 1;
    while (i > 0 && ys[i] > p.y) i--;
    return primo + i;
  };
  // Quante volte si percorre ogni lato, col segno: andata e ritorno si annullano.
  const lati = new Map<string, { a: number; b: number; volte: number }>();
  const percorri = (a: number, b: number) => {
    const [da, al, segno] = a < b ? [a, b, 1] : [b, a, -1], chiave = `${da}-${al}`, lato = lati.get(chiave);
    if (lato) lato.volte += segno; else lati.set(chiave, { a: da, b: al, volte: segno });
  };
  for (const c of celle) {
    const giro = (areaConSegno(c) < 0 ? [...c].reverse() : c).map(nodo);
    giro.forEach((a, i) => {
      const b = giro[(i + 1) % giro.length];
      if (a === b) return;
      if (nodi[a].x !== nodi[b].x) { percorri(a, b); return; }
      // Un lato verticale si spezza dove incontra le celle accanto.
      for (let k = a, passo = a < b ? 1 : -1; k !== b; k += passo) percorri(k, k + passo);
    });
  }
  const daNodo = new Map<number, number[]>();
  for (const { a, b, volte } of lati.values()) for (let k = 0; k < Math.abs(volte); k++) {
    const [da, al] = volte > 0 ? [a, b] : [b, a];
    daNodo.set(da, [...(daNodo.get(da) ?? []), al]);
  }
  const anelli: Punto[][] = [];
  for (const inizio of [...daNodo.keys()]) while (daNodo.get(inizio)?.length) {
    const giro = [inizio];
    let da = inizio, a = daNodo.get(inizio)!.pop()!;
    while (a !== inizio) {
      const uscite = daNodo.get(a);
      if (!uscite?.length) break;
      // Dove due pezzi si toccano in un punto solo si gira a sinistra: restano due contorni semplici.
      const svolta = (b: number) => {
        const v = Math.atan2(nodi[b].y - nodi[a].y, nodi[b].x - nodi[a].x) - Math.atan2(nodi[a].y - nodi[da].y, nodi[a].x - nodi[da].x);
        return Math.atan2(Math.sin(v), Math.cos(v));
      };
      const scelta = uscite.reduce((m, b) => svolta(b) > svolta(m) ? b : m);
      uscite.splice(uscite.indexOf(scelta), 1);
      giro.push(a);
      da = a; a = scelta;
    }
    if (a === inizio && giro.length > 2) anelli.push(senzaPuntiInutili(giro.map(k => nodi[k])));
  }
  return anelli.filter(p => p.length > 2);
}

/** Toglie i vertici allineati e le schegge, e arrotonda al centesimo di centimetro. */
export function senzaPuntiInutili(contorno: Punto[]): Punto[] {
  let punti = contorno;
  for (;;) {
    const i = punti.findIndex((p, k) => {
      if (punti.length <= 3) return false;
      const a = punti[(k + punti.length - 1) % punti.length], b = punti[(k + 1) % punti.length];
      // Allineato con i vicini, oppure la punta di una scheggia che va e torna sulla stessa linea.
      return distanzaPuntoSegmento(p, a, b) <= 0.02 || distanzaPuntoSegmento(b, a, p) <= 0.02 || distanzaPuntoSegmento(a, p, b) <= 0.02;
    });
    if (i < 0) break;
    punti = punti.filter((_, k) => k !== i);
  }
  return punti.map(p => ({ x: Math.round(p.x * 100) / 100 + 0, y: Math.round(p.y * 100) / 100 + 0 }));
}

/** Quante volte il contorno gira intorno al punto; positivo in verso antiorario. */
const giriIntorno = (p: Punto, c: readonly Punto[]) => c.reduce((giri, a, i) => {
  const b = c[(i + 1) % c.length], lato = (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y);
  return a.y <= p.y ? (b.y > p.y && lato > 0 ? giri + 1 : giri) : (b.y <= p.y && lato < 0 ? giri - 1 : giri);
}, 0);

export interface SpazioAbitabile extends ContornoRicostruito {
  /** Due pareti si accavallano e il filo interno si incrociava: il contorno è stato ripulito, il giro sull'asse no. */
  ripulito?: boolean;
}

/**
 * Gli spazi chiusi dalle pareti in cui può stare una stanza. Fra due pareti accostate (una controparete) resta un'intercapedine
 * di pochi centimetri: non è una stanza. Dove due pareti si accavallano il filo interno si rovescia, e quella striscia si toglie.
 */
export function spaziAbitabili(muri: Muro[]): SpazioAbitabile[] {
  return ricostruisciLocali(muri).flatMap((f): SpazioAbitabile[] => {
    const ripulito = contornoIncrociato(f.contorno);
    const contorno = !ripulito ? f.contorno
      : contorniDelleCelle(ritagliaRegioniFinitura([f.contorno], p => giriIntorno(p, f.contorno) > 0))
        .filter(c => areaConSegno(c) > 0).sort((a, b) => areaPoligono(b) - areaPoligono(a))[0];
    if (!contorno) return [];
    const area = areaPoligono(contorno), giro = contorno.reduce((s, p, i) => s + distanza(p, contorno[(i + 1) % contorno.length]), 0);
    return area < 1000 || 2 * area / giro < 20 ? [] : [ripulito ? { ...f, contorno, ripulito } : f];
  });
}

export interface Ripartizione {
  /** Il contorno di ogni stanza. È lo stesso oggetto di prima se per quella stanza non cambia niente. */
  contorni: Map<string, Punto[]>;
  /** Chi ha preso il posto di ogni stanza sparita, nell'ordine di `sparite`. */
  presaDa: (string | undefined)[];
}

/**
 * Divide una faccia fra le stanze che ci vivono. Ognuna tiene il suo pavimento; quello che resta va così:
 *   - `sparite` (una parete demolita ha unito gli spazi): passa intera alla stanza che la tocca di più;
 *   - `altre` (vivono di là, qui ne è rimasto un pezzo) e il pavimento nuovo: alla stanza più vicina, tirando
 *     dritta la linea che le divide;
 *   - quello che una stanza ritoccata lascia: alla vicina, se c'è;
 *   - quello che già prima non era di nessuna stanza (`scoperto`) resta di nessuno;
 *   - una parete che finisce in mezzo allo spazio (`pareti`) sta nella stanza che ha da tutte e due le parti; se ne divide
 *     due non è di nessuna.
 * Null se una stanza resterebbe senza pavimento.
 */
export function ripartisci(faccia: Punto[], residenti: readonly Residente[],
  o: { sparite?: Punto[][]; altre?: Punto[][]; pareti?: readonly Muro[]; scoperto?: (p: Punto) => boolean } = {}): Ripartizione | null {
  // Dove due contorni si sovrappongono vale la stanza più piccola: una zona disegnata dentro il soggiorno è la zona.
  const inOrdine = [...residenti].sort((a, b) => areaPoligono(a.prima) - areaPoligono(b.prima));
  const { sparite = [], altre = [], scoperto = () => false } = o;
  // Allungata quanto basta a coprire lo spazietto davanti al suo capo, dove finiva contro la parete tolta: se no resta un dente nella stanza.
  const inMezzo = (o.pareti ?? []).filter(m => m.stato !== "da_demolire").map(muro => ({ muro, ingombro: ingombroParete(muro, 15) }))
    .filter(m => areaComune(m.ingombro, faccia) > 100);
  const proprietaria = (p: Punto) => {
    const in_ = (c?: Punto[]) => !!c && puntoNelPoligono(p, c);
    return (inOrdine.find(r => r.ritocco && in_(r.ritocco.a) && !in_(r.ritocco.da))
      ?? inOrdine.find(r => in_(r.prima) && !(r.ritocco && in_(r.ritocco.da) && !in_(r.ritocco.a)))
      ?? inOrdine.find(r => in_(r.oggi)))?.id;
  };
  const r = riquadro(faccia), lungo = Math.hypot(r.x1 - r.x0, r.y1 - r.y0);
  const contorni = [...inOrdine.flatMap(x => [x.prima, x.ritocco?.da, x.ritocco?.a, x.oggi]), ...sparite, ...altre, ...inMezzo.map(m => m.ingombro)]
    .filter((c): c is Punto[] => !!c && siToccano(c, faccia));
  const linee = inOrdine.flatMap(({ prima, ritocco }) => (ritocco?.a ?? prima).flatMap((a, i, c) => {
    const b = c[(i + 1) % c.length], l = distanza(a, b);
    if (l < 0.5 || !puntoNelPoligono({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, faccia)) return [];
    const u = { x: (b.x - a.x) / l * lungo, y: (b.y - a.y) / l * lungo };
    return [[{ x: a.x - u.x, y: a.y - u.y }, { x: b.x + u.x, y: b.y + u.y }]];
  }));
  const celle: Cella[] = ritagliaRegioniFinitura([faccia, ...contorni, ...linee], p => puntoNelPoligono(p, faccia)).map(poligono => {
    const centro = { x: poligono.reduce((s, p) => s + p.x, 0) / poligono.length, y: poligono.reduce((s, p) => s + p.y, 0) / poligono.length };
    const di = proprietaria(centro);
    return { poligono, centro, area: areaPoligono(poligono), di, parete: di ? undefined : inMezzo.find(m => puntoNelPoligono(centro, m.ingombro))?.muro };
  });
  const piuVicina = (p: Punto, fra: readonly Cella[], entro = Infinity) => {
    let id: string | undefined, minima = entro;
    for (const c of fra) {
      const d = distanzaDallaCella(p, c.poligono) - (c.presa ? 0.01 : 0);
      if (d < minima - 1e-9) { minima = d; id = c.di; }
    }
    return id;
  };
  const assegnate = () => celle.filter(c => c.di);

  const presaDa = sparite.map(s => {
    const sue = celle.filter(c => !c.di && puntoNelPoligono(c.centro, s));
    if (!sue.length) return undefined;
    const voti = new Map<string, number>(), intorno = assegnate().filter(c => !c.presa);
    s.forEach((a, i) => {
      const b = s[(i + 1) % s.length], passi = Math.max(1, Math.ceil(distanza(a, b) / 10));
      for (let k = 0; k < passi; k++) {
        const t = (k + 0.5) / passi, id = piuVicina({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, intorno, 100);
        if (id) voti.set(id, (voti.get(id) ?? 0) + distanza(a, b) / passi);
      }
    });
    const id = [...voti].sort((a, b) => b[1] - a[1])[0]?.[0] ?? piuVicina(sue[0].centro, intorno);
    for (const c of sue) { c.di = id; c.presa = true; }
    return id;
  });
  const ferme = assegnate();
  // Una scheggia sotto il centimetro, fra due pareti non proprio parallele, non è pavimento di nessuno: spezzerebbe la stanza in due.
  const scheggia = (c: Cella) => 2 * c.area < c.poligono.reduce((s, p, i) => s + distanza(p, c.poligono[(i + 1) % c.poligono.length]), 0);
  for (const c of celle) {
    if (c.di || c.parete || (scoperto(c.centro) && !scheggia(c) && !altre.some(a => puntoNelPoligono(c.centro, a)))) continue;
    const lascia = inOrdine.find(r => r.ritocco && puntoNelPoligono(c.centro, r.ritocco.da) && !puntoNelPoligono(c.centro, r.ritocco.a))?.id;
    c.di = (lascia && piuVicina(c.centro, ferme.filter(x => x.di !== lascia), 100)) ?? piuVicina(c.centro, ferme);
  }
  const sottoLePareti = celle.filter(c => c.parete).map(c => {
    const { p1, p2, spessore } = c.parete!, l = distanza(p1, p2) || 1, n = { x: -(p2.y - p1.y) / l, y: (p2.x - p1.x) / l };
    const lungoAsse = (c.centro.x - p1.x) * n.x + (c.centro.y - p1.y) * n.y;
    const [a, b] = [1, -1].map(verso => {
      const passo = verso * (spessore / 2 + 1) - lungoAsse, p = { x: c.centro.x + n.x * passo, y: c.centro.y + n.y * passo };
      return celle.find(x => !x.parete && puntoNelPoligono(p, x.poligono))?.di;
    });
    return a && b && a !== b ? undefined : a ?? b;
  });
  celle.filter(c => c.parete).forEach((c, i) => { c.di = sottoLePareti[i]; });

  const di = (id: string) => celle.filter(c => c.di === id);
  const pezzi = (id: string) => contorniDelleCelle(di(id).map(c => c.poligono)).filter(p => areaConSegno(p) > 0).sort((a, b) => areaPoligono(b) - areaPoligono(a));
  // Una stanza è un pezzo solo: il ritaglio rimasto dall'altra parte passa a chi gli sta accanto.
  for (let giro = 0, spostate = true; spostate && giro < 3; giro++) {
    spostate = false;
    for (const { id } of inOrdine) for (const pezzo of pezzi(id).slice(1)) {
      const altri = celle.filter(c => c.di && c.di !== id);
      for (const c of di(id)) if (puntoNelPoligono(c.centro, pezzo)) { c.di = piuVicina(c.centro, altri, 200); spostate = true; }
    }
  }

  const esito = new Map<string, Punto[]>();
  for (const { id, prima } of residenti) {
    const sue = di(id), tolleranza = Math.max(1, prima.reduce((s, a, i) => s + distanza(a, prima[(i + 1) % prima.length]), 0) * 0.02);
    const area = areaPoligono(prima), somma = (l: Cella[]) => l.reduce((s, c) => s + c.area, 0);
    if (Math.abs(somma(sue) - area) <= tolleranza && Math.abs(somma(sue.filter(c => puntoNelPoligono(c.centro, prima))) - area) <= tolleranza) {
      esito.set(id, prima);
      continue;
    }
    const [contorno] = pezzi(id);
    if (!contorno || areaPoligono(contorno) < 100) return null;
    esito.set(id, contorno);
  }
  return { contorni: esito, presaDa };
}
