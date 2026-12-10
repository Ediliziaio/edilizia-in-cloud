// Nota di Credito nativa su una fattura emessa IMPORTATA da un altro gestionale
// (Innovasol/Vulcano, 09/12/2026): la fattura originale non è una riga di
// `documenti_fiscali` ma di `invoices`/`invoice_lines` (vedi DettaglioFatturaImportata.tsx),
// quindi `creaNotaCredito()` — che legge solo `documenti_fiscali` — non la trova.
//
// Qui si costruisce la stessa bozza precompilata (stesso formato di ritorno di
// `creaNotaCredito`, consumato da EditorDocumento via `location.state.prefilled`),
// leggendo righe e cliente da `invoices`/`invoice_lines`. Il cliente si prova a
// riconciliare con un'anagrafica nativa completa (stessa funzione che l'hub
// «Fatture emesse» usa per recuperare i clienti dall'importazione); se non riesce
// (CF/P.IVA assenti o in conflitto) si parte comunque dai dati grezzi della fattura:
// l'utente completa indirizzo e codici nell'editor, come per qualunque bozza nativa
// incompleta — li controlla invia-sdi prima della trasmissione, non qui.
//
// La nota nasce SEMPRE nativa (documenti_fiscali): numero, SDI, invio sono quelli
// di qualunque fattura/NC di questo sistema. `fattura_esterna_origine_id` collega la
// nota alla fattura importata stornata (vista `documenti_fiscali_elenco_con_importate`,
// che sottrae questo storno dal residuo «da incassare» della fattura importata).

import { supabase } from "@/integrations/supabase/client";
import { riconciliaEmessa } from "@/lib/fatturazione/collegamentiImportate";
import type { ClienteSnapshot, DocumentoFiscale, RigaDocumento, RiepilogoIVA } from "@/types/fatturazione";

const COLONNE_FATTURA =
  "id, company_id, invoice_number, document_type, external_provider, client_company_name, client_vat_number, " +
  "client_fiscal_code, client_address, client_city, client_zip, client_country, client_pec, client_sdi_code, " +
  "payment_method, bank_iban, issue_date, total, " +
  "invoice_lines(id, description, quantity, unit, unit_price, discount_percent, tax_rate, tax_nature, line_net, line_tax, line_gross, product_code, sort_order)";

interface RigaImportata {
  id: string; description: string; quantity: number; unit: string | null; unit_price: number;
  discount_percent: number | null; tax_rate: number; tax_nature: string | null;
  line_net: number; line_tax: number; line_gross: number; product_code: string | null; sort_order: number | null;
}

interface FatturaImportata {
  id: string; company_id: string; invoice_number: string | null; document_type: string | null; external_provider: string | null;
  client_company_name: string | null; client_vat_number: string | null; client_fiscal_code: string | null;
  client_address: string | null; client_city: string | null; client_zip: string | null; client_country: string | null;
  client_pec: string | null; client_sdi_code: string | null;
  payment_method: string | null; bank_iban: string | null; issue_date: string; total: number | null;
  invoice_lines: RigaImportata[] | null;
}

const t = (v: unknown): string => String(v ?? "").trim();
const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/** Il cliente di un'anagrafica nativa, nella forma che il documento salva (stessa logica di EditorClienteSection). */
function snapshotDaAnagrafica(a: Record<string, unknown>): ClienteSnapshot {
  const tipoCliente = (a.tipo_cliente as ClienteSnapshot["tipo_cliente"]) ?? "B2B";
  const nome = a.nome as string | undefined;
  const cognome = a.cognome as string | undefined;
  const ragioneSociale = (a.ragione_sociale as string) || `${nome ?? ""} ${cognome ?? ""}`.trim();
  return {
    ragione_sociale: ragioneSociale,
    ...(tipoCliente === "B2C" && nome ? { nome } : {}),
    ...(tipoCliente === "B2C" && cognome ? { cognome } : {}),
    partita_iva: (a.partita_iva as string) || undefined,
    codice_fiscale: (a.codice_fiscale as string) || undefined,
    codice_sdi: (a.codice_sdi as string) || undefined,
    pec: (a.pec as string) || undefined,
    indirizzo_via: (a.indirizzo_via as string) || undefined,
    indirizzo_cap: (a.indirizzo_cap as string) || undefined,
    indirizzo_comune: (a.indirizzo_comune as string) || undefined,
    indirizzo_provincia: (a.indirizzo_provincia as string) || undefined,
    indirizzo_nazione: (a.indirizzo_nazione as string) ?? "IT",
    tipo_cliente: tipoCliente,
  };
}

/** Senza anagrafica collegabile: il cliente così com'è nella fattura importata, da completare nell'editor. */
function snapshotGrezzoDaImportata(f: FatturaImportata): ClienteSnapshot {
  const estero = t(f.client_country) && t(f.client_country).toUpperCase() !== "IT";
  const tipo_cliente: ClienteSnapshot["tipo_cliente"] = estero ? "Estero" : t(f.client_vat_number) ? "B2B" : "B2C";
  return {
    ragione_sociale: t(f.client_company_name),
    partita_iva: t(f.client_vat_number) || undefined,
    codice_fiscale: t(f.client_fiscal_code) || undefined,
    codice_sdi: t(f.client_sdi_code) || undefined,
    pec: t(f.client_pec) || undefined,
    indirizzo_via: t(f.client_address) || undefined,
    indirizzo_cap: t(f.client_zip) || undefined,
    indirizzo_comune: t(f.client_city) || undefined,
    indirizzo_nazione: t(f.client_country) || "IT",
    tipo_cliente,
  };
}

