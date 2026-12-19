import type { TextUnit } from "../reader/text-model.js";

export function findEvidence(units: TextUnit[], terms: string[]) {
  const needles = [
    ...new Set(
      terms.map((t) => t.toLowerCase().trim()).filter((t) => t.length >= 2),
    ),
  ];
  return units.flatMap((unit) => {
    if (!unit.available) return [];
    const text = unit.text.toLowerCase();
    const positions = needles.map((t) => text.indexOf(t)).filter((at) =>
      at >= 0
    );
    if (!positions.length) return [];
    const at = Math.min(...positions);
    const a = Math.max(0, at - 130), b = Math.min(text.length, at + 270);
    return [{
      key: unit.key,
      label: unit.label,
      score: positions.length,
      snippet: (a ? "…" : "") + unit.text.slice(a, b) +
        (b < text.length ? "…" : ""),
    }];
  }).sort((a, b) => b.score - a.score);
}
