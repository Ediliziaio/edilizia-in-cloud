/**
 * Spostare le pareti tenendo insieme la casa: chi ci si appoggia si allunga o si accorcia, le stanze seguono.
 *
 * I muri non si toccano sempre punta a punta. Nelle piante lette da una foto un tramezzo arriva a metà di una facciata
 * lunga (a T), oppure si ferma sul suo filo, a mezzo spessore dall'asse. Fino al 22/12/2026 si guardavano solo le punte
 * uguali: correggendo una misura si muoveva il pavimento e la parete restava dov'era.
 */
import { contornoInterno, muroDelLato, type Locale, type Muro, type Pianta, type Punto } from "./adattatore";
import { diff, direzione, dist, limitaPosizione, lunghezzaMuro, proiettaSuMuro, puntoSulMuro, uguali } from "./geometria";

/** «oggi»: si corregge il rilievo e si muove tutto. «progetto»: ciò che c'è oggi sta fermo, si muove solo il nuovo. */
export type AmbitoSpostamento = "oggi" | "progetto";
type StanzaDaCambiare = Pick<Locale, "contorno" | "aperto" | "alFiloInterno"> & { id?: string };

const inVista = (stato: Muro["stato"], ambito: AmbitoSpostamento) => stato !== (ambito === "oggi" ? "nuovo" : "da_demolire");
const siMuove = (m: Muro, ambito: AmbitoSpostamento) => !m.bloccato && (ambito === "oggi" || m.stato === "nuovo");
const scalare = (a: Punto, b: Punto) => a.x * b.x + a.y * b.y;
const vettore = (a: Punto, b: Punto) => a.x * b.y - a.y * b.x;

/** Un punto visto da un muro: quanto è avanti lungo il muro, e quanto dista dal suo asse. */
function rispettoA(p: Punto, m: Pick<Muro, "p1" | "p2">) {
  const u = direzione(m), d = diff(p, m.p1);
  return { t: scalare(d, u), n: Math.abs(vettore(d, u)) };
}

/** La punta di `m` tocca `altro`: ci arriva contro, sull'asse o sul filo. */
function tocca(punta: Punto, m: Muro, altro: Muro): boolean {
  const { t, n } = rispettoA(punta, altro), oltre = m.spessore / 2 + 1;
  return n <= altro.spessore / 2 + 1 && t >= -oltre && t <= lunghezzaMuro(altro) + oltre;
}

/** Di quanto un muro vale oltre la sua punta: fino all'asse del muro contro cui si ferma. */
function gioco(muri: readonly Muro[], m: Muro, punta: Punto): number {
  let massimo = 0.5;
  for (const altro of muri) if (altro !== m && Math.abs(vettore(direzione(altro), direzione(m))) > 0.02 && tocca(punta, m, altro)) {
    massimo = Math.max(massimo, altro.spessore / 2 + 1);
  }
  return massimo;
}

/**
 * Di quanto si muove chi arriva con direzione `verso` su una parete spostata di `delta`: avanti lungo sé stesso, così
 * nessun muro si storce anche se la parete è di sbieco. Null se le corre quasi parallelo.
 */
function scorre(verso: Punto, parete: Muro, delta: Punto): Punto | null {
  const u = direzione(parete), normale = { x: -u.y, y: u.x }, k = scalare(verso, normale);
  if (Math.abs(k) > 0.995 && Math.abs(vettore(verso, delta)) <= 0.1 * Math.hypot(delta.x, delta.y)) return delta;
  if (Math.abs(k) < 0.35) return null;
  const passo = scalare(delta, normale) / k;
  return { x: verso.x * passo, y: verso.y * passo };
}

/**
 * Le pareti e quelle che le continuano dritte: una facciata fatta di più pezzi si sposta tutta insieme, invece di
 * storcersi dove finisce un pezzo.
 */
