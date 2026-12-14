export const photoTargets: Record<string, string[]> = {
  bagno: [
    "Lavabo",
    "Mobile bagno",
    "Doccia",
    "WC",
    "Bidet",
    "Vasca",
    "Rivestimento",
    "Pavimento",
  ],
  pavimento: ["Pavimento", "Battiscopa", "Soglia", "Tappeto", "Arredi"],
  stanza: [
    "Parete",
    "Soffitto",
    "Pavimento",
    "Arredi",
    "Illuminazione",
    "Serramenti",
  ],
  tetto: ["Falda", "Gronda", "Lucernario", "Comignolo", "Pannelli solari"],
  facciata: ["Intonaco", "Zoccolatura", "Cornice", "Balcone", "Serramenti"],
  persiane: ["Anta", "Lamelle", "Ferramenta", "Vano"],
  piscine: ["Vasca della piscina", "Bordo", "Solarium", "Prato"],
  pergole: ["Montanti", "Copertura", "Tenda", "Vetrata", "Ancoraggio"],
  giardini: ["Albero", "Aiuola", "Prato", "Siepe", "Percorso"],
  "porte-interne": ["Anta", "Telaio", "Maniglia", "Vetro"],
  "porte-blindate": [
    "Pannello interno",
    "Pannello esterno",
    "Maniglia",
    "Telaio",
    "Soglia",
  ],
  "pavimenti-esterni": [
    "Percorso",
    "Gradino",
    "Pavimentazione",
    "Caditoia",
    "Bordo",
  ],
  ristrutturazioni: [
    "Parete",
    "Pavimento",
    "Soffitto",
    "Impianti",
    "Serramenti",
    "Arredi",
  ],
};
const knownTargets = new Set(Object.values(photoTargets).flat());
export interface Vertex {
  x: number;
  y: number;
}
export interface RenderBox {
  target?: string;
  points?: Vertex[];
  kind: "edit" | "keep";
  x: number;
  y: number;
  right: number;
  bottom: number;
}
export function readBoxes(raw: unknown): RenderBox[] {
  if (!Array.isArray(raw)) return [];
  const out: RenderBox[] = [];
  for (const r of raw.slice(0, 6)) {
    if (
      !r ||
      !["edit", "keep"].includes(r.kind) ||
      ![r.x, r.y, r.right, r.bottom].every(
        (v) => Number.isInteger(v) && v >= 0 && v <= 100,
      ) ||
      r.right <= r.x ||
      r.bottom <= r.y
    )
      continue;
    let points: Vertex[] | undefined;
    if (r.points !== undefined) {
      if (
        !Array.isArray(r.points) ||
        r.points.length < 3 ||
        r.points.length > 32 ||
        !r.points.every(
          (p: Vertex) =>
            p &&
            Number.isInteger(p.x) &&
            Number.isInteger(p.y) &&
            p.x >= r.x &&
            p.x <= r.right &&
            p.y >= r.y &&
            p.y <= r.bottom,
        )
      )
        continue;
      points = r.points.map(({ x, y }: Vertex) => ({ x, y }));
      if (
        !points ||
        !points.reduce(
          (sum, p, i, a) =>
            sum + p.x * a[(i + 1) % a.length].y - p.y * a[(i + 1) % a.length].x,
          0,
        )
      )
        continue;
    }
    out.push({
      ...(knownTargets.has(r.target) ? { target: r.target } : {}),
      ...(points ? { points } : {}),
      kind: r.kind,
      x: r.x,
      y: r.y,
      right: r.right,
      bottom: r.bottom,
    });
  }
  return out;
}
export function regionPrompt(config: unknown) {
  const zones = readBoxes((config as { zone_foto?: unknown })?.zone_foto);
  if (!zones.length) return "";
  return [
    "SOURCE PHOTO REGIONS. Coordinates in percent from top left (0,0) to bottom right (100,100). Do not draw any markers or borders.",
    zones.some((z) => z.kind === "edit")
      ? "These limits override any whole-surface instructions. Change only requested surfaces inside EDIT regions. Preserve everything outside."
      : "",
    "KEEP overrides EDIT. Preserve visible objects and surfaces inside KEEP regions exactly. Flag visible changes there as non_target_change when inspecting.",
    ...zones.map(
      (z) =>
        (z.target
          ? "Selected element (" +
            z.target +
            "), only if requested in the configuration: "
          : "") +
        (z.points
          ? z.kind.toUpperCase() +
            " polygon " +
            z.points.map((p) => "(" + p.x + "," + p.y + ")").join(" → ")
          : z.kind.toUpperCase() +
            " (" +
            z.x +
            "," +
            z.y +
            ") to (" +
            z.right +
            "," +
            z.bottom +
            ")"),
    ),
  ]
    .filter(Boolean)
    .join("\n");
}
