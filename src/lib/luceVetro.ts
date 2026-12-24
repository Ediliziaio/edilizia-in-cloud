/**
 * Luce sul bordo dei pannelli di vetro (`.eic-workspace`): dice al CSS dove si trova il mouse, e i bordi
 * vicini si accendono col colore del marchio. Solo col mouse, mai se la persona ha chiesto meno movimento.
 *
 * La posizione si scrive sui riquadri vicini al mouse, non sulla pagina: sulla pagina la ereditava ogni elemento, e con
 * una tabella lunga ogni movimento ricalcolava migliaia di celle (8-17 ms a fotogramma, misurati il 24/12/2026).
 */
const ACCESI = ".bg-card, .eic-numero, .centralino-righe, .centralino-vetro, .eic-workspace-header, .eic-workspace-tabs, .eic-barra-vetro";
/** Raggio della luce nel CSS (13rem), con un po' di margine. */
const RAGGIO = 224;

export function seguiLuce(pagina: HTMLElement | null): () => void {
  if (!pagina || typeof window.matchMedia !== "function") return () => {};
  if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return () => {};
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return () => {};
  let attesa = 0, x = 0, y = 0;
  let accesi = new Set<HTMLElement>();
  const spegni = (e: HTMLElement) => { e.style.removeProperty("--luce-x"); e.style.removeProperty("--luce-y"); };
  const scrivi = () => {
    attesa = 0;
    const vicini = new Set<HTMLElement>();
    // Prima si legge tutto, poi si scrive: alternando, il browser rifarebbe i conti a ogni riquadro.
    for (const e of pagina.querySelectorAll<HTMLElement>(ACCESI)) {
      const r = e.getBoundingClientRect();
      if (r.width && x > r.left - RAGGIO && x < r.right + RAGGIO && y > r.top - RAGGIO && y < r.bottom + RAGGIO) vicini.add(e);
    }
    for (const e of accesi) if (!vicini.has(e)) spegni(e);
    for (const e of vicini) { e.style.setProperty("--luce-x", `${x}px`); e.style.setProperty("--luce-y", `${y}px`); }
    accesi = vicini;
  };
  const muovi = (evento: PointerEvent) => {
    x = evento.clientX; y = evento.clientY;
    if (!attesa) attesa = requestAnimationFrame(scrivi);
  };
  const via = () => {
    cancelAnimationFrame(attesa); attesa = 0;
    accesi.forEach(spegni); accesi = new Set();
  };
  pagina.addEventListener("pointermove", muovi, { passive: true });
  pagina.addEventListener("pointerleave", via);
  return () => { via(); pagina.removeEventListener("pointermove", muovi); pagina.removeEventListener("pointerleave", via); };
}
