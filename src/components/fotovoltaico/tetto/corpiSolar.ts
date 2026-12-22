type Box = { u: number; U: number; v: number; V: number };
type Run = { a: number; b: number; y: number; end: number };
const manuale = () =>
  new Error(
    "Copertura irregolare o corpi contigui. Verifica gli edifici e traccia le falde manualmente.",
  );

// Decompose orthogonal wings in the roof frame. Compare both sweep directions.
export function corpiSolar(
  box: Box,
  passo: number,
  inside: (u: number, v: number) => boolean,
) {
  const { u, U, v, V } = box;
  const step = Math.max(0.15, passo, Math.sqrt(((U - u) * (V - v)) / 40000));
  const w = Math.ceil((U - u) / step),
    h = Math.ceil((V - v) / step);
  const dx = (U - u) / w,
    dy = (V - v) / h;
  const grid = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      grid[y * w + x] = Number(inside(u + (x + 0.5) * dx, v + (y + 0.5) * dy));
  // Flood exterior empty space. A courtyard is not a roof.
  const queue: number[] = [];
  const push = (i: number) => {
    if (!grid[i]) {
      grid[i] = 2;
      queue.push(i);
    }
  };
  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + w - 1);
  }
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k];
    if (i % w) push(i - 1);
    if (i % w < w - 1) push(i + 1);
    if (i >= w) push(i - w);
    if (i < w * (h - 1)) push(i + w);
  }
  if (grid.includes(0))
    throw Error(
      "Zona scoperta all’interno del tetto. Traccia le falde manualmente.",
    );
  const sweep = (transpose: boolean) => {
    const runs: Run[] = [];
    const length = transpose ? h : w,
      rows = transpose ? w : h;
    for (let y = 0; y < rows; y++) {
      const filled = (x: number) =>
        grid[transpose ? x * w + y : y * w + x] === 1;
      for (let x = 0; x < length;) {
        if (!filled(x)) {
          x++;
          continue;
        }
        const a = x;
        while (x < length && filled(x)) x++;
        if (x - a < 2) continue;
        const old = runs.find(
          (r) =>
            r.end === y && Math.abs(a - r.a) <= 1 && Math.abs(x - r.b) <= 1,
        );
        if (old) {
          old.a = Math.max(a, old.a);
          old.b = Math.min(x, old.b);
          old.end++;
        } else runs.push({ a, b: x, y, end: y + 1 });
        if (runs.length > 80) return [];
      }
    }
    return runs
      .map(({ a, b, y, end }) => ({
        u: u + (transpose ? y : a) * dx,
        U: u + (transpose ? end : b) * dx,
        v: v + (transpose ? a : y) * dy,
        V: v + (transpose ? b : end) * dy,
      }))
      .filter((r) => Math.min(r.U - r.u, r.V - r.v) >= 1.6);
  };
  const area = (rs: Box[]) =>
    rs.reduce((s, r) => s + (r.U - r.u) * (r.V - r.v), 0);
  const total = (grid.length - queue.length) * dx * dy;
  const choices = [sweep(false), sweep(true)].filter(
    (rs) => rs.length >= 2 && rs.length <= 12 && area(rs) >= 0.94 * total,
  );
  if (!choices.length) throw manuale();
  return choices.sort((a, b) => a.length - b.length || area(b) - area(a))[0];
}
