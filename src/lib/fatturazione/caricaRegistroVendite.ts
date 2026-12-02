import { supabase } from "@/integrations/supabase/client";
import { importoConSegno, isDocumentoEmesso, isTipoVendita, type RigaVendite } from "./registroVendite";

type RigaProtetta = { origine: "nativa" | "importata"; dati: Record<string, unknown> };
const importoDisponibile = (value: unknown) =>
  (typeof value === "number" || typeof value === "string" && value.trim() !== "") &&
  Number.isFinite(Number(value)) && Number.isSafeInteger(Math.round(Number(value) * 100));

export async function caricaRegistroVendite(companyId: string): Promise<RigaVendite[]> {
  if (!companyId) throw new Error("Seleziona un'azienda per consultare il registro.");
  // Tutte le righe e le guardie condividono uno snapshot: pagine lette in
  // richieste diverse potrebbero saltare o duplicare fatture durante un import.
  const db = supabase as unknown as { rpc: (nome: string, argomenti: Record<string, unknown>) => PromiseLike<{ data: RigaProtetta[] | null; error: unknown }> };
  const { data: righe, error } = await db.rpc("fattura_registro_vendite_snapshot", { p_company: companyId });
  if (error) throw error;
  if (!Array.isArray(righe)) throw new Error("Registro vendite non disponibile: verifica i documenti.");
  return righe.map(({ origine, dati: d }) => {
    if (!d || typeof d !== "object" || !d.id || (origine !== "nativa" && origine !== "importata")) {
      throw new Error("Registro vendite non disponibile: verifica i documenti.");
    }
    const tipo = String((origine === "nativa" ? d.tipo : d.document_type) ?? "");
    const stato = String((origine === "nativa" ? d.stato : d.status) ?? "");
    const importi = origine === "nativa" ? [d.imponibile_totale, d.iva_totale, d.totale_documento, d.importo_pagato] : [d.subtotal, d.tax_amount, d.total, d.paid_amount];
    // NULL non dimostra un importo zero. Bozze e altri documenti restano
    // consultabili; un documento fiscale emesso incompleto sospende i totali.
    if (isTipoVendita(tipo) && isDocumentoEmesso(stato) && !importi.every(importoDisponibile)) {
      throw new Error("Importi del registro vendite da verificare.");
    }
    if (origine === "nativa") return {
      id: String(d.id), origine, numero: String(d.numero ?? ""), data_emissione: String(d.data_emissione ?? ""),
      data_scadenza: d.data_scadenza == null ? null : String(d.data_scadenza),
      tipo: String(d.tipo ?? ""), stato: String(d.stato ?? ""), sdi_stato: d.sdi_stato == null ? null : String(d.sdi_stato), anagrafica_id: d.anagrafica_id == null ? null : String(d.anagrafica_id),
      cliente_snapshot: (d.cliente_snapshot ?? {}) as RigaVendite["cliente_snapshot"],
      imponibile_totale: importoConSegno(String(d.tipo ?? ""), d.imponibile_totale),
      iva_totale: importoConSegno(String(d.tipo ?? ""), d.iva_totale),
      totale_documento: importoConSegno(String(d.tipo ?? ""), d.totale_documento),
      importo_pagato: importoConSegno(String(d.tipo ?? ""), d.importo_pagato),
    };
    return {
      id: String(d.id), origine, numero: String(d.invoice_number ?? ""), data_emissione: String(d.issue_date ?? ""), tipo,
      stato: String(d.status ?? ""), cliente_snapshot: { ragione_sociale: String(d.client_company_name ?? ""), partita_iva: String(d.client_vat_number ?? ""), codice_fiscale: String(d.client_fiscal_code ?? "") },
      imponibile_totale: importoConSegno(tipo, d.subtotal), iva_totale: importoConSegno(tipo, d.tax_amount),
      totale_documento: importoConSegno(tipo, d.total), importo_pagato: importoConSegno(tipo, d.paid_amount),
    };
  });
}
