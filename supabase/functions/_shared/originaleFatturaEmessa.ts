import type { FatturaLetta } from "./fatturapaReader.ts";

const testo = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, " ").toUpperCase();
const ugualeNumero = (a: unknown, b: number, tolleranza = 0.000001) => a != null && a !== "" && Number.isFinite(Number(a)) && Math.abs(Number(a) - b) <= tolleranza;

interface OriginaliClient {
  storage: { from(bucket: string): {
    upload(path: string, file: Blob, options: { upsert: boolean }): PromiseLike<{ error: unknown }>;
    remove(paths: string[]): PromiseLike<{ error: unknown }>;
  } };
}

/** Collegare un originale allo storico non deve introdurre una fattura diversa con lo stesso numero. */
export function originaleCorrispondeAllaFattura(archiviata: Record<string, unknown>, letta: FatturaLetta, righe: Record<string, unknown>[], consentiSenzaRighe = false): boolean {
  if (archiviata.invoice_number !== letta.numero || String(archiviata.issue_date).slice(0, 10) !== letta.data ||
    archiviata.document_type !== letta.documentType) return false;
  if (!ugualeNumero(archiviata.subtotal, letta.imponibile, 0.005) || !ugualeNumero(archiviata.tax_amount, letta.imposta, 0.005) || !ugualeNumero(archiviata.total, letta.totale, 0.005)) return false;
  for (const [campo, valore] of [
    ["client_company_name", letta.cliente.nome], ["client_fiscal_code", letta.cliente.cf],
    ["client_vat_number", letta.cliente.piva], ["client_address", letta.cliente.indirizzo],
    ["client_city", letta.cliente.citta], ["client_zip", letta.cliente.cap],
    ["client_country", letta.cliente.paese], ["client_pec", letta.cliente.pec], ["client_sdi_code", letta.cliente.sdi],
    ["due_date", letta.scadenza], ["payment_method", letta.modalitaPagamento], ["bank_iban", letta.iban],
  ] as const) {
    if (testo(archiviata[campo]) && testo(archiviata[campo]) !== testo(valore)) return false;
  }
  if (testo(archiviata.condizioni_pagamento) !== testo(letta.condizioniPagamento)) return false;
  const rate = archiviata.piano_pagamento == null ? [] : archiviata.piano_pagamento;
  if (!Array.isArray(rate) || rate.length !== letta.rate.length) return false;
  if (!rate.every((r, i) => {
    if (!r || typeof r !== "object") return false;
    const attesa = letta.rate[i];
    const importo = (r as Record<string, unknown>).importo;
    return testo((r as Record<string, unknown>).scadenza) === testo(attesa.scadenza)
      && (attesa.importo == null ? importo == null : ugualeNumero(importo, attesa.importo, 0.005))
      && testo((r as Record<string, unknown>).modalita) === testo(attesa.modalita)
      && testo((r as Record<string, unknown>).iban) === testo(attesa.iban);
  })) return false;
  // Una testata senza righe non permette di provare la corrispondenza: niente collegamento automatico.
  if (righe.length !== letta.righe.length || (righe.length === 0 && !consentiSenzaRighe)) return false;
  const ordinate = [...righe].sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0));
  return ordinate.every((r, i) => {
    const l = letta.righe[i];
    return testo(r.description) === testo(l.description) && testo(r.product_code) === testo(l.product_code) &&
      testo(r.unit) === testo(l.unit) && testo(r.tax_nature) === testo(l.tax_nature) &&
      ugualeNumero(r.quantity, l.quantity) && ugualeNumero(r.unit_price, l.unit_price) &&
      ugualeNumero(r.tax_rate, l.tax_rate) && ugualeNumero(r.discount_percent, l.discount_percent) &&
      ugualeNumero(r.line_net, l.line_net, 0.005) && ugualeNumero(r.line_tax, l.line_tax, 0.005) && ugualeNumero(r.line_gross, l.line_gross, 0.005);
  });
}

/** File nuovo e non sovrascrivibile, nella cartella privata dell'azienda. */
export async function archiviaOriginaleEmessa(client: OriginaliClient, companyId: string, originale: Uint8Array, nome?: unknown): Promise<string> {
  const id = crypto.randomUUID();
  const firmato = originale[0] === 0x30;
  const valido = typeof nome === "string" && /^[a-z]{2}[a-z0-9]{2,28}_[a-z0-9]{1,5}\.xml(?:\.p7m)?$/i.test(nome)
    && firmato === /\.p7m$/i.test(nome);
  const file = valido ? id + "/" + nome : id + (firmato ? ".xml.p7m" : ".xml");
  const percorso = `${companyId}/emesse-importate/${file}`;
  const { error } = await client.storage.from("fatture-xml").upload(percorso,
    new Blob([new Uint8Array(originale)], { type: originale[0] === 0x30 ? "application/pkcs7-mime" : "application/xml" }), { upsert: false });
  if (error) throw new Error("Impossibile conservare il file originale della fattura. Riprova: nessuna nuova fattura è stata registrata.");
  return `fatture-xml/${percorso}`;
}

/** Soltanto il file appena creato da questa richiesta, se il collegamento DB fallisce. */
export async function scartaOriginaleNonCollegato(client: OriginaliClient, riferimento: string): Promise<void> {
  try { await client.storage.from("fatture-xml").remove([riferimento.slice("fatture-xml/".length)]); }
  catch { /* Il recupero del file orfano non deve nascondere l'errore di salvataggio. */ }
}
