/**
 * Merge tag nei moduli vendita (Serramenti, Fotovoltaico, Ristrutturazione).
 *
 * I blocchi "Condizioni e termini legali" della libreria Template offerte usano
 * i tag {{cliente.nome_completo}}, {{azienda.ragione_sociale}}, {{cantiere.indirizzo}}…
 * Quando un modulo li importa nel proprio testo, il PDF del modulo deve
 * sostituirli con i dati del progetto: qui si riusa lo stesso composer della
 * edge generate-quote-pdf (file senza dipendenze Deno, importabile dal client).
 */
import { buildMergeContext, substituteMergeTags } from "../../supabase/functions/_shared/quoteTemplateComposer";
import { campiNonValidi, valoriPerIlDocumento } from "../../supabase/functions/_shared/campiContratto";
import { segnaCampiNonValidi } from "@/lib/fea/clausoleDelDocumento";

export interface DatiMergeModulo {
  companyName?: string | null;
  companyVat?: string | null;
  companyAddress?: string | null;
  companyEmail?: string | null;
  companyPhone?: string | null;
  clienteNome?: string | null;
  clienteCognome?: string | null;
  /** Preventivo cointestato: {{cliente.nome_completo}} diventa «Mario Rossi e Anna Bianchi». */
  cointestatario?: string | null;
  clienteEmail?: string | null;
  clienteTelefono?: string | null;
  clienteIndirizzo?: string | null;
  cantiereIndirizzo?: string | null;
  cantiereCitta?: string | null;
  numero?: string | null;
  totale?: number | string | null;
  /** Imponibile e IVA in euro: senza, {{preventivo.imponibile}} e {{preventivo.iva}} uscivano vuoti (22/12/2026). */
  imponibile?: number | null;
  iva?: number | null;
  /** Fino a quando vale l'offerta, per {{preventivo.scadenza}}. */
  scadenza?: string | null;
  /** I valori dei campi {{contratto.…}} per questo documento. Quelli che mancano escono come riga da riempire. */
  contrattoValori?: unknown;
  dataDocumento?: string | null;
  /** Testo "condizioni di pagamento" del modulo, per {{preventivo.piano_pagamenti}}. */
  pianoPagamenti?: string | null;
  /**
   * Modalità e fasi del pagamento come le stampa il documento (serramenti: schema e tappe della pagina economica).
   * Hanno la precedenza sul testo: l'Art. 4 le ripete uguali, invece di dire solo «come da condizioni concordate».
   */
  pagamentoModalita?: string | null;
  pagamentoFasi?: Array<{ label: string; percent: number; amount?: number | null }> | null;
}

/** Il giorno in cui l'offerta scade: la data del documento più i giorni di validità. Null se manca uno dei due. */
export function scadenzaDaGiorni(dal: string | null | undefined, giorni: number | null | undefined): string | null {
  const inizio = dal ? Date.parse(dal) : NaN;
  return Number.isFinite(inizio) && Number(giorni) > 0 ? new Date(inizio + Number(giorni) * 86_400_000).toISOString() : null;
}

export function applicaMergeTagModulo(testo: string | null | undefined, dati: DatiMergeModulo): string {
  if (!testo || !testo.includes("{{")) return testo ?? "";
  // Un campo vuoto esce come riga da riempire; una data impossibile no: chi manda in firma si ferma e la corregge.
  segnaCampiNonValidi(campiNonValidi(testo, dati.contrattoValori).map((c) => c.etichetta));
  const nomeCompleto = [[dati.clienteNome, dati.clienteCognome].filter(Boolean).join(" ").trim(), dati.cointestatario?.trim()]
    .filter(Boolean).join(" e ");
  const ctx = buildMergeContext({
    quote: {
      quote_number: dati.numero ?? "",
      client_name: nomeCompleto || undefined,
      client_email: dati.clienteEmail ?? "",
      client_phone: dati.clienteTelefono ?? "",
      // {{cliente.indirizzo}} è l'indirizzo del cliente; quello dei lavori è {{cantiere.indirizzo}}.
      // Una stringa vuota non è un indirizzo: si ricade sull'altro.
      client_address: dati.clienteIndirizzo || dati.cantiereIndirizzo || "",
      total: dati.totale ?? null,
      vat_amount: dati.iva ?? null,
      expires_at: dati.scadenza ?? null,
      created_at: dati.dataDocumento ?? new Date().toISOString(),
      payment_method: dati.pagamentoModalita ?? "",
      payment_phases: dati.pagamentoFasi ?? [],
    },
    company: {
      name: dati.companyName ?? "",
      vat_number: dati.companyVat ?? "",
      address: dati.companyAddress ?? "",
      email: dati.companyEmail ?? "",
      phone: dati.companyPhone ?? "",
    },
    contact: { first_name: dati.clienteNome ?? "", last_name: dati.clienteCognome ?? "", city: dati.cantiereCitta ?? "" },
    cantiere: { indirizzo: dati.cantiereIndirizzo || dati.clienteIndirizzo || "", citta: dati.cantiereCitta ?? "" },
    template: { payment_terms_text: dati.pianoPagamenti ?? "" },
  });
  // Già formattati per questo testo (importi, date, riga vuota): rimessi nel giro generale il «€» uscirebbe doppio.
  ctx.contratto = valoriPerIlDocumento(testo, dati.contrattoValori);
  return substituteMergeTags(testo, ctx);
}
