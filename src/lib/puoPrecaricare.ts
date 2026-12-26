/** Solo per anticipare letture facoltative. Le azioni esplicite restano disponibili. */
export function puoPrecaricare(): boolean {
  if (typeof navigator !== "undefined") {
    const { connection } = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } };
    if (navigator.onLine === false || connection?.saveData || connection?.effectiveType?.endsWith("2g")) return false;
  }
  return true;
}
