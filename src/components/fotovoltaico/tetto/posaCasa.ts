import {
  areaPoligono,
  normalizzaRotazioneModulo,
  disponiModuliOttimizzati,
  limiteModuliDisegno,
  posizioneModuloValida,
  type DisegnoCommercialeFv,
  type FaldaFv,
  type ModuloPosatoFv,
} from "../../../../supabase/functions/_shared/fvDisegnoCommerciale";

// Ogni falda è già sviluppata in metri con l'asse X parallelo alla gronda.
function blocco(piano: DisegnoCommercialeFv, f: FaldaFv, numero: number) {
  const lati = f.punti.map((p, i) => {
    const q = f.punti[(i + 1) % f.punti.length],
      dx = q.x - p.x,
      dy = q.y - p.y;
    return { a: Math.atan2(dy, dx), l: Math.hypot(dx, dy) };
  });
  // Consenso dei lati paralleli e ortogonali. Evita di seguire il diagonale di un padiglione.
  const dominante = lati
    .map((l) => ({
      ...l,
      peso: lati.reduce(
        (t, k) => t + (Math.abs(Math.sin(2 * (k.a - l.a))) < 0.2 ? k.l : 0),
        0,
      ),
    }))
    .sort((a, b) => b.peso - a.peso || b.l - a.l)[0];
  const angolo =
    dominante && dominante.peso > dominante.l + 0.1
      ? (((dominante.a * 180) / Math.PI + 225) % 90) - 45
      : 0;
  const rotazione = normalizzaRotazioneModulo(angolo);
  const c = Math.cos((rotazione * Math.PI) / 180),
    s = Math.sin((rotazione * Math.PI) / 180);
  const xs = f.punti.map((p) => p.x * c + p.y * s),
    ys = f.punti.map((p) => p.y * c - p.x * s);
  const x = Math.min(...xs) + piano.distanzaBordo,
    y = Math.min(...ys) + piano.distanzaBordo;
  const W = Math.max(...xs) - piano.distanzaBordo - x,
    H = Math.max(...ys) - piano.distanzaBordo - y;
  const gap = piano.spazioModuli;
  const opzioni = [];
  for (const orizzontale of [false, true]) {
    const w = orizzontale ? piano.modulo.lungo : piano.modulo.corto,
      h = orizzontale ? piano.modulo.corto : piano.modulo.lungo;
    for (let cols = 1; cols <= numero; cols++) {
      const rows = Math.ceil(numero / cols),
        dw = W - cols * (w + gap) + gap,
        dh = H - rows * (h + gap) + gap;
      if (dw < 0 || dh < 0 || Math.ceil(numero / rows) !== cols) continue;
      const costo =
        (rows * cols - numero) / cols + Math.abs(dw / W - dh / H) * 0.6;
      opzioni.push({ cols, rows, orizzontale, w, h, dw, dh, costo });
    }
  }
  for (const { cols, rows, orizzontale, w, h, dw, dh } of opzioni.sort(
    (a, b) => a.costo - b.costo,
  )) {
    for (const [fx, fy] of [
      [0.5, 0.5],
      [0.5, 0.15],
      [0.5, 0.85],
      [0.15, 0.5],
      [0.85, 0.5],
    ]) {
      const out: ModuloPosatoFv[] = [];
      for (let i = 0; i < numero; i++) {
        const r = Math.floor(i / cols),
          len = Math.min(cols, numero - r * cols);
        const u =
          x + fx * dw + ((i % cols) + (cols - len) / 2) * (w + gap) + w / 2;
        const v = y + fy * dh + r * (h + gap) + h / 2;
        const p = {
          id: "modulo-" + (piano.pannelli.length + i + 1),
          faldaId: f.id,
          orizzontale,
          x: u * c - v * s - w / 2,
          rotazione,
          y: u * s + v * c - h / 2,
        };
        if (!posizioneModuloValida(piano, p)) break;
        out.push(p);
      }
      if (out.length === numero) return out;
    }
  }
  return null;
}

export function posaCasa(piano: DisegnoCommercialeFv, n: number) {
  const m = piano.mappa;
  if (
    !m ||
    piano.industriale ||
    piano.pannelli.length ||
    !Number.isInteger(n) ||
    n < 1 ||
    n > 100 ||
    n > limiteModuliDisegno(piano)
  )
    return null;
  const ore = new Map(m.solare?.map((s) => [s.faldaId, s.ore]));
  const completo = piano.falde.every((f) => ore.has(f.id));
  const ordine = piano.falde.map((f) => {
    const dati = m.falde.find((d) => d.id === f.id);
    const inclinazione = dati?.inclinazione ?? 0;
    // In assenza di irraggiamento, preferenza indicativa per esposizione in Italia.
    const esposizione =
      dati && inclinazione >= 5
        ? Math.round(-Math.cos((dati.azimut * Math.PI) / 180) * 4)
        : 0;
    return {
      f,
      inclinazione,
      area: areaPoligono(f.punti),
      peso: completo ? ore.get(f.id)! : esposizione,
    };
  });
  if (
    !ordine.some((o) => o.inclinazione >= 5) ||
    ordine.some((o) => o.area > 400)
  )
    return null;
  ordine.sort((a, b) => b.peso - a.peso || b.area - a.area);
  const next: DisegnoCommercialeFv = { ...piano, pannelli: [] };
  for (const [indice, { f, peso }] of ordine.entries()) {
    const manca = n - next.pannelli.length;
    if (!manca) break;
    const fit = blocco(next, f, manca);
    if (fit) {
      next.pannelli.push(...fit);
      break;
    }
    // Evita di frazionare gli ultimi moduli tra falde con esposizione equivalente.
    if (
      manca <= 4 &&
      ordine
        .slice(indice + 1)
        .some((o) => o.peso === peso && blocco(next, o.f, manca))
    )
      continue;
    const prova = disponiModuliOttimizzati(next, manca, "auto", f.id);
    const aggiunti = prova.pannelli.filter((p) => p.faldaId === f.id);
    let gruppo = aggiunti;
    for (let k = aggiunti.length; k >= Math.max(2, aggiunti.length - 4); k--) {
      if (manca - k === 1 && k > 2) continue;
      const compatto = blocco(next, f, k);
      if (compatto) {
        gruppo = compatto;
        break;
      }
    }
    next.pannelli.push(...gruppo);
  }
  return next;
}
