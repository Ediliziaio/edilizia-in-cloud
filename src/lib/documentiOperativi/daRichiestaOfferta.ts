import type { RfqItem, RfqSupplier, SupplierRfq } from "@/hooks/useSupplierRfqs";
import { descrizioneConMisure } from "@/lib/acquisti/misureSuDocumenti";
import type { Supplier } from "@/lib/suppliers/anagraficaFornitore";
import { recapitiFornitore } from "./fornitore";
import type { DocumentoOperativo } from "./modello";

/** La richiesta d'offerta per un fornitore: la stessa nella scheda, nell'email e nell'anteprima dei Modelli PDF. */
export function documentoDaRichiestaOfferta(rfq: SupplierRfq, items: RfqItem[], f: RfqSupplier, anagrafica?: Partial<Supplier>): DocumentoOperativo {
  const recapiti = recapitiFornitore({ ...anagrafica, id: f.supplier_id, name: f.suppliers?.name || "Fornitore", email: anagrafica?.email || f.suppliers?.email });
  return {
    tipo: "richiesta", numero: rfq.rfq_number, data: rfq.created_at?.slice(0, 10),
    ...recapiti,
    pagamento: f.condizioni_pagamento || recapiti.pagamento,
    commessa: rfq.orders?.order_code, luogo: rfq.orders?.work_address, indirizzoCantiere: rfq.orders?.work_address,
    destinazioneTipo: rfq.order_id ? "cantiere" : "magazzino", consegna: rfq.data_fabbisogno, scadenzaOfferta: rfq.scadenza_offerte,
    note: [rfq.descrizione, rfq.note].filter(Boolean).join("\n"),
    righe: items.map((i) => ({ descrizione: descrizioneConMisure(i.descrizione, i.misure_testo, i.note), unita: i.unita_misura || "pz", quantita: Number(i.quantita), prezzo: null as number | null })),
  };
}
