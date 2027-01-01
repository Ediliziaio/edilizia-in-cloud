/**
 * Chi tiene i caratteri del browser ingranditi riceve pulsanti che vanno a capo, invece di uscire dallo schermo
 * (`html[data-testo-grande]` in index.css). Con i caratteri normali non cambia niente.
 * Si misura un riquadro largo 1rem: il ResizeObserver avvisa da solo se la misura cambia.
 */
export function segnalaTestoGrande(doc: Document = document): void {
  if (typeof ResizeObserver === "undefined") return;
  const metro = doc.createElement("div");
  metro.setAttribute("aria-hidden", "true");
  metro.style.cssText = "position:fixed;left:0;top:0;width:1rem;height:0;visibility:hidden;pointer-events:none";
  doc.body.append(metro);
  new ResizeObserver(() => doc.documentElement.toggleAttribute("data-testo-grande", metro.offsetWidth >= 21)).observe(metro);
}
