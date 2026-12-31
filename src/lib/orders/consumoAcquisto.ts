import { isDemoCompanyId } from "@/lib/constants/demoCompany";

export function consumiInProva(azienda: string | null | undefined, pilota?: string) {
  return pilota !== "off" && (isDemoCompanyId(azienda) || (!!azienda && azienda === pilota));
}

/** Una riga di acquisto, quantità espresse nell'unità dell'ordine.
 * Il valore del consumo è una simulazione separata dal costo contabilizzato. */
export function consumoAcquisto(d: {
  quantita: number; ordinato: number; consegnati: number; usati: number; rientrati: number;
  registrato: number; fatturati: number;
}) {
  const { quantita, ordinato, consegnati, usati, rientrati, registrato, fatturati } = d;
  if (!Object.values(d).every(x => Number.isFinite(x) && x >= 0) || !quantita || !ordinato ||
      rientrati > 0 || consegnati > quantita || usati > consegnati || fatturati > usati ||
      (fatturati > 0) !== (registrato > 0)) return null;
  const quota = (n: number) => Math.round(ordinato * 100 * n / quantita);
  const provvisorio = quota(usati) - quota(fatturati);
  return {
    provvisorio: provvisorio / 100,
    consumato: (Math.round(registrato * 100) + provvisorio) / 100,
    residuo: (quota(quantita) - quota(usati)) / 100,
  };
}