function inFila(pianta: Pianta, partenza: readonly Muro[], ambito: AmbitoSpostamento): Muro[] {
  const fila = [...partenza];
  for (let i = 0; i < fila.length; i++) {
    const corrente = fila[i];
    for (const m of pianta.muri) {
      if (fila.includes(m) || (ambito === "progetto" && m.stato !== "nuovo")) continue;
      if (rispettoA(m.p1, corrente).n >= 0.5 || rispettoA(m.p2, corrente).n >= 0.5) continue;
      const tocca = [m.p1, m.p2].some((p) => [corrente.p1, corrente.p2].some((q) =>
        uguali(p, q) || dist(p, q) <= Math.min(gioco(pianta.muri, m, p), gioco(pianta.muri, corrente, q)) * 2));
      if (tocca) fila.push(m);
    }
  }
  return fila;
}

/**
 * Le pareti in fila che si spostano insieme a `pareti`. Null se non si può: una è bloccata, nel progetto è un muro di oggi,
 * oppure ci finisce contro una parete bloccata, che dovrebbe allungarsi o accorciarsi con lei.
 */
function mobili(pianta: Pianta, pareti: readonly Muro[], ambito: AmbitoSpostamento): Muro[] | null {
  const fila = inFila(pianta, pareti, ambito);
  if (!fila.every((m) => siMuove(m, ambito))) return null;
  const appesa = (m: Muro) => m.bloccato && (ambito === "oggi" || m.stato === "nuovo") && [m.p1, m.p2].some((p) => fila.some((f) => tocca(p, m, f)));
  return pianta.muri.some(appesa) ? null : fila;
}