/** Il cliente della nota: prova a riconciliare/creare l'anagrafica nativa; se non riesce, i dati grezzi della fattura. */
async function risolviCliente(f: FatturaImportata): Promise<{ anagrafica_id?: string; snapshot: ClienteSnapshot }> {
  try {
    const esito = await riconciliaEmessa(f.company_id, f.id, true);
    if (esito.status === "ok" && esito.anagrafica_id) {
      const { data: anagrafica } = await supabase.from("anagrafiche_native" as never).select("*").eq("id", esito.anagrafica_id).maybeSingle();
      if (anagrafica) return { anagrafica_id: esito.anagrafica_id, snapshot: snapshotDaAnagrafica(anagrafica as unknown as Record<string, unknown>) };
    }
  } catch {
    // Riconciliazione non riuscita (CF/P.IVA assenti o in conflitto): si prosegue con i dati grezzi, come sotto.
  }
  return { snapshot: snapshotGrezzoDaImportata(f) };
}

/** Righe e riepilogo IVA della nota, dai dati ESATTI importati (non ricalcolati): stessa aritmetica già validata dal gestionale di origine. */
function righeERiepilogo(f: FatturaImportata): { righe: RigaDocumento[]; riepilogo_iva: RiepilogoIVA[] } {
  const righe: RigaDocumento[] = [...(f.invoice_lines ?? [])]
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
    .map((r, i) => ({
      id: crypto.randomUUID(), numero_linea: i + 1, codice_articolo: r.product_code ?? undefined, descrizione: r.description,
      quantita: Number(r.quantity), unita_misura: r.unit ?? "", prezzo_unitario: Number(r.unit_price),
      sconto_percentuale: r.discount_percent ? Number(r.discount_percent) : undefined,
      imponibile: Number(r.line_net), aliquota_iva: String(Number(r.tax_rate)),
      natura_iva: (r.tax_nature ?? undefined) as RigaDocumento["natura_iva"],
      imposta: Number(r.line_tax), totale_riga: Number(r.line_gross),
    }));
  const perAliquota = new Map<string, RiepilogoIVA>();
  for (const r of righe) {
    const chiave = `${r.aliquota_iva}|${r.natura_iva ?? ""}`;
    const v = perAliquota.get(chiave) ?? { aliquota: r.aliquota_iva, natura: r.natura_iva, imponibile: 0, imposta: 0, esigibilita: "I" as const };
    v.imponibile += r.imponibile;
    v.imposta += r.imposta;
    perAliquota.set(chiave, v);
  }
  return { righe, riepilogo_iva: [...perAliquota.values()] };
}

/**
 * Crea la bozza precompilata di una Nota di Credito nativa su una fattura emessa
 * importata. Stesso formato di ritorno di `creaNotaCredito()`: si passa a
 * `/azienda/documenti/nuovo?tipo=nota_credito` come `location.state.prefilled`.
 */
export async function creaNotaCreditoDaImportata(
  invoiceId: string,
  modalita: "totale" | "parziale"
): Promise<Partial<DocumentoFiscale>> {
  const { data, error } = await supabase.from("invoices").select(COLONNE_FATTURA).eq("id", invoiceId).maybeSingle();
  if (error || !data) throw new Error("Impossibile caricare la fattura importata originale");
  const f = data as unknown as FatturaImportata;

  if (f.document_type && ["credit_note", "TD04", "TD08", "proforma"].includes(f.document_type)) {
    throw new Error("Questo documento è già una nota di credito o una proforma: non si storna.");
  }

  // Residuo già coperto da un'altra nota (importata o nativa): la vista fa già la somma.
  const { data: elenco } = await supabase.from("documenti_fiscali_elenco_con_importate" as never)
    .select("totale_da_pagare").eq("id", invoiceId).eq("origine", "importata").maybeSingle();
  const residuo = Number((elenco as { totale_da_pagare?: number } | null)?.totale_da_pagare ?? f.total ?? 0);
  if (modalita === "totale" && residuo <= 0.01) {
    throw new Error("Su questa fattura c'è già una nota di credito che la copre per intero: usa lo storno parziale per il resto.");
  }

  const { anagrafica_id, snapshot } = await risolviCliente(f);
  const { righe, riepilogo_iva } = modalita === "totale" ? righeERiepilogo(f) : { righe: [], riepilogo_iva: [] };
  const imponibile_totale = riepilogo_iva.reduce((s, r) => s + r.imponibile, 0);
  const iva_totale = riepilogo_iva.reduce((s, r) => s + r.imposta, 0);
  const totale_documento = modalita === "totale" ? round2(imponibile_totale + iva_totale) : 0;
  const gestionale = f.external_provider ?? "un altro programma";

  return {
    tipo: "nota_credito",
    fattura_esterna_origine_id: f.id,
    anagrafica_id,
    cliente_snapshot: snapshot,
    righe,
    riepilogo_iva,
    subtotale: imponibile_totale,
    imponibile_totale,
    iva_totale,
    totale_documento,
    totale_da_pagare: totale_documento,
    esigibilita_iva: "I",
    metodo_pagamento_codice: (f.payment_method?.match(/^MP\d{2}$/) ? f.payment_method : undefined) as DocumentoFiscale["metodo_pagamento_codice"],
    iban_pagamento: f.bank_iban ?? undefined,
    note_documento: `Nota di Credito a storno ${modalita === "totale" ? "totale" : "parziale"} della fattura importata N° ${f.invoice_number ?? ""} del ${f.issue_date} (${gestionale}).`,
  };
}
