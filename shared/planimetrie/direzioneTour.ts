export const movimentiTour = {
  carrello: "Glide forward 30 cm on a stabilized dolly along the open floor.",
  sinistra:
    "Track left 20 cm, keeping the main subject in frame, with gentle parallax.",
  destra:
    "Track right 20 cm, keeping the main subject in frame, with gentle parallax.",
  dettaglio:
    "Move forward just 12 cm toward the dominant material, maintaining its texture in sharp focus.",
};
export type MovimentoTour = keyof typeof movimentiTour;
export function movimentoValido(m: unknown): m is MovimentoTour {
  return typeof m === "string" && Object.hasOwn(movimentiTour, m);
}
export function leggiDirezione(content: unknown) {
  if (typeof content !== "string") return;
  try {
    const obj = JSON.parse(
      content.slice(content.indexOf("{"), content.lastIndexOf("}") + 1),
    );
    if (obj?.pass === true && movimentoValido(obj.shot)) {
      return obj.shot as MovimentoTour;
    }
  } catch {
    return;
  }
}
export const regiaVisiva =
  'For a passing candidate also include a top-level "shot" field. Choose carrello for a clear central path, sinistra or destra to reveal depth on the left or right, dettaglio in a tight space. Avoid moving into obstructions. Never change the QA verdict to select a shot.';
export function promptTour(m: MovimentoTour, vita: boolean) {
  return [
    "Single continuous five-second live-action architectural shot. Use the supplied image as the exact first frame.",
    movimentiTour[m],
    "Smooth ease in and out at fixed eye height. Keep verticals upright, constant focal length, exposure, white balance and light direction. Real perspective parallax and physically correct reflections. Preserve all openings, walls, handles, furniture positions, wood grain, grout lines, fabric and glass. No added objects, people, cuts, text, morphing or zoom.",
    vita
      ? "Only if already visible, gently stir leaf tips and sheer curtain hems, let existing flames flicker and moving water ripple. Everything else stays still."
      : "All objects stay still.",
    "Silent.",
  ].join(" ");
}
