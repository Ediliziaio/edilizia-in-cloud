// Sulle pagine pubbliche il testo deve essere leggibile già al primo frame.
export function sitoStatico() {
  return typeof window !== "undefined" &&
    !!window.matchMedia?.("(max-width: 767px), (prefers-reduced-motion: reduce)").matches;
}
