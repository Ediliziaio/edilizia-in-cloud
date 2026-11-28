import { distanza, puntoNelPoligono, segmentiSiIncrociano } from "./geometria.ts";
import { attraversamentiImpianto, type AttraversamentoImpianto } from "./impianti.ts";
import type { Punto, StatoPianta } from "./modello.ts";
import { fasceRadianti, zoneRadianti } from "./pavimentoRadiante.ts";

export const COLORI_CIRCUITO = { mandata: "#b94014", ritorno: "#135bb4" } as const;
const SCARTO_BARRE_CM = 12;
const MASSIMO_CIRCUITI_PER_LOCALE = 32;

export interface CircuitoRadiante {
  localeId: string;
  localeNome: string;
  numero: number;
  mandata: Punto[];
  ritorno: Punto[];
  serpentina: Punto[];
  mandataM: number;
  ritornoM: number;
  tuboAttivoM: number;
  totaleM: number;
  superaObiettivo: boolean;
  attraversamenti: AttraversamentoImpianto[];
}

export function nomeCircuito(c: Pick<CircuitoRadiante, "localeNome" | "numero">) {
  return `${c.localeNome} · circuito ${c.numero}`;
}

/** Usa lo sviluppo del circuito per le zone tracciate e la stima per le altre. */
export function metriPosaZonaRadiante(stimaM: number, circuiti: readonly CircuitoRadiante[]) {
  return circuiti.length ? circuiti.reduce((totale, c) => totale + c.totaleM, 0) : stimaM;
}

export function quoteCollettoreRadiante(quotaCm: number) {
  return { mandata: quotaCm, ritorno: quotaCm - SCARTO_BARRE_CM };
}

const metriAlCentimetro = (m: number) => Math.round(m * 100 + 1e-9) / 100;

const sviluppoCm = (punti: Punto[]) => punti.slice(1).reduce((totale, p, i) => totale + distanza(punti[i], p), 0);

/** Unisce le fasce solo dove il raccordo resta interno al poligono. */
function serpentine(contorno: Punto[], passoCm: number, ostacoli: Punto[][]): Punto[][] {
  const tracce: Punto[][] = [];
  const bordi = [contorno, ...ostacoli];
  const altezza = Math.max(...contorno.map(p => p.y)) - Math.min(...contorno.map(p => p.y));
  const distanzaFasce = Math.max(passoCm, altezza / 36);
  const raccordoLibero = (a: Punto, b: Punto) => {
    const centro = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    return puntoNelPoligono(centro, contorno) && !ostacoli.some(o => puntoNelPoligono(centro, o)) &&
      !bordi.some(poligono => poligono.some((p, i) => segmentiSiIncrociano(a, b, p, poligono[(i + 1) % poligono.length])));
  };
  for (const [sinistra, destra] of fasceRadianti(contorno, passoCm, ostacoli)) {
    // Ai lati di un mobile possono proseguire due serpentine distinte sulla fascia successiva.
    let vicina: Punto[] | undefined;
    let ingresso = sinistra, uscita = destra, minimo = Infinity;
    for (const traccia of tracce) {
      const estremo = traccia[traccia.length - 1];
      const delta = sinistra.y - estremo.y;
      if (delta <= 0 || delta > distanzaFasce + .01) continue;
      for (const [da, a] of [[sinistra, destra], [destra, sinistra]]) {
        const lunghezza = distanza(estremo, da);
        if (lunghezza >= minimo || !raccordoLibero(estremo, da)) continue;
        vicina = traccia;
        minimo = lunghezza;
        ingresso = da;
        uscita = a;
      }
    }
    if (vicina) vicina.push(ingresso, uscita);
    else tracce.push([ingresso, uscita]);
  }
  if (!ostacoli.length || tracce.length <= 1) return tracce;
  // Richiude le diramazioni attorno agli arredi evitando un circuito separato per ogni nicchia.
  const vertici = bordi.flat();
  const ascisse = [...new Set(vertici.flatMap(p => [p.x - 4, p.x + 4]))];
  const ordinate = [...new Set(vertici.flatMap(p => [p.y - 4, p.y + 4]))];
  function raccorda(a: Punto, b: Punto): Punto[] | undefined {
    const candidati = [[a, b], [a, { x: a.x, y: b.y }, b], [a, { x: b.x, y: a.y }, b],
      ...ascisse.map(x => [a, { x, y: a.y }, { x, y: b.y }, b]),
      ...ordinate.map(y => [a, { x: a.x, y }, { x: b.x, y }, b])];
    return candidati.sort((p, q) => sviluppoCm(p) - sviluppoCm(q))
      .find(punti => punti.slice(1).every((p, i) => puntoNelPoligono(p, contorno) && raccordoLibero(punti[i], p)));
  }
  for (let i = 0; i < tracce.length; i++) {
    const attuale = tracce[i];
    const giunti = tracce.slice(i + 1).flatMap((p, j) => [false, true].flatMap(inverti => [false, true].map(capovolgi => {
      const a = inverti ? attuale[0] : attuale[attuale.length - 1], b = capovolgi ? p[p.length - 1] : p[0];
      return { a, b, inverti, capovolgi, j: i + 1 + j, distanza: distanza(a,b) };
    }))).sort((a,b) => a.distanza-b.distanza);
    for (const giunto of giunti) {
      const passaggio = raccorda(giunto.a, giunto.b);
      if (!passaggio) continue;
      const [altra] = tracce.splice(giunto.j, 1);
      if (giunto.inverti) attuale.reverse();
      if (giunto.capovolgi) altra.reverse();
      attuale.push(...passaggio.slice(1,-1), ...altra);
      i--;
      break;
    }
  }
  return tracce;
}

