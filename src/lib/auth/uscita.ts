import { isNative } from "@/lib/mobile/platform";

/**
 * «Esci» dal telefono chiude solo quel telefono: senza `scope` il server chiude tutte le sessioni, anche il
 * computer in ufficio e gli altri telefoni. Dal computer resta l'uscita da tutte le parti.
 */
export function ambitoUscita(): "local" | "global" {
  if (typeof window === "undefined") return "global";
  const telefono = isNative
    || /^\/(campo|tecnico)(\/|$)/.test(window.location.pathname)
    || !!window.matchMedia?.("(pointer: coarse)").matches;
  return telefono ? "local" : "global";
}
