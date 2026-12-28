/**
 * Dal preventivo con computo alla commessa (29/10/2026). La commessa nuova si
 * precompila da un preventivo (`CreateOrder?quote_id=`, `useQuotePrefill`):
 * cliente, righe e rate. Il computo ha già la sua riga in `quotes` (la stessa
 * della firma online, `modulo:computo:<bozza>`); qui la si prepara se manca e
 * le si danno le voci del computo come `quote_items` e il piano dei pagamenti
 * come `payment_phases`. Poi si apre la commessa, da rivedere prima di salvare.
 *
 * Un preventivo già firmato non si riscrive: il firmato è il contratto. Se le
 * sue righe ci sono già si usano quelle; se mancano serve una riconciliazione
 * esplicita: inserirle qui farebbe ricalcolare il documento già deciso.
 */
import { supabase } from "@/integrations/supabase/client";
import { getModuleQuote, NumeroOccupatoError, nuovoNumeroPreventivo, preparaDatiModuleQuote, type ModuleQuoteInput } from "@/lib/moduli/quoteBridge";
import type { Json } from "@/integrations/supabase/types";
import { esitoOffertaModulo } from "@/lib/moduli/esitoOffertaModulo";
import { arrotondaDecimale, calcolaVoce, ePercentuale, numeroEditor, type BozzaComputo } from "./editorNativo";
import { aliquotaVoce } from "./ivaComputo";

export { NumeroOccupatoError };

export const MODULO_COMPUTO = "computo";

export type DatiCommessaComputo = {
  companyId: string; userId: string; draftId: string;
  /** Le voci del documento: senza opzionali e senza capitoli spenti. */
  bozza: BozzaComputo;
  subtotal: number; vatAmount: number; total: number; aliquotaIva: number | null;
  /** L'IVA divisa per aliquota, quando qualche voce ha la sua. */
  righeIva?: { aliquota: number; imponibile: number; iva: number }[];
  rate: RataPerCommessa[];
  validityDays: number;
  /** Chi vede i costi: il costo stimato diventa il prezzo d'acquisto della riga. */
  conCosti: boolean;
  generaPdf: () => Promise<Blob>;
  /** Recapiti e tipo scelti nel dialogo d'invio. */
  recapitiFirma?: Pick<ModuleQuoteInput, "clientEmail" | "clientPhone" | "clientTipo" | "clientCompany" | "clientVat">;
};

/**
 * Le righe del preventivo dalle voci del computo: una riga per voce, prezzi già scontati di riga a zero.
 * Il costo della voce, se manca, lo prende il database dal listino aziendale col codice (`codice_prezzario`).
 */
export function righeDaComputo(d: Pick<DatiCommessaComputo, "bozza" | "aliquotaIva" | "conCosti" | "companyId">, quoteId?: string) {
  const fase = nomiFase(d.bozza.voci.map((v) => v.capitolo.trim() || "Lavorazioni"));
  return d.bozza.voci.map((v, k) => {
    const c = calcolaVoce(v);
    const [nome, ...resto] = v.descrizione.trim().split("\n");
    const costo = d.conCosti ? numeroEditor(v.costo ?? "") : null;
    // Una voce in percentuale («30 % di 21.174,63 €») vale quantità × prezzo / 100. La riga del
    // preventivo moltiplica e basta: a Genzano 6.352,39 € diventavano 635.238,90 € (17/11/2026).
    // Si scrive a corpo, con l'importo giusto, e la base resta nella descrizione.
    const percento = ePercentuale(v.unita) && c.importo !== null;
    // A corpo il prezzo vale una volta sola: la quantità dichiarata resta nella descrizione. Prima finiva nella riga e
    // moltiplicava importo e costo; una voce a corpo senza quantità valeva zero (28/12/2026).
    const corpo = !percento && v.progressione_dati?.basePrezzo === "corpo";
    const notaCorpo = corpo && c.quantita !== null && Math.abs(c.quantita) !== 1
      ? `A corpo, per ${Math.abs(c.quantita).toLocaleString("it-IT", { maximumFractionDigits: 3 })} ${v.unita}`.trim() : null;
    const notaPercento = percento ? `${c.prezzo ?? 0}% di ${(Math.abs(c.quantita ?? 0)).toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €` : null;
    return {
      quote_id: quoteId, company_id: d.companyId, item_type: "service", item_category: "posa",
      name: (nome || "Lavorazione").slice(0, 500), description: [resto.join("\n").trim(), notaPercento, notaCorpo].filter(Boolean).join("\n") || null,
      quantity: percento ? (c.importo! < 0 ? -1 : 1) : corpo ? (v.detrazione || (c.quantita ?? 0) < 0 ? -1 : 1) : (c.quantita ?? 0),
      unit_price: percento ? Math.abs(c.importo!) : (c.prezzo ?? 0),
      unit_of_measure: percento || corpo ? "a corpo" : (v.unita || null), vat_rate: aliquotaVoce(v, d.aliquotaIva),
      discount_percent: 0, sort_order: k, is_optional: false, mostra_nel_pdf: true,
      codice_prezzario: v.tariffa.trim() || null,
      // Anche il costo di una percentuale è una percentuale della stessa base, e la riga è diventata «1 a corpo».
      prezzo_acquisto: percento && costo !== null ? arrotondaDecimale(Math.abs(c.quantita ?? 0) * costo / 100) : costo,
      // Il capitolo fa la fase della commessa, la voce la sua sottofase (crea_commessa_preventivo_atomic, 31/10/2026).
      custom_field_values: { computo: { capitolo: fase(v.capitolo.trim() || "Lavorazioni") } },
    };
  });
}