/** Sposta le pareti in fila con `pareti`, o null se non si può. `vertici` sono quelli di una stanza che si muovono anche dove non c'è una parete. */
function trasla(pianta: Pianta, pareti: readonly Muro[], delta: Punto, ambito: AmbitoSpostamento, vertici: readonly Punto[] = []): Pianta | null {
  const mosse = mobili(pianta, pareti, ambito);
  if (!mosse) return null;
  const somma = (p: Punto, d: Punto): Punto => ({ x: p.x + d.x, y: p.y + d.y });
  const obliquo = (verso: Punto, m: Muro) => Math.abs(vettore(verso, direzione(m)));
  // La punta di una parete che si muove scorre lungo il muro contro cui si ferma, il più dritto.
  const passoPunta = (m: Muro, p: Punto) => {
    const contro = pianta.muri.filter((n) => !mosse.includes(n) && tocca(p, m, n)).map(direzione);
    const verso = contro.sort((x, y) => obliquo(y, m) - obliquo(x, m))[0];
    return (verso && scorre(verso, m, delta)) ?? delta;
  };
  const fasce = mosse.map((m) => ({
    m, da: -gioco(pianta.muri, m, m.p1), a: lunghezzaMuro(m) + gioco(pianta.muri, m, m.p2), d1: passoPunta(m, m.p1), d2: passoPunta(m, m.p2),
  }));
  /** Di quanto si muove un punto appoggiato alle pareti spostate; null se non le tocca. */
  const passo = (p: Punto, versi: readonly Punto[], sta: (n: number, m: Muro) => boolean): Punto | null => {
    for (const { m, da, a, d1, d2 } of fasce) {
      const { t, n } = rispettoA(p, m);
      if (t < da || t > a || !sta(n, m)) continue;
      if (uguali(p, m.p1)) return d1;
      if (uguali(p, m.p2)) return d2;
      // Un vertice a metà di un lato dritto, o un muro accostato e parallelo, va con la parete.
      const verso = versi.filter((v) => obliquo(v, m) > 0.02).sort((x, y) => obliquo(y, m) - obliquo(x, m))[0];
      return verso ? scorre(verso, m, delta) : delta;
    }
    return null;
  };
  /** Chi arriva anche contro un muro che non si muove non si accorcia: di là serve ancora. */
  const serveAncora = (m: Muro, p: Punto, d: Punto) => scalare(d, diff(p, p === m.p1 ? m.p2 : m.p1)) < 0 && pianta.muri.some((n) =>
    n !== m && !mosse.includes(n) && obliquo(direzione(n), m) > 0.02 && tocca(p, m, n)
    && [n.p1, n.p2].every((q) => !passo(q, [direzione(n)], (x, w) => x <= w.spessore / 2 + 1)));
  const muri = pianta.muri.filter((m) => inVista(m.stato, ambito));
  /** Il lato p→q di una stanza non segue di preciso nessun muro: va con la parete che ha addosso, e `p` scorre lungo l'altro lato. */
  const accanto = (l: Locale, p: Punto, q: Punto, altro: Punto): Punto | null => {
    const parete = pareteAccanto(muri, p, q);
    if (!parete || !mosse.includes(parete) || paretiLungo(muri, l, p, q).length) return null;
    return (dist(p, altro) > 1 && scorre(direzione({ p1: p, p2: altro }), parete, delta)) || delta;
  };
  /**
   * La stanza sta oltre la punta della parete e la sfiora solo con un angolo: nessun suo lato le corre accanto. È il confine
   * fra due stanze senza parete in mezzo, che continua dritto quella sotto: se si sposta lei, lui resta dov'è.
   */
  const oltreLaPunta = (p: Punto, vicini: readonly Punto[], sta: (n: number, m: Muro) => boolean): boolean => {
    const versi = vicini.filter((q) => dist(p, q) > 1).map((q) => direzione({ p1: p, p2: q }));
    if (versi.length < 2 || scalare(versi[0], versi[1]) < -0.99) return false;
    const toccate = fasce.filter(({ m, da, a }) => { const { t, n } = rispettoA(p, m); return t >= da && t <= a && sta(n, m); });
    return toccate.length > 0 && toccate.every(({ m, da, a }) => {
      const { t } = rispettoA(p, m), lunga = lunghezzaMuro(m), u = direzione(m), versoIlCorpo = t < lunga / 2 ? 1 : -1;
      const inPunta = versoIlCorpo > 0 ? t <= -da : t >= 2 * lunga - a;
      return inPunta && versi.every((v) => Math.abs(vettore(v, u)) > 0.1 || scalare(v, u) * versoIlCorpo < 0);
    });
  };
  /** L'angolo cade più in là della punta della parete, ma il lato p→q le corre addosso: `p` va con lei, scorrendo lungo l'altro lato. */
  const oltreMaAddosso = (l: Locale, p: Punto, q: Punto, altro: Punto): Punto | null => {
    const parete = paretiLungo(mosse, l, p, q)[0];
    if (!parete || dist(p, altro) <= 1 || paretiLungo(muri.filter((m) => !mosse.includes(m)), l, p, q).length) return null;
    const u = direzione(parete), normale = { x: -u.y, y: u.x }, verso = direzione({ p1: p, p2: altro }), k = scalare(verso, normale);
    if (Math.abs(k) < 0.1) return null;
    const corsa = scalare(delta, normale) / k;
    return { x: verso.x * corsa, y: verso.y * corsa };
  };
  /** Il lato in fondo dove non c'è una parete: si sposta parallelo, e i suoi due capi scorrono lungo i lati che ci arrivano. */
  const scoperto = (p: Punto, vicini: readonly Punto[]): Punto | null => {
    if (!vertici.includes(p)) return null;
    const fuori = vicini.find((q) => !vertici.includes(q)), inFondo = { p1: vertici[0], p2: vertici[vertici.length - 1] };
    if (!fuori || dist(p, fuori) <= 1 || dist(inFondo.p1, inFondo.p2) <= 1) return delta;
    const u = direzione(inFondo), normale = { x: -u.y, y: u.x }, verso = direzione({ p1: p, p2: fuori }), k = scalare(verso, normale);
    if (Math.abs(k) < 0.35) return delta;
    const corsa = scalare(delta, normale) / k;
    return { x: verso.x * corsa, y: verso.y * corsa };
  };
  const nuova: Pianta = {
    ...pianta,
    muri: pianta.muri.map((m) => {
      const mia = fasce.find((f) => f.m === m);
      if (mia) return { ...m, p1: somma(m.p1, mia.d1), p2: somma(m.p2, mia.d2) };
      if (ambito === "progetto" && m.stato !== "nuovo") return m;
      const u = direzione(m);
      const segui = (p: Punto) => {
        const d = passo(p, [u], (n, w) => n <= w.spessore / 2 + 1);
        return !d || serveAncora(m, p, d) ? p : somma(p, d);
      };
      const p1 = segui(m.p1), p2 = segui(m.p2);
      return p1 === m.p1 && p2 === m.p2 ? m : { ...m, p1, p2 };
    }),
    locali: pianta.locali.map((l) => {
      if (ambito === "progetto" && l.stato !== "nuovo") return l;
      const n = l.contorno.length;
      const contorno = l.contorno.map((p, i) => {
        const [prima, dopo] = [l.contorno[(i - 1 + n) % n], l.contorno[(i + 1) % n]];
        const versi = [prima, dopo].filter((q) => dist(p, q) > 1).map((q) => direzione({ p1: p, p2: q }));
        const sta = (x: number, w: Muro) => x <= 1 || !!(l.alFiloInterno || l.aperto) && Math.abs(x - w.spessore / 2) <= 1.5;
        if (!vertici.includes(p) && oltreLaPunta(p, [prima, dopo], sta)) return p;
        const d = passo(p, versi, sta) ?? oltreMaAddosso(l, p, dopo, prima) ?? oltreMaAddosso(l, p, prima, dopo)
          ?? accanto(l, p, dopo, prima) ?? accanto(l, p, prima, dopo) ?? scoperto(p, [prima, dopo]);
        return d ? somma(p, d) : p;
      });
      return contorno.every((p, i) => p === l.contorno[i]) ? l : { ...l, contorno };
    }),
  };
  return riposizionaAperture(pianta, nuova);
}

