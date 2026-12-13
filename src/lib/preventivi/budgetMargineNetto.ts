import { centesimiCosto, soldi } from './analisiCosti';

/** Budget di costo sul ricavo netto: arrotonda verso il basso, così il limite
 * proposto non scende sotto il margine richiesto per effetto dei centesimi. */
export function obiettivoMargine(ricavo: number | null, percentuale: number | null) {
  if (ricavo === null || !Number.isFinite(ricavo) || ricavo <= 0 || percentuale === null || !Number.isFinite(percentuale) || percentuale < 0 || percentuale >= 100) return null;
  const punti = Math.round(percentuale * 100);
  const ricavoCent = centesimiCosto(ricavo);
  const massimo = Math.floor(ricavoCent * (10000 - punti) / 10000);
  return { costoMassimo: soldi(massimo), margine: soldi(ricavoCent - massimo), percentuale: punti / 100 };
}
