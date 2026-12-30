/** Excel legge il CAP come numero e toglie lo zero davanti («09010» → 9010): per l'Italia si rimette. */
export function capItaliano(cap: string, paese?: string): string {
  const italia = !paese?.trim() || /^(it|ita|italia|italy)$/i.test(paese.trim());
  return italia && /^\d{3,4}$/.test(cap) ? cap.padStart(5, "0") : cap;
}