/**
 * Sposta una parete intera, con quelle che la continuano dritte. Si portano dietro le pareti che ci arrivano (all'angolo
 * o a T), che si allungano o si accorciano, e gli angoli delle stanze. Una parete nuova non trascina mai i muri di oggi.
 */
export function spostaParete(pianta: Pianta, id: string, delta: Punto): Pianta {
  const muro = pianta.muri.find((m) => m.id === id);
  if (!muro || (delta.x === 0 && delta.y === 0)) return pianta;
  return trasla(pianta, [muro], delta, muro.stato === "nuovo" ? "progetto" : "oggi") ?? pianta;
}

/** Trascina un angolo (la punta di una o più pareti) in un punto nuovo. Nel progetto ciò che c'è oggi resta fermo. */
export function spostaAngolo(pianta: Pianta, da: Punto, a: Punto, ambito: AmbitoSpostamento = "oggi"): Pianta {
  if (uguali(da, a, 0.01)) return pianta;
  const muovi = (p: Punto) => uguali(p, da) ? { x: p.x + a.x - da.x, y: p.y + a.y - da.y } : p;
  return riposizionaAperture(pianta, {
    ...pianta,
    muri: pianta.muri.map((m) => {
      if (!siMuove(m, ambito)) return m;
      const p1 = muovi(m.p1), p2 = muovi(m.p2);
      return p1 === m.p1 && p2 === m.p2 ? m : { ...m, p1, p2 };
    }),
    locali: pianta.locali.map((l) => {
      if (ambito === "progetto" && l.stato !== "nuovo") return l;
      const contorno = l.contorno.map(muovi);
      return contorno.every((p, i) => p === l.contorno[i]) ? l : { ...l, contorno };
    }),
  });
}

/** In quell'angolo c'è una parete bloccata? */
export const angoloBloccato = (pianta: Pianta, punto: Punto, ambito: AmbitoSpostamento) =>
  pianta.muri.some((m) => m.bloccato && (ambito === "oggi" || m.stato === "nuovo") && (uguali(m.p1, punto) || uguali(m.p2, punto)));

/**
 * «Questa parete è lunga 4,20»: si allunga dalla parte della fine. Se lì c'è l'angolo di una stanza, si sposta la parete
 * di traverso. Invariata se è bloccata, o se lo è una parete in quell'angolo.
 */
