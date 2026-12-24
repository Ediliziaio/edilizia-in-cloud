import { SCALA_STATI, statoMateriale, type RigaPerStato } from "@/lib/distinta/statoMateriale";
import { coperturaPerArticolo, type ProcurementCoverage } from "@/lib/orders/materialProcurement";

/**
 * Gli articoli come li leggono gli avvisi «Da controllare» della commessa: cosa manca lo dicono gli ordini, non lo
 * stato scritto sulla riga, che nessun ordine e nessun arrivo fa avanzare. Prima di «ordinato» è tutto da ordinare,
 * anche l'offerta chiesta e l'ordine rimasto in bozza.
 */
export function articoliPerAvvisi(articoli: (RigaPerStato & { name: string })[], copertura: ProcurementCoverage[]) {
  const ordiniDi = coperturaPerArticolo(copertura);
  const ordinato = SCALA_STATI.indexOf("ordinato");
  return articoli.map((a) => {
    const { stato } = statoMateriale(a, (a.id && ordiniDi.get(a.id)) || []);
    return { name: a.name, status: SCALA_STATI.indexOf(stato) < ordinato ? "da_ordinare" : stato };
  });
}
