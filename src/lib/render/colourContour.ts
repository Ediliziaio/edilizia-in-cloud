import type { Vertex } from "../../../shared/render-quality/regions";
// Cast rays from the selected point. Stop at the first contrasting pixel.
// This is an editable local suggestion, not semantic segmentation.
export function colourContour(
  data: Uint8ClampedArray,
  seed: Vertex,
  tolerance: number,
): Vertex[] {
  if (data.length !== 200 * 200 * 4) return [];
  const x = Math.min(199, seed.x * 2),
    y = Math.min(199, seed.y * 2);
  const base = 4 * (y * 200 + x);
  const points: Vertex[] = [];
  for (let i = 0; i < 32; i++) {
    const a = (i * Math.PI) / 16;
    let px = x,
      py = y;
    for (let r = 1; r < 284; r++) {
      const u = Math.round(x + Math.cos(a) * r),
        v = Math.round(y + Math.sin(a) * r);
      if (u < 0 || u >= 200 || v < 0 || v >= 200) break;
      const j = 4 * (v * 200 + u);
      if (
        Math.max(
          Math.abs(data[j] - data[base]),
          Math.abs(data[j + 1] - data[base + 1]),
          Math.abs(data[j + 2] - data[base + 2]),
        ) > tolerance
      )
        break;
      px = u;
      py = v;
    }
    const next = { x: Math.round(px / 2), y: Math.round(py / 2) };
    if (!points.some((p) => p.x === next.x && p.y === next.y))
      points.push(next);
  }
  return points;
}