export function allungaParete(pianta: Pianta, id: string, lunghezza: number): Pianta {
  const muro = pianta.muri.find((m) => m.id === id);
  if (!muro || muro.bloccato || lunghezza < 5) return pianta;
  const ambito = muro.stato === "nuovo" ? "progetto" : "oggi";
  const u = direzione(muro), delta = lunghezza - lunghezzaMuro(muro);
  if (Math.abs(delta) < 0.05) return pianta;
  const spostamento = { x: u.x * delta, y: u.y * delta };
  const traverso = pianta.muri.find((m) => (uguali(m.p1, muro.p2) || uguali(m.p2, muro.p2)) && siMuove(m, ambito) && Math.abs(scalare(u, direzione(m))) < 0.2);
  const conTraverso = traverso && trasla(pianta, [traverso], spostamento, ambito);
  if (conTraverso) return conTraverso;
  return angoloBloccato(pianta, muro.p2, ambito) ? pianta : spostaAngolo(pianta, muro.p2, { x: muro.p2.x + spostamento.x, y: muro.p2.y + spostamento.y }, ambito);
}

/** Le pareti che corrono lungo il tratto p→q di una stanza, sull'asse o sul filo. */
function paretiLungo(muri: readonly Muro[], stanza: StanzaDaCambiare, p: Punto, q: Punto): Muro[] {
  const lungo = dist(p, q);
  if (lungo < 1) return [];
  const lato = { p1: p, p2: q }, v = direzione(lato), alFilo = !!(stanza.alFiloInterno || stanza.aperto);
  return muri.filter((m) => {
    if (Math.abs(vettore(v, direzione(m))) > 0.01) return false;
    const x = rispettoA(m.p1, lato), y = rispettoA(m.p2, lato);
    if (!(alFilo ? Math.abs(x.n - m.spessore / 2) <= 1.5 || !!stanza.aperto && x.n <= 1 : x.n <= 1)) return false;
    return Math.min(lungo, Math.max(x.t, y.t)) - Math.max(0, Math.min(x.t, y.t)) > 1;
  });
}

/**
 * Dove due muri non si chiudono di preciso il pavimento taglia l'angolo e non segue nessuna parete: vale quella quasi
 * parallela che gli sta addosso.
 */
