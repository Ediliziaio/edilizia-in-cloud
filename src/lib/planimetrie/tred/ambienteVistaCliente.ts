import { puntoNelPoligono } from "../../../../shared/planimetrie/geometria";
import { ritagliaSegmento } from "../esporta/geometria";
import type { LocalePer3D, MuroPer3D, PiantaPer3D, Punto2 } from "./tipi";

// Scarto massimo tra faccia disegnata e contorno del pavimento nei ricalchi raster (cm).
const TOLLERANZA_RICALCO = 6;

/** Taglia un muro lungo i soli tratti adiacenti al locale, anche per contorni a L. */
function trattiNelLocale(m: MuroPer3D, locale: LocalePer3D, muri: MuroPer3D[]) {
  const lunghezza = Math.hypot(m.b.x - m.a.x, m.b.y - m.a.y);
  if (!lunghezza) return [];
  const dx = (m.b.x - m.a.x) / lunghezza, dy = (m.b.y - m.a.y) / lunghezza;
  const quota = (p: Punto2) => (p.x - m.a.x) * dx + (p.y - m.a.y) * dy;
  const punto = (q: number): Punto2 => ({ x: m.a.x + dx * q, y: m.a.y + dy * q });
  // Il poligono del pavimento finisce sul filo interno. Campioniamo appena oltre le due facce
  // e sull'asse per comprendere anche eventuali pareti libere all’interno della stanza.
  const margine = m.spessore / 2 + 2;
  const tratti = [-margine, 0, margine].flatMap(s => {
    const parallelo = (p: Punto2) => ({ x: p.x - dy * s, y: p.y + dx * s });
    return ritagliaSegmento(parallelo(m.a), parallelo(m.b), locale.contorno)
      .map(([a, b]) => ({ da: quota(a), a: quota(b) }));
  });
  // Nei ricalchi il contorno a volte si ferma qualche centimetro prima della faccia.
  // Recuperiamo la sola proiezione del bordo parallelo, mai i tramezzi trasversali vicini.
  const distanzaAsse = (p: Punto2) => (p.y - m.a.y) * dx - (p.x - m.a.x) * dy;
  for (let i = 0; i < locale.contorno.length; i++) {
    const p = locale.contorno[i], q = locale.contorno[(i + 1) % locale.contorno.length];
    const lung = Math.hypot(q.x - p.x, q.y - p.y);
    if (!lung) continue;
    const dp = distanzaAsse(p), dq = distanzaAsse(q);
    if (Math.abs(dp - dq) > .035 * lung || Math.max(Math.abs(dp), Math.abs(dq)) > m.spessore / 2 + TOLLERANZA_RICALCO) continue;
    const da = Math.max(0, Math.min(quota(p), quota(q)));
    const a = Math.min(lunghezza, Math.max(quota(p), quota(q)));
    if (a - da > 1) tratti.push({ da, a });
  }
  tratti.sort((s, t) => s.da - t.da);
  const uniti: { da: number; a: number }[] = [];
  for (const tratto of tratti) {
    const ultimo = uniti.at(-1);
    if (ultimo && tratto.da <= ultimo.a + .01) ultimo.a = Math.max(ultimo.a, tratto.a);
    else uniti.push(tratto);
  }
  // Il filo interno della stanza si ferma prima del nodo: prolungalo fino all'asse
  // della parete di ritorno, tenendo conto del suo spessore e dell'angolo reale.
  function finoAlNodo(q: number, verso: number) {
    let esito = q, migliore = Infinity;
    for (const altro of muri) {
      const lung = Math.hypot(altro.b.x - altro.a.x, altro.b.y - altro.a.y);
      if (altro === m || !lung) continue;
      const ax = (altro.b.x - altro.a.x) / lung, ay = (altro.b.y - altro.a.y) / lung;
      const den = dx * ay - dy * ax;
      if (Math.abs(den) < .1) continue;
      const rx = altro.a.x - m.a.x, ry = altro.a.y - m.a.y;
      const t = (rx * ay - ry * ax) / den, u = (rx * dy - ry * dx) / den;
      const scarto = (t - q) * verso;
      if (u < -2 || u > lung + 2 || t < -1 || t > lunghezza + 1 || scarto < -.01 ||
        scarto > (altro.spessore / 2 + TOLLERANZA_RICALCO) / Math.abs(den) || scarto >= migliore) continue;
      esito = t; migliore = scarto;
    }
    if (!Number.isFinite(migliore)) {
      const estremo = verso < 0 ? 0 : lunghezza;
      if (Math.abs(estremo - q) <= m.spessore / 2 + TOLLERANZA_RICALCO) esito = estremo;
    }
    return Math.max(0, Math.min(esito, lunghezza));
  }
  return uniti.map(t => {
    const da = finoAlNodo(t.da, -1), a = finoAlNodo(t.a, 1);
    return { da, a, inizio: punto(da), fine: punto(a) };
  });
}

export function isolaAmbienteCliente(pianta: PiantaPer3D, locale: LocalePer3D): PiantaPer3D {
  const apertureIncluse = new Set<string>();
  const muri: PiantaPer3D["muri"] = [], aperture: PiantaPer3D["aperture"] = [];
  for (const m of pianta.muri) {
    for (const [i, tratto] of trattiNelLocale(m, locale, pianta.muri).entries()) {
      const id = i === 0 ? m.id : `${m.id}/ambiente/${i}`;
      muri.push({ ...m, id, a: tratto.inizio, b: tratto.fine });
      for (const ap of pianta.aperture) {
        if (ap.muroId !== m.id) continue;
        const da = Math.max(tratto.da, ap.posizione - ap.larghezza / 2);
        const a = Math.min(tratto.a, ap.posizione + ap.larghezza / 2);
        if (a - da <= .1) continue;
        const idApertura = apertureIncluse.has(ap.id) ? `${ap.id}/ambiente/${i}` : ap.id;
        apertureIncluse.add(ap.id);
        aperture.push({ ...ap, id: idApertura, muroId: id, posizione: (da + a) / 2 - tratto.da, larghezza: a - da });
      }
    }
  }
  return {
    nord: pianta.nord, infissiProgetto: pianta.infissiProgetto,
    locali: [locale], muri, aperture,
    elementi: pianta.elementi.flatMap(e => {
      if (e.localeId) return e.localeId === locale.id ? [e] : [];
      return puntoNelPoligono(e.centro, locale.contorno) ? [{ ...e, localeId: locale.id }] : [];
    }),
  };
}