function dividiSerpentina(punti: Punto[], sviluppo: number): [Punto[], Punto[]] {
  let manca = sviluppo / 2;
  for (let i = 1; i < punti.length; i++) {
    const a = punti[i - 1], b = punti[i], lunghezza = distanza(a, b);
    if (lunghezza && manca <= lunghezza) {
      const t = manca / lunghezza;
      const centro = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
      return [[...punti.slice(0, i), centro], [centro, ...punti.slice(i)]];
    }
    manca -= lunghezza;
  }
  return [punti, []];
}

function centriPorte(stato: Pick<StatoPianta, "muri" | "aperture">) {
  const muri = new Map(stato.muri.filter(m => m.stato !== "da_demolire").map(m => [m.id, m]));
  return stato.aperture.flatMap(a => {
    const m = muri.get(a.muroId);
    if (!m || a.stato === "da_demolire" || (a.tipo !== "porta" && a.tipo !== "varco")) return [];
    const l = distanza(m.p1, m.p2);
    if (!l) return [];
    const t = (a.offset + a.larghezza / 2) / l;
    return [{ x: m.p1.x + (m.p2.x - m.p1.x) * t, y: m.p1.y + (m.p2.y - m.p1.y) * t }];
  });
}

function collegamento(da: Punto, a: Punto, porte: Punto[], stato: Pick<StatoPianta, "muri" | "aperture">) {
  const candidati = [[da, { x: a.x, y: da.y }, a], [da, { x: da.x, y: a.y }, a]];
  if (porte.length) {
    // Limita la ricerca ai passaggi più vicini alla tratta.
    const vicine = [...porte].sort((p, q) => distanza(da, p) + distanza(p, a) - distanza(da, q) - distanza(q, a)).slice(0, 8);
    for (const p of vicine) candidati.push([da, p, a]);
  }
  return candidati.map(punti => {
    const metri = sviluppoCm(punti) / 100;
    const attraversamenti = attraversamentiImpianto({
      linea: "riscaldamento", daId: "", aId: "", da, a, vertici: punti.slice(1, -1), lunghezzaCm: metri * 100,
    }, stato).filter(v => !v.aperturaId);
    return { punti, metri, attraversamenti };
  }).sort((p, q) => p.attraversamenti.length - q.attraversamenti.length || p.metri - q.metri)[0];
}

/** Stima separata per circuito. La proiezione attiva è schematica, i raccordi sono misurati in pianta. */
export function circuitiRadianti(stato: Pick<StatoPianta, "locali" | "muri" | "aperture" | "pavimentoRadiante" | "collettoreRadiante"> & Partial<Pick<StatoPianta, "elementi">>): CircuitoRadiante[] {
  const collettore = stato.collettoreRadiante;
  if (!collettore) return [];
  const { posizione, limiteCircuitoM } = collettore;
  const quote = quoteCollettoreRadiante(collettore.quotaCm);
  const porte = centriPorte(stato);
  return zoneRadianti(stato).flatMap(({ locale, zona, tuboM, ostacoli }) => {
    const tracce = serpentine(locale.contorno, zona.passoCm, ostacoli);
    const sviluppo = tracce.reduce((totale, p) => totale + sviluppoCm(p), 0);
    if (!(sviluppo > 0)) return [];
    const risultati: CircuitoRadiante[] = [];
    const stimaCircuito = (serpentina: Punto[]): CircuitoRadiante => {
      const m = collegamento(posizione, serpentina[0], porte, stato);
      const r = collegamento(serpentina[serpentina.length - 1], posizione, porte, stato);
      const mandataM = metriAlCentimetro(m.metri + quote.mandata / 100);
      const ritornoM = metriAlCentimetro(r.metri + quote.ritorno / 100);
      const tuboAttivoM = metriAlCentimetro(tuboM * sviluppoCm(serpentina) / sviluppo);
      const totaleM = metriAlCentimetro(tuboAttivoM + mandataM + ritornoM);
      const attraversamenti = [...m.attraversamenti, ...r.attraversamenti];
      return { localeId: locale.id, localeNome: locale.nome, numero: 0, mandata: m.punti, ritorno: r.punti, serpentina,
        mandataM, ritornoM, tuboAttivoM, totaleM, attraversamenti, superaObiettivo: totaleM > limiteCircuitoM };
    };
    for (let i = 0; i < tracce.length; i++) {
      const c = stimaCircuito(tracce[i]);
      const derivazioni = c.mandataM + c.ritornoM;
      if (c.superaObiettivo && derivazioni < limiteCircuitoM && c.tuboAttivoM > 4 && tracce.length < MASSIMO_CIRCUITI_PER_LOCALE) {
        const [a, b] = dividiSerpentina(c.serpentina, sviluppoCm(c.serpentina));
        if (b.length > 1) { tracce.splice(i, 1, a, b); i--; continue; }
      }
      risultati.push({ ...c, numero: risultati.length + 1 });
    }
    return risultati;
  });
}