function pareteAccanto(muri: readonly Muro[], p: Punto, q: Punto): Muro | undefined {
  const lungo = dist(p, q), lato = { p1: p, p2: q };
  if (lungo < 1) return undefined;
  const scarto = (m: Muro) => rispettoA({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, m).n - m.spessore / 2;
  return muri.filter((m) => {
    if (Math.abs(vettore(direzione(lato), direzione(m))) > 0.08 || scarto(m) > 15) return false;
    const x = rispettoA(m.p1, lato).t, y = rispettoA(m.p2, lato).t;
    return Math.min(lungo, Math.max(x, y)) - Math.max(0, Math.min(x, y)) > lungo / 2;
  }).sort((a, b) => Math.abs(scarto(a)) - Math.abs(scarto(b)))[0];
}

/** L'angolo cade a metà della parete, dove ci arriva un tramezzo a T: lì non c'è una punta da spostare. */
function aMeta(pianta: Pianta, pareti: readonly Muro[], angolo: Punto, ambito: AmbitoSpostamento): boolean {
  if (!pareti.length) return false;
  const v = direzione(pareti[0]);
  const punte = inFila(pianta, pareti, ambito).flatMap((m) => [m.p1, m.p2].map((p) => ({ t: scalare(diff(p, angolo), v), aria: gioco(pianta.muri, m, p) + 5 })));
  return punte.some(({ t, aria }) => t < -aria) && punte.some(({ t, aria }) => t > aria);
}

/** La stanza di lavoro, se il contorno è proprio il suo. Una stanza nata da una parete nuova si vede soltanto. */
const diLavoro = (pianta: Pianta, stanza: StanzaDaCambiare) => pianta.locali.find((l) => l.contorno === stanza.contorno);

interface Capo {
  /** L'angolo in fondo al lato. */
  angolo: Punto;
  /** L'altro angolo della parete in fondo. */
  altro: Punto;
  /** I vertici della stanza sul lato in fondo, dall'angolo all'altro. */
  vertici: Punto[];
  verso: 1 | -1;
  /** La parete in fondo si sposta intera. Se è di sbieco e finisce lì si muove solo l'angolo: i due lati che ci arrivano sono misure diverse. */
  dritta: boolean;
  pareti: Muro[];
}

/** I capi di un lato che si possono muovere. */
function capiCheSiMuovono(pianta: Pianta, stanza: StanzaDaCambiare, lato: number, ambito: AmbitoSpostamento): Capo[] {
  const c = stanza.contorno, n = c.length, a = c[lato], b = c[(lato + 1) % n];
  if (n < 3 || !a || dist(a, b) < 1) return [];
  const u = direzione({ p1: a, p2: b }), muri = pianta.muri.filter((m) => inVista(m.stato, ambito));
  const mia = diLavoro(pianta, stanza), contornoMio = !!mia && (ambito === "oggi" || mia.stato === "nuovo");
  // Il lato in fondo arriva dove la stanza gira davvero: un vertice a metà, dove si innestava una parete, non lo spezza.
  const inFondo = (primo: number, verso: 1 | -1) => {
    const giro = Array.from({ length: n - 1 }, (_, k) => c[(primo + verso * k + n * n) % n]);
    let fine = 1;
    while (fine < n - 2 && dist(giro[0], giro[fine]) >= 1 && rispettoA(giro[fine + 1], { p1: giro[0], p2: giro[fine] }).n < 0.5
      && dist(giro[0], giro[fine + 1]) > dist(giro[0], giro[fine])) fine++;
    return { angolo: giro[0], altro: giro[fine], oltre: giro[fine + 1] ?? giro[fine], verso, vertici: giro.slice(0, fine + 1) };
  };
  return [inFondo((lato + 1) % n, 1), inFondo(lato, -1)].flatMap(({ angolo, altro, oltre, verso, vertici }) => {
    const v = direzione({ p1: angolo, p2: altro }), k = Math.abs(scalare(u, v));
    // Di sbieco può essere il lato che si misura: allora la parete in fondo è a squadra dall'altra parte, e si sposta intera.
    const dritta = dist(angolo, altro) >= 1 && (k < 0.035 || (k < 0.7 && dist(altro, oltre) >= 1 && Math.abs(scalare(v, direzione({ p1: altro, p2: oltre }))) < 0.035));
    const lungo = paretiLungo(muri, stanza, angolo, altro);
    const vicina = !lungo.length && dritta && contornoMio ? pareteAccanto(muri, angolo, altro) : undefined;
    const pareti = vicina ? [vicina] : lungo;
    if (pareti.length ? !mobili(pianta, pareti, ambito) : !contornoMio) return [];
    return dritta || contornoMio ? [{ angolo, altro, vertici, verso, dritta: dritta || aMeta(pianta, pareti, angolo, ambito), pareti }] : [];
  });
}

/** Quanto disturba muovere quella parete: molto se di là c'è un'altra stanza, che si restringe; poco se le altre le stanno accanto. */
function disturbo(pianta: Pianta, stanza: StanzaDaCambiare, { angolo, altro, pareti }: Capo, ambito: AmbitoSpostamento): number {
  const v = direzione({ p1: angolo, p2: altro });
  const parte = (c: readonly Punto[]) => Math.sign(c.reduce((s, p) => s + vettore(v, diff(p, angolo)), 0));
  const vicine = pianta.locali.filter((l) => l.id !== stanza.id && inVista(l.stato, ambito)
    && l.contorno.some((p, i) => paretiLungo(pareti, l, p, l.contorno[(i + 1) % l.contorno.length]).length));
  return vicine.length + (vicine.some((l) => parte(l.contorno) !== parte(stanza.contorno)) ? 100 : 0);
}

/** Questo lato si può riscrivere? Nel progetto solo se in fondo c'è una parete nuova. */
export const latoSiCambia = (pianta: Pianta, stanza: StanzaDaCambiare, lato: number, ambito: AmbitoSpostamento) =>
  capiCheSiMuovono(pianta, stanza, lato, ambito).length > 0;

/**
 * «Questo lato della stanza misura 4,20» (misura interna, da muro a muro): si sposta la parete in fondo al lato.
 * Null se la parete è bloccata, se è di oggi e siamo nel progetto, o se finirebbe contro un altro muro.
 */
export function cambiaLato(pianta: Pianta, stanza: StanzaDaCambiare, lato: number, cm: number, ambito: AmbitoSpostamento): Pianta | null {
  if (cm < 5) return null;
  const misura = (p: Pianta, s: StanzaDaCambiare) => {
    const c = contornoInterno(p, s);
    return dist(c[lato], c[(lato + 1) % c.length]);
  };
  let nuova = pianta, corrente = stanza;
  // Contro una parete di sbieco l'angolo si sposta e cambia l'inclinazione: si aggiusta in due o tre passi.
  for (let giro = 0; giro < 6; giro++) {
    const delta = cm - misura(nuova, corrente);
    if (Math.abs(delta) < 0.05) break;
    const [capo] = capiCheSiMuovono(nuova, corrente, lato, ambito)
      .map((c) => ({ ...c, peso: disturbo(nuova, corrente, c, ambito) })).sort((x, y) => x.peso - y.peso);
    if (!capo) return null;
    const u = direzione({ p1: corrente.contorno[lato], p2: corrente.contorno[(lato + 1) % corrente.contorno.length] });
    const spostamento = { x: u.x * delta * capo.verso, y: u.y * delta * capo.verso };
    const mia = diLavoro(nuova, corrente);
    if (capo.dritta) {
      if (ambito === "progetto" && capo.pareti.length && scavalca(nuova, capo.pareti, spostamento)) return null;
      const mossa = trasla(nuova, capo.pareti, spostamento, ambito, mia ? capo.vertici : []);
      if (!mossa) return null;
      nuova = mossa;
    } else nuova = spostaSpigolo(nuova, corrente, lato, capo, spostamento, ambito);
    const dopo = mia && nuova.locali.find((l) => l.id === mia.id);
    // Una stanza che nasce dalle pareti non ha un contorno suo: la parete si è mossa della misura esatta.
    if (!dopo) break;
    corrente = dopo;
  }
  return nuova;
}

/** L'angolo contro una parete di sbieco: si muovono le punte che ci arrivano, quella della parete lungo il lato e quella dello sbieco. */
function spostaSpigolo(pianta: Pianta, stanza: StanzaDaCambiare, lato: number, { angolo, altro }: Capo, delta: Punto, ambito: AmbitoSpostamento): Pianta {
  const c = stanza.contorno, partenza = angolo === c[lato] ? c[(lato + 1) % c.length] : c[lato], sbieco = { p1: angolo, p2: altro };
  const libere = pianta.muri.filter((m) => inVista(m.stato, ambito) && siMuove(m, ambito));
  const lungo = paretiLungo(libere, stanza, partenza, angolo);
  // Il pavimento può essere un po' scostato dall'asse dello sbieco: conta il muro che lo copre.
  const contro = libere.filter((m) => !lungo.includes(m) && Math.abs(vettore(direzione(sbieco), direzione(m))) <= 0.02
    && [m.p1, m.p2].every((p) => rispettoA(p, sbieco).n <= m.spessore / 2 + 1));
  const alSuoPosto = (m: Muro, p: Punto) => uguali(p, angolo) || ((lungo.includes(m) || contro.includes(m)) && dist(p, angolo) <= gioco(pianta.muri, m, p));
  const siSposta = (m: Muro) => siMuove(m, ambito) && (alSuoPosto(m, m.p1) || alSuoPosto(m, m.p2));
  const corta = scalare(delta, diff(angolo, partenza)) < 0;
  // Se si accorcia, la parete lungo il lato resta com'è quando in quel punto regge anche un muro che sta fermo.
  const regge = (m: Muro, p: Punto) => corta && lungo.includes(m) && pianta.muri.some((n) => n !== m && !siSposta(n)
    && Math.abs(vettore(direzione(n), direzione(m))) > 0.02 && tocca(p, m, n));
  const vicina = (m: Muro, p: Punto) => !uguali(p, angolo) && alSuoPosto(m, p) && !regge(m, p);
  const segui = (m: Muro, p: Punto) => vicina(m, p) ? { x: p.x + delta.x, y: p.y + delta.y } : p;
  const muri = pianta.muri.map((m) => {
    const p1 = segui(m, m.p1), p2 = segui(m, m.p2);
    return p1 === m.p1 && p2 === m.p2 ? m : { ...m, p1, p2 };
  });
  const conLato = muri.every((m, i) => m === pianta.muri[i]) ? pianta : riposizionaAperture(pianta, { ...pianta, muri });
  return spostaAngolo(conLato, angolo, { x: angolo.x + delta.x, y: angolo.y + delta.y }, ambito);
}

/** Nel progetto una parete nuova non passa sopra un altro muro. */
function scavalca(pianta: Pianta, pareti: readonly Muro[], spostamento: Punto): boolean {
  const corsa = Math.hypot(spostamento.x, spostamento.y), u = { x: spostamento.x / corsa, y: spostamento.y / corsa };
  const fila = inFila(pianta, pareti, "progetto");
  const arriva = (p: Punto) => fila.some((m) => {
    const { t, n } = rispettoA(p, m);
    return n <= m.spessore / 2 + 1 && t >= -gioco(pianta.muri, m, m.p1) && t <= lunghezzaMuro(m) + gioco(pianta.muri, m, m.p2);
  });
  return pianta.muri.some((m) => {
    if (m.stato === "da_demolire" || fila.includes(m)) return false;
    const vicino = [m.p1, m.p2].find(arriva);
    if (vicino) {
      const avanti = scalare(diff(vicino === m.p1 ? m.p2 : m.p1, vicino), u);
      return avanti > 0.5 && avanti < corsa + 10;
    }
    return fila.some((f) => attraversa(f, m, u, corsa + (f.spessore + m.spessore) / 2));
  });
}

/** `m` entra nella striscia che `parete` percorre muovendosi di `corsa` lungo `u`? Gli attacchi ai due capi non contano. */
function attraversa(parete: Muro, m: Muro, u: Punto, corsa: number): boolean {
  const l = lunghezzaMuro(parete), v = direzione(parete), den = vettore(u, v);
  if (l < 1 || Math.abs(den) < 1e-6) return false;
  const locale = (p: Punto) => {
    const d = diff(p, parete.p1);
    return { s: vettore(d, v) / den, t: vettore(u, d) / den };
  };
  const p = locale(m.p1), q = locale(m.p2), bordo = Math.min(12, l * 0.3);
  let da = 0, a = 1;
  for (const [inizio, passo, min, max] of [[p.s, q.s - p.s, 0.5, corsa], [p.t, q.t - p.t, bordo, l - bordo]] as const) {
    if (Math.abs(passo) < 1e-9) {
      if (inizio <= min || inizio >= max) return false;
      continue;
    }
    const x = (min - inizio) / passo, y = (max - inizio) / passo;
    da = Math.max(da, Math.min(x, y));
    a = Math.min(a, Math.max(x, y));
    if (da >= a) return false;
  }
  return true;
}

/** Il muro su cui si è scritta la misura: da qui in poi è rilevato. Nel progetto non si conferma un muro di oggi. */
export function muroMisurato(pianta: Pianta, locale: Locale, lato: number, ambito: AmbitoSpostamento): Muro | undefined {
  const muro = muroDelLato(pianta, locale, lato);
  return muro && (ambito === "oggi" || muro.stato === "nuovo") ? muro : undefined;
}

/**
 * Quando una parete si muove, le porte e le finestre restano dov'erano: la loro
 * posizione lungo la parete viene ricalcolata sulla parete nuova.
 */
export function riposizionaAperture(prima: Pianta, dopo: Pianta): Pianta {
  let cambiato = false;
  const aperture = dopo.aperture.map((a) => {
    const vecchio = prima.muri.find((m) => m.id === a.muroId);
    const nuovo = dopo.muri.find((m) => m.id === a.muroId);
    if (!vecchio || !nuovo || vecchio === nuovo) return a;
    const centro = puntoSulMuro(vecchio, a.posizione);
    const t = limitaPosizione(nuovo, a.larghezza, proiettaSuMuro(centro, nuovo).tLibero);
    if (Math.abs(t - a.posizione) < 0.01) return a;
    cambiato = true;
    return { ...a, posizione: t };
  });
  return cambiato ? { ...dopo, aperture } : dopo;
}