/**
 * Il nome della fase dal capitolo: «ECO · IMPIANTO TERMICO» diventa «IMPIANTO TERMICO» se nel
 * preventivo non c'è un altro capitolo con lo stesso nome (la super-categoria serve solo a
 * distinguere i lavori dagli oneri tecnici, quando ci sono entrambi).
 */
export function nomiFase(capitoli: string[]): (capitolo: string) => string {
  const corto = (c: string) => { const i = c.indexOf(" · "); return i > 0 ? c.slice(i + 3) : c; };
  const quanti = new Map<string, Set<string>>();
  for (const c of capitoli) { const k = corto(c); quanti.set(k, (quanti.get(k) ?? new Set()).add(c)); }
  return (c) => (quanti.get(corto(c))?.size === 1 ? corto(c) : c);
}

/** Una rata del computo come arriva qui: col momento del cantiere, non più solo con la percentuale. */
export type RataPerCommessa = {
  descrizione: string; percentuale: number | null; importo: number | null;
  /** Rata a misura: l'importo vero lo dirà il verbale SAL. */
  aMisura: boolean;
  /** Evento di `lib/orders/rateEventi` e, per un SAL, il suo numero. */
  evento: string; numero: number | null;
  /** Per «al X% dei lavori» e «a completamento di una fase»: la condizione scritta nel contratto. */
  soglia: number | null; fase: string | null;
  /** Termine di pagamento: giorni data fattura e fine mese. */
  termineGiorni: number; termineFineMese: boolean;
};

/**
 * Le rate del piano come fasi di pagamento del preventivo: l'ultima è il saldo.
 * Dall'11/11/2026 portano anche il momento d'incasso (`evento`, `numero`), che la commessa
 * trasforma in `trigger_evento` e in una data attesa vera invece che inventata: prima
 * diventavano tutte «acconto», tranne l'ultima, e un «al SAL 2» non era più riconoscibile.
 */
export function fasiDaRate(rate: DatiCommessaComputo["rate"]) {
  return rate.map((r, k) => ({
    label: r.descrizione,
    type: k === rate.length - 1 && rate.length > 1 ? "balance" : "deposit",
    percent: r.percentuale ?? 0,
    amount: r.importo ?? 0,
    evento: r.evento,
    numero: r.numero,
    soglia: r.soglia ?? undefined,
    fase: r.fase ?? undefined,
    termine_giorni: r.termineGiorni || undefined,
    termine_fine_mese: r.termineFineMese || undefined,
    /** Una rata a misura nasce con la stima: il verbale SAL la corregge. */
    a_misura: r.aMisura || undefined,
  }));
}

/** Il computo è la fonte del prezzo concordato, già al netto dello sconto.
 * La quote di collegamento usa il prezzo a corpo: percentuali equivalenti
 * arrotondate a due decimali perderebbero centesimi con sconti fissi/sicurezza.
 * Le voci e i costi restano separati; il PDF originale conserva il dettaglio.
 */
