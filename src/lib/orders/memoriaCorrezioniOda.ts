import type { DDTRigaNuova } from "@/hooks/useDDTRicezione";
import type { RigaNuovoOda } from "./nuovoOdaCommessa";
export type RigaImportazioneOda = RigaNuovoOda & { sku?: string | null; discount_percent?: number; discount_fixed?: number; discount_excluded?: boolean };
export type OriginaleRigaOda = Pick<DDTRigaNuova,"descrizione"|"codice_articolo"|"unita_misura">;
export function originaleRigaOda(r: RigaImportazioneOda): OriginaleRigaOda { return { descrizione: r.description, codice_articolo: r.sku ?? null, unita_misura: r.unit_of_measure }; }
/** Adattatore testuale del registro correzioni esistente: nessun importo viene
 * inviato alla memoria, neppure se la proposta contiene proprietà fuori schema. */
export function rigaPerMemoriaOda(r: RigaImportazioneOda, original: OriginaleRigaOda, posizione: number): DDTRigaNuova {
  return { posizione, descrizione: r.description, codice_articolo: r.sku ?? null, unita_misura: r.unit_of_measure,
    quantita: null, prezzo_unitario: null, importo: null, iva_percentuale: null, order_item_id: null,
    origine: "ai", testo_grezzo: null, note: null, ai_originale: { ...original } };
}
export function campiDaMemoriaOda(r: DDTRigaNuova): Pick<RigaImportazioneOda,"description"|"sku"|"unit_of_measure"> {
  return { description: r.descrizione, sku: r.codice_articolo, unit_of_measure: r.unita_misura || "pz" };
}
