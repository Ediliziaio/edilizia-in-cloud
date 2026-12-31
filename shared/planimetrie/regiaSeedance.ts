export const azioni = {
  destra: "pan right",
  sinistra: "pan left",
  zoom: "slow optical zoom in",
} as const;
const inclinazioni = {
  su: "tilt up",
  giu: "tilt down",
  fermo: "hold elevation",
};
const orizzontali = {
  destra: "pan right",
  sinistra: "pan left",
  fermo: "hold heading",
};
export type Fase = {
  x: keyof typeof orizzontali;
  y: keyof typeof inclinazioni;
};
export type Regia = { taglio: boolean; fasi?: Fase[] };

export const geometria =
  "Lock wall intersections, ceiling height, openings, built-ins and furniture footprints to the guide. Keep objects still and maintain the same room proportions and sightlines. Preserve occlusions. No invented windows, decor, people, lettering or watermarks.";
export const fotografia =
  "Create a live-action architectural photograph with natural exposure and believable depth. Rebuild the flat preview shading as real surfaces while retaining the specified colors and finishes. Resolve fine texture at physical scale only where present, including fabric weave, grain direction, plaster and subtle edge highlights. Light from the existing openings and fixtures, with soft bounce, contact shadows under furniture and physically consistent reflections. Avoid plastic gloss, featureless white surfaces, outlines and exaggerated HDR.";
export const stabilita =
  "Keep white balance, texture scale, sunlight direction and focus stable throughout. Straight architectural lines, no flicker, sliding textures, geometry morphs or camera roll.";
export function leggiRegia(v: unknown): Regia | undefined {
  if (v === undefined) return;
  if (
    !v ||
    typeof v !== "object" ||
    !("taglio" in v) ||
    typeof v.taglio !== "boolean"
  ) {
    throw Error("Regia");
  }
  if (!("fasi" in v) || v.fasi === undefined) return { taglio: v.taglio };
  if (v.taglio || !Array.isArray(v.fasi) || v.fasi.length !== 2) {
    throw Error("Fasi");
  }
  return {
    taglio: false,
    fasi: v.fasi.map((f) => {
      if (
        !f ||
        typeof f.x !== "string" ||
        typeof f.y !== "string" ||
        !Object.hasOwn(orizzontali, f.x) ||
        !Object.hasOwn(inclinazioni, f.y)
      ) {
        throw Error("Movimento");
      }
      return { x: f.x, y: f.y };
    }),
  };
}
export function azione(m: keyof typeof azioni, fasi?: Fase[]) {
  if (!fasi) return azioni[m];
  return (
    (m === "zoom" ? "slow optical zoom in throughout, " : "") +
    fasi
      .map(
        (f, i) =>
          (i ? "second half " : "first half ") +
          orizzontali[f.x] +
          " and " +
          inclinazioni[f.y],
      )
      .join(", then ")
  );
}
export function promptPilota(m: keyof typeof azioni, regia?: Regia) {
  const movimento = azione(m, regia?.fasi);
  return [
    regia?.taglio
      ? "Two architectural shots over five seconds. In the first room, " +
        movimento +
        " gently. At 2.5 seconds make a clean cut to the second room and settle on the final view. Never fly through walls or blend rooms."
      : "One continuous five-second architectural shot. Start at the supplied first frame, " +
        movimento +
        " from a fixed pivot and settle precisely on the final framing. Ease into motion and decelerate smoothly. " +
        (regia
          ? "No cuts."
          : "Cut only if the views belong to different rooms."),
    "The supplied endpoints constrain composition. Preserve visual continuity with them throughout the shot.",
    geometria,
    fotografia,
    stabilita,
  ].join("\n");
}

// Il filmato approvato rappresenta soltanto questa specifica revisione.
export function haFilmatoDemo(pianta: string, versione: number) {
  return pianta === "b8b0e9d7-8c52-4895-ba6d-c6e94ee5e88d" && versione === 16;
}

export function promptCinema(m: keyof typeof azioni, regia?: Regia) {
  return [
    "Real estate cinematography, filmed on location in a finished home. Use the two CG frames as spatial guides. Replace synthetic shading from the first instant. No visible transition from CG to live action.",
    promptPilota(m, regia),
    "Prioritize architectural fidelity over decoration. Resolve the visible materials only: shallow seams and compressions in upholstery, small variations in wood pores following the boards, a fine matte wall finish, realistic bevels catching grazing light. Keep surfaces anchored while reflections shift with the lens.",
    "Expose for the interior with a gentle highlight rolloff at the windows, soft penumbra beneath objects, indirect daylight colored by the floor. Keep verticals upright and focus deep. No zoom pulses, lens breathing, fisheye, flare, drifting furniture, moving doors or new light sources. Silent footage.",
  ].join("\n");
}

export const promptFotografia = [
  "One continuous five-second live-action architectural film. Start on the supplied photograph, which defines the actual finished home, every material and every object.",
  "Make a restrained, perfectly stabilized 35 cm forward dolly with a slight lateral slide to the right at constant eye height. Produce true depth parallax between foreground and background. Keep the same focal length, deep focus and upright verticals. Ease gently to a stop.",
  "Preserve the exact floor plan, door positions, cabinetry, furniture, upholstery seams, wood grain, wall texture and color palette. Keep all objects and doors still. Only subtle physically correct changes in reflections with camera travel. Keep sunlight and shadow direction, white balance and exposure constant.",
  "No newly revealed spaces, no added decor, no people, no text, no zoom, no cuts, no bending lines, no texture drift. Silent.",
].join("\n");
