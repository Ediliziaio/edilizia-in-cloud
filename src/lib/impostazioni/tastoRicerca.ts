/** L'id della casella di ricerca nel menu: ⌘K porta lì quando il menu è in vista. */
export const CAMPO_RICERCA_MENU = "cerca-impostazioni-menu";

/** Il tasto che apre la ricerca: ⌘ sul Mac, Ctrl sugli altri computer. */
export function tastoRicerca(): string {
  const piattaforma = typeof navigator === "undefined" ? "" : `${navigator.platform ?? ""} ${navigator.userAgent ?? ""}`;
  return /mac|iphone|ipad/i.test(piattaforma) ? "⌘K" : "Ctrl K";
}
