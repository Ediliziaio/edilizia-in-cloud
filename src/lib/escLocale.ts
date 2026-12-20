/**
 * Esc dentro un campo che si annulla con Esc (rinomina in linea, testo di una voce) chiudeva tutto il pop-up:
 * Radix ascolta Esc in cattura sul documento, prima del campo, e chiude il livello in cima (18/12/2026).
 * Un campo marcato `data-esc-locale` gestisce Esc da sé: il pop-up resta aperto, il campo annulla.
 * Chi passa un proprio `onEscapeKeyDown` decide prima di noi.
 */
export const ATTRIBUTO_ESC_LOCALE = "data-esc-locale";

export function escNonChiudeSeLocale(proprio?: (e: KeyboardEvent) => void) {
  return (e: KeyboardEvent) => {
    proprio?.(e);
    if (e.defaultPrevented) return;
    const bersaglio = e.target instanceof Element ? e.target : null;
    if (bersaglio?.closest(`[${ATTRIBUTO_ESC_LOCALE}]`)) e.preventDefault();
  };
}