export function prezzoConcordatoComputo(d: Pick<DatiCommessaComputo, "subtotal" | "vatAmount" | "total" | "aliquotaIva" | "righeIva">) {
  const netto = arrotondaDecimale(d.subtotal);
  if ((d.righeIva?.length ?? 0) > 1) return prezzoConIvaMista(d, netto);
  const aliquota = d.righeIva?.[0]?.aliquota ?? d.aliquotaIva ?? 0;
  const iva = arrotondaDecimale(netto * aliquota / 100);
  if (![d.subtotal, d.vatAmount, d.total, aliquota].every(Number.isFinite) || netto < 0 || aliquota < 0
      || Math.abs(iva - d.vatAmount) > 0.005 || Math.abs(netto + iva - d.total) > 0.005) {
    throw new Error("Gli importi del computo non sono riconciliati: verifica imponibile, IVA e totale prima di creare la commessa.");
  }
  return {
    prezzo_manuale: netto > 0 ? netto : null,
    prezzo_manuale_iva_pct: aliquota,
    // Il trigger usa il prezzo manuale solo se positivo: a zero si azzerano
    // le righe con il 100%, senza trasformare zero in un valore mancante.
    discount_percent: netto === 0 ? 100 : 0,
  };
}

/**
 * Con più aliquote il prezzo resta sulle righe, ognuna con la sua IVA: è il database a sommarle per aliquota
 * (do_recalculate_quote_totals), e `conguagliPerAliquota` le porta agli imponibili del documento.
 */
function prezzoConIvaMista(d: Pick<DatiCommessaComputo, "vatAmount" | "total" | "righeIva">, netto: number) {
  const somma = (k: "imponibile" | "iva") => arrotondaDecimale((d.righeIva ?? []).reduce((s, r) => s + r[k], 0));
  if (Math.abs(somma("imponibile") - netto) > 0.005 || Math.abs(somma("iva") - d.vatAmount) > 0.005 || Math.abs(netto + d.vatAmount - d.total) > 0.005) {
    throw new Error("Gli importi del computo non sono riconciliati: verifica imponibile, IVA e totale prima di creare la commessa.");
  }
  return { prezzo_manuale: null as number | null, prezzo_manuale_iva_pct: null as number | null, discount_percent: 0 };
}

/**
 * Le righe del preventivo hanno prezzi a due decimali e nessuno sconto: la differenza con l'imponibile di ogni
 * aliquota (lo sconto del passo Economia, i centesimi) si scrive come riga a corpo, con la stessa IVA.
 */
export function conguagliPerAliquota(righe: ReturnType<typeof righeDaComputo>, righeIva: DatiCommessaComputo["righeIva"]): ReturnType<typeof righeDaComputo> {
  if ((righeIva?.length ?? 0) < 2) return [];
  return righeIva!.flatMap((r) => {
    const righeSue = righe.filter((x) => x.vat_rate === r.aliquota);
    const somma = righeSue.reduce((s, x) => s + arrotondaDecimale(arrotondaDecimale(x.quantity) * arrotondaDecimale(x.unit_price)), 0);
    const differenza = arrotondaDecimale(r.imponibile - somma);
    if (!differenza || !righeSue.length) return [];
    return [{
      ...righeSue[righeSue.length - 1], name: differenza < 0 ? "Sconto" : "Arrotondamento", description: `Sulle voci con IVA ${r.aliquota.toLocaleString("it-IT")}%`,
      quantity: 1, unit_price: differenza, unit_of_measure: "a corpo", codice_prezzario: null as string | null, prezzo_acquisto: null as number | null,
    }];
  }).map((r, k) => ({ ...r, sort_order: righe.length + k }));
}

/**
 * La ritenuta del piano come la legge la commessa (orders.ritenuta_garanzia, 15/11/2026): passa dal preventivo
 * (quotes.ritenuta_garanzia) alla commessa quando la commessa riceve il preventivo. Vuota = nessuna ritenuta.
 */
export function ritenutaPerCommessa(r: { percentuale?: string; su?: string; svincolo?: string; mesi?: number } | null | undefined) {
  const pct = Number(String(r?.percentuale ?? "").trim().replace(",", "."));
  if (!r || !(pct > 0) || pct > 100) return null;
  return { percentuale: pct, su: r.su === "tutte" ? "tutte" : "sal", svincolo: r.svincolo === "mesi" ? "mesi" : "collaudo", mesi: Number.isFinite(r.mesi) ? r.mesi : 12 };
}

