// Generato da node scripts/build-mcp-registro.mjs

// src/lib/fatturazione/registroVendite.ts
var CREDITI = /* @__PURE__ */ new Set(["TD04", "TD08", "nota_credito", "credit_note"]);
var TIPI_FATTURATO = ["fattura", "fattura_pa", "parcella", "fattura_accompagnatoria", "acconto_fattura", "acconto_parcella", "fattura_riepilogativa", "fattura_differita_b", "nota_debito"];
var VENDITE = /* @__PURE__ */ new Set([...TIPI_FATTURATO, "invoice", "debit_note", "TD01", "TD02", "TD03", "TD05", "TD06", "TD07", "TD09", "TD24", "TD25"]);
var isNotaCredito = (tipo) => CREDITI.has(tipo ?? "");
var isTipoVendita = (tipo) => VENDITE.has(tipo ?? "") || isNotaCredito(tipo);
var STATI_NON_EMESSI = /* @__PURE__ */ new Set(["bozza", "draft", "annullata", "annullato", "cancelled", "canceled", "void", "deleted", "rifiutata", "in_invio", "errore"]);
var isDocumentoScartatoSdi = (sdiStato) => sdiStato?.trim().toUpperCase() === "NS";
var isDocumentoEmesso = (stato, sdiStato) => !!stato && !STATI_NON_EMESSI.has(stato) && !isDocumentoScartatoSdi(sdiStato);
var statoConIncassiRilevabili = (stato, sdiStato) => isDocumentoEmesso(stato) || stato === "rifiutata" && isDocumentoScartatoSdi(sdiStato);
var valoreNumerico = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
var importoConSegno = (tipo, value) => isNotaCredito(tipo) ? -Math.abs(valoreNumerico(value)) : valoreNumerico(value);
function documentoNelRegistro(d) {
  if (!isTipoVendita(d.tipo) || !isDocumentoEmesso(d.stato, d.sdi_stato)) return false;
  if (d.imponibile_totale === null || d.iva_totale === null || d.totale_documento === null || d.importo_pagato === null) {
    throw new Error("Importi del registro vendite da verificare.");
  }
  return true;
}

// src/lib/fatturazione/normalizzaRegistroVendite.ts
function importoRegistro(tipo, value) {
  if (typeof value !== "number" && (typeof value !== "string" || value.trim() === "")) return null;
  const numero = Number(value);
  return Number.isSafeInteger(Math.round(numero * 100)) ? importoConSegno(tipo, numero) : null;
}
function normalizzaRegistroVendite(righe) {
  if (!Array.isArray(righe)) throw new Error("Registro vendite non disponibile: verifica i documenti.");
  return righe.map(({ origine, dati: d }) => {
    if (!d || typeof d !== "object" || !d.id || origine !== "nativa" && origine !== "importata") {
      throw new Error("Registro vendite non disponibile: verifica i documenti.");
    }
    const tipo = String((origine === "nativa" ? d.tipo : d.document_type) ?? "");
    const stato = String((origine === "nativa" ? d.stato : d.status) ?? "");
    const nativa = origine === "nativa";
    const riga = {
      id: String(d.id),
      origine,
      tipo,
      stato,
      numero: String((nativa ? d.numero : d.invoice_number) ?? ""),
      data_emissione: String((nativa ? d.data_emissione : d.issue_date) ?? ""),
      cliente_snapshot: nativa ? d.cliente_snapshot ?? {} : {
        ragione_sociale: String(d.client_company_name ?? ""),
        partita_iva: String(d.client_vat_number ?? ""),
        codice_fiscale: String(d.client_fiscal_code ?? "")
      },
      imponibile_totale: importoRegistro(tipo, nativa ? d.imponibile_totale : d.subtotal),
      iva_totale: importoRegistro(tipo, nativa ? d.iva_totale : d.tax_amount),
      totale_documento: importoRegistro(tipo, nativa ? d.totale_documento : d.total),
      importo_pagato: importoRegistro(tipo, nativa ? d.importo_pagato : d.paid_amount)
    };
    if (nativa) {
      riga.data_scadenza = d.data_scadenza == null ? null : String(d.data_scadenza);
      riga.sdi_stato = d.sdi_stato == null ? null : String(d.sdi_stato);
      riga.anagrafica_id = d.anagrafica_id == null ? null : String(d.anagrafica_id);
    }
    const emessa = documentoNelRegistro(riga);
    if (!emessa && nativa && isTipoVendita(tipo) && !isNotaCredito(tipo) && statoConIncassiRilevabili(stato, riga.sdi_stato) && riga.importo_pagato === null) {
      throw new Error("Importi del registro vendite da verificare.");
    }
    return riga;
  });
}

// src/lib/fatturazione/statisticheVendite.ts
var arrotonda = (v) => Math.round(v * 100) / 100;
function fatturatoPeriodo(docs, inizio, fineEsclusa) {
  const emesse = docs.filter((d) => documentoNelRegistro(d) && d.data_emissione >= inizio && d.data_emissione < fineEsclusa);
  return {
    imponibile: arrotonda(emesse.reduce((s, d) => s + d.imponibile_totale, 0)),
    fatture: emesse.filter((d) => !isNotaCredito(d.tipo)).length
  };
}
export {
  fatturatoPeriodo,
  normalizzaRegistroVendite
};
