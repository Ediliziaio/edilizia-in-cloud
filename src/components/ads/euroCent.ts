import { intlCampo } from "@/lib/campo/lingua/LinguaCampo";

/** Euro da centesimi, per la Pubblicità: senza decimali quando sono zero. Un dato che manca è «—», mai 0 €. */
export function euroCent(cent: number | null | undefined, decimali?: boolean): string {
  if (cent === null || cent === undefined || !Number.isFinite(cent)) return "—";
  const conDecimali = decimali ?? cent % 100 !== 0;
  return new Intl.NumberFormat(intlCampo(), {
    style: "currency", currency: "EUR", useGrouping: "always" as unknown as boolean,
    minimumFractionDigits: conDecimali ? 2 : 0, maximumFractionDigits: conDecimali ? 2 : 0,
  }).format(cent / 100);
}
