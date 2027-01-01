/** Un telefono, anche girato: si tocca col dito e il lato corto dello schermo è da telefono. Un tablet no. */
export function telefonoDiLato(): boolean {
  if (typeof window === "undefined" || !window.matchMedia?.("(pointer: coarse)")?.matches) return false;
  const corto = Math.min(window.screen?.width || 0, window.screen?.height || 0);
  return corto > 0 && corto < 600;
}
