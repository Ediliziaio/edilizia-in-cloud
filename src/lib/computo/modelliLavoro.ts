import {
  arrotondaDecimale,
  calcolaVoce,
  numeroEditor,
  voceVuota,
  type VoceEditor,
} from "./editorNativo";
import type { QuoteItemPro } from "@/types/quoteItem";

/** Lo sconto di riga entra nel prezzo netto. Quello di documento resta al passo Economia. */
export function vociDaModello(righe: QuoteItemPro[]): VoceEditor[] {
  return righe.map((r) => {
    if (r.unit_price == null || r.quantity == null || !r.prezzo_acquisto)
      throw new Error("Verifica quantità e costi.");
    const prezzo = Number(
      (r.unit_price * (1 - r.discount_percent / 100)).toFixed(6),
    );
    const v: VoceEditor = {
      ...voceVuota(),
      descrizione: [r.name, r.description].filter(Boolean).join("\n"),
      unita: r.unit_of_measure,
      quantita: String(r.quantity),
      costo: String(r.prezzo_acquisto),
      prezzo: String(prezzo),
      corpo: ["corpo", "a corpo"].includes(r.unit_of_measure),
      misure: r.misureComputo?.attive
        ? r.misureComputo.righe.map((m) => ({ ...m, id: crypto.randomUUID() }))
        : [],
      provenienza_prezzo: r.provenienza_prezzo,
      tariffa: r.codice_analisi_regionale ?? "",
      fonte: "Modello di lavoro",
    };
    const c = calcolaVoce(v);
    if (c.errori.length || c.importo !== arrotondaDecimale(r.quantity * prezzo))
      throw new Error("Verifica le misure e il prezzo della voce.");
    return v;
  });
}

export function daComputo(voci: VoceEditor[]): QuoteItemPro[] {
  return voci.flatMap((v, i) => {
    const c = calcolaVoce(v);
    if (
      v.detrazione ||
      v.sicurezza ||
      v.daQuantificare ||
      v.opzionale ||
      c.errori.length ||
      !c.quantita ||
      !c.prezzo ||
      c.importo !== arrotondaDecimale(c.quantita * c.prezzo)
    )
      return [];
    const r: QuoteItemPro = {
      item_type: "service",
      item_category: "posa",
      name: v.descrizione,
      description: "",
      quantity: c.quantita,
      unit_price: c.prezzo,
      unit_of_measure: v.unita,
      discount_percent: 0,
      vat_rate: 0,
      sort_order: i,
      prezzo_acquisto: numeroEditor(v.costo),
      mostra_nel_pdf: true,
      is_optional: false,
      analisi_riga_id: v.id,
    };
    return [r];
  });
}
