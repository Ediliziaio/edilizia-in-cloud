/** Il prezzo di vendita non è un costo d’acquisto, e IVA zero è un valore valido. */
export function valoriArticoloAcquisto(t: {
  standard_cost: number;
  unit_of_measure?: string | null;
  vat_rate?: number | null;
}) {
  return {
    unit_price:
      Number.isFinite(Number(t.standard_cost)) && Number(t.standard_cost) > 0
        ? Number(t.standard_cost)
        : 0,
    unit_of_measure: t.unit_of_measure || "pz",
    vat_rate:
      t.vat_rate != null && Number.isFinite(Number(t.vat_rate))
        ? Number(t.vat_rate)
        : 22,
  };
}

import { economiaOda, type RigaEconomiaOda } from "./economiaOda";
export function totaliRigheOda(righe: RigaEconomiaOda[]) {
 const {imponibile,iva,totale,daConfermare}=economiaOda(righe);
 return {imponibile,iva,totale,daConfermare};
}