/**
 * Il preventivo nasce col numero scritto nel computo (28/12/2026: prima ne prendeva un altro, e il cliente leggeva
 * OFF-2026-043 sul PDF e 044 nell'elenco). Se è occupato lancia `NumeroOccupatoError` col numero nuovo.
 */
export async function preparaCommessaDaComputo(d: DatiCommessaComputo): Promise<string> {
  const prezzoConcordato = prezzoConcordatoComputo(d);
  const esistente = await getModuleQuote(d.companyId, MODULO_COMPUTO, d.draftId);
  if (esistente && esitoOffertaModulo(esistente)) {
    const { count, error } = await supabase.from("quote_items").select("id", { count: "exact", head: true }).eq("quote_id", esistente.id);
    if (error) throw new Error("Non riesco a leggere le righe del preventivo: riprova.");
    if ((count ?? 0) > 0) return esistente.id;
    throw new Error("Il preventivo già deciso non ha righe trasferibili. Verifica il documento originale prima di preparare la commessa.");
  }
  const voci = righeDaComputo(d);
  const righe = [...voci, ...conguagliPerAliquota(voci, d.righeIva)];
  if (!righe.length) throw new Error("Aggiungi almeno una lavorazione.");
  const { quoteNumber, patch: datiModulo } = await preparaDatiModuleQuote({
    companyId: d.companyId, userId: d.userId, moduleKey: MODULO_COMPUTO, progettoId: d.draftId,
    titolo: d.bozza.titolo.trim() || "Preventivo con computo", clientName: d.bozza.committente.trim() || "Cliente",
    clientEmail: d.bozza.clienteEmail || null, clientPhone: d.bozza.clienteTelefono || null,
    subtotal: d.subtotal, vatAmount: d.vatAmount, total: d.total, validityDays: d.validityDays, pdfBlob: await d.generaPdf(),
    numeroDocumento: d.bozza.numero,
    ...d.recapitiFirma,
  }, esistente, crypto.randomUUID());
  const testata: Record<string, Json | undefined> = {
    ...datiModulo, ...prezzoConcordato, quote_number: quoteNumber, payment_phases: fasiDaRate(d.rate),
    ritenuta_garanzia: ritenutaPerCommessa(d.bozza.pianoPagamenti?.ritenuta),
    // I tre collegamenti sono uuid nel database ma stringhe vuote nella bozza finché nessuno li sceglie,
    // e almeno due lo sono sempre (il cliente viene o dal CRM o dall'anagrafica). Una stringa vuota dentro
    // la testata fa fallire tutta la RPC con 22P02 «invalid input syntax for type uuid: ""»: la chiave va
    // omessa, e la funzione tiene quella già salvata (coalesce). Regressione del 23/11/2026, vista il 26/11.
    contact_id: d.bozza.clienteId || undefined, customer_id: d.bozza.clienteAnagraficaId || undefined,
    opportunity_id: d.bozza.opportunitaId || undefined, client_address: d.bozza.indirizzo.trim() || undefined,
  };
  const cf = d.bozza.clienteCodiceFiscale?.replace(/\s+/g, "").toUpperCase();
  const piva = d.bozza.clientePartitaIva?.replace(/\s+/g, "").toUpperCase().replace(/^IT/, "");
  if (cf) testata.client_fiscal_code = cf;
  const tipoCliente = d.bozza.clienteTipo === "pa" && d.recapitiFirma?.clientTipo === "azienda"
    ? "pa" : d.recapitiFirma?.clientTipo ?? d.bozza.clienteTipo;
  if (tipoCliente) testata.client_tipo = tipoCliente;
  if (!d.recapitiFirma && (tipoCliente === "azienda" || tipoCliente === "pa")) {
    if (piva) testata.client_vat_number = piva;
    if (d.bozza.committente.trim()) testata.client_company = d.bozza.committente.trim();
  }
  const { data, error } = await supabase.rpc("prepara_commessa_computo_atomic", {
    p_azienda: d.companyId, p_computo: d.draftId, p_testata: testata, p_righe: righe,
  });
  // Occupato da un preventivo che chi lavora non può vedere, o preso un attimo fa: lo dice solo il database.
  if (!esistente && error?.code === "23505" && error.message.includes("number")) throw new NumeroOccupatoError(await nuovoNumeroPreventivo(d.companyId));
  if (error || !data) throw new Error(error?.message ?? "Il preventivo per la commessa non è stato salvato.");
  return data;
}
