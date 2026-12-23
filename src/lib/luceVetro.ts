/**
 * Luce sul bordo dei pannelli di vetro (`.eic-workspace`): dice al CSS dove si trova il mouse, e i bordi
 * vicini si accendono col colore del marchio. Solo col mouse, mai se la persona ha chiesto meno movimento.
 */
export function seguiLuce(pagina: HTMLElement | null): () => void {
  if (!pagina || typeof window.matchMedia !== "function") return () => {};
  if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return () => {};
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return () => {};
  let attesa = 0, x = 0, y = 0;
  const scrivi = () => {
    attesa = 0;
    pagina.style.setProperty("--luce-x", `${x}px`);
    pagina.style.setProperty("--luce-y", `${y}px`);
  };
  const muovi = (evento: PointerEvent) => {
    x = evento.clientX; y = evento.clientY;
    if (!attesa) attesa = requestAnimationFrame(scrivi);
  };
  const via = () => {
    cancelAnimationFrame(attesa); attesa = 0;
    pagina.style.removeProperty("--luce-x"); pagina.style.removeProperty("--luce-y");
  };
  pagina.addEventListener("pointermove", muovi, { passive: true });
  pagina.addEventListener("pointerleave", via);
  return () => { via(); pagina.removeEventListener("pointermove", muovi); pagina.removeEventListener("pointerleave", via); };
}
