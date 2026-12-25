import { documentoNelRegistro, importoConSegno, isNotaCredito, isTipoVendita, statoConIncassiRilevabili, type RigaVendite } from "./registroVendite";

export type RigaProtetta = { origine: "nativa" | "importata"; dati: Record<string, unknown> };
function importoRegistro(tipo: string, value: unknown): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || value.trim() === "")) return null;
  const numero = Number(value);
  return Number.isSafeInteger(Math.round(numero * 100)) ? importoConSegno(tipo, numero) : null;
}

export function normalizzaRegistroVendite(righe: RigaProtetta[] | null): RigaVendite[] {
  if (!Array.isArray(righe)) throw new Error("Registro vendite non disponibile: verifica i documenti.");
  return righe.map(({ origine, dati: d }) => {
    if (!d || typeof d !== "object" || !d.id || (origine !== "nativa" && origine !== "importata")) {
      throw new Error("Registro vendite non disponibile: verifica i documenti.");
    }
    const tipo = String((origine === "nativa" ? d.tipo : d.document_type) ?? "");
    const stato = String((origine === "nativa" ? d.stato : d.status) ?? "");
    const nativa = origine === "nativa";
    const riga: RigaVendite = {
      id: String(d.id), origine, tipo, stato,
      numero: String((nativa ? d.numero : d.invoice_number) ?? ""),
      data_emissione: String((nativa ? d.data_emissione : d.issue_date) ?? ""),
      cliente_snapshot: nativa ? (d.cliente_snapshot ?? {}) as RigaVendite["cliente_snapshot"] : {
        ragione_sociale: String(d.client_company_name ?? ""),
        partita_iva: String(d.client_vat_number ?? ""),
        codice_fiscale: String(d.client_fiscal_code ?? ""),
      },
      imponibile_totale: importoRegistro(tipo, nativa ? d.imponibile_totale : d.subtotal),
      iva_totale: importoRegistro(tipo, nativa ? d.iva_totale : d.tax_amount),
      totale_documento: importoRegistro(tipo, nativa ? d.totale_documento : d.total),
      importo_pagato: importoRegistro(tipo, nativa ? d.importo_pagato : d.paid_amount),
    };
    if (nativa) {
      riga.data_scadenza = d.data_scadenza == null ? null : String(d.data_scadenza);
      riga.sdi_stato = d.sdi_stato == null ? null : String(d.sdi_stato);
      riga.anagrafica_id = d.anagrafica_id == null ? null : String(d.anagrafica_id);
    }
    // Valida gli emessi prima di restituire righe da cui calcolare totali.
    // Lo scarto SDI lascia comunque osservabili gli incassi della nativa.
    const emessa = documentoNelRegistro(riga);
    if (!emessa && nativa && isTipoVendita(tipo) && !isNotaCredito(tipo) && statoConIncassiRilevabili(stato, riga.sdi_stato) && riga.importo_pagato === null) {
      throw new Error("Importi del registro vendite da verificare.");
    }
    return riga;
  });
}
