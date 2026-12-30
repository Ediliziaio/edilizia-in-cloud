/**
 * quoteBridge — collega i preventivi dei MODULI (rst/tet/bgn/…) al ciclo di
 * chiusura dei preventivi classici SENZA duplicarne l'infrastruttura.
 *
 * Prima il preventivo di un modulo nasceva e moriva in un PDF scaricato:
 * niente invio tracciato, niente firma, niente reminder. Il bridge crea (o
 * aggiorna) una riga `quotes` "ombra" del progetto modulo:
 *   - PDF caricato su storage `quote-pdfs` → la pagina pubblica di firma lo
 *     mostra così com'è (quote-sign action=view ritorna il signed URL);
 *   - chiave di collegamento = quotes.source: "modulo:<key>:<progetto_id>"
 *     (colonna testo libera, zero migration; upsert per-progetto);
 *   - da lì il flusso ESISTENTE fa tutto: send-quote-signature (email +
 *     signature_token + status 'inviata'), quote-sign (view/sign/refuse),
 *     quote-expiry-reminder (cron sui preventivi 'inviata' in scadenza).
 */
import { supabase } from "@/integrations/supabase/client";
import { messaggioDaErroreFirma } from "@/lib/preventivi/offertaPubblica";
import { FRASI_OFFERTA_MODULO, esitoOffertaModulo } from "@/lib/moduli/esitoOffertaModulo";

export interface ModuleQuoteInput {
  companyId: string;
  userId: string;
  /** Chiave modulo (rst, tetti, bagni, clm, ele, idr, pav, pis, sr). */
  moduleKey: string;
  progettoId: string;
  titolo: string;
  clientName: string;
  clientEmail?: string | null;
  clientPhone?: string | null;
  /** Chi firma: «azienda» porta ragione sociale e partita IVA nel preventivo, e la firma diventa B2B
   *  (niente recesso di 14 giorni). Assente: i dati del preventivo restano come sono. */
  clientTipo?: "privato" | "azienda";
  clientCompany?: string | null;
  clientVat?: string | null;
  /** Totali già calcolati dal wizard (il PDF resta la fonte di dettaglio). */
  subtotal: number;
  vatAmount: number;
  total: number;
  validityDays: number;
  pdfBlob: Blob;
  /** Il numero già scritto sul documento: il preventivo prende quello. Se è occupato: `NumeroOccupatoError`. */
  numeroDocumento?: string | null;
}

export interface ModuleQuoteRow {
  id: string;
  quote_number: string;
  status: string;
  signature_token: string | null;
  sent_at: string | null;
  viewed_at: string | null;
  signed_at: string | null;
  expires_at: string | null;
  /** Quando l'ha rifiutato il cliente; vuoto se il «perso» è stato segnato a mano. */
  refused_at?: string | null;
  /** Come è stato firmato: digitale, online, su carta. */
  firma_modo?: string | null;
}

export function moduleSourceTag(moduleKey: string, progettoId: string): string {
  return `modulo:${moduleKey}:${progettoId}`;
}

/**
 * La riga di `quotes` è solo il documento di firma di un preventivo di modulo:
 * il preventivo vero (voci, prezzi, commessa) sta nella tabella del modulo.
 * Non va elencata né convertita come un preventivo classico.
 */
export function eRigaDiModulo(source: string | null | undefined): boolean {
  return typeof source === "string" && source.startsWith("modulo:");
}

/** Chiave del bridge → pagina del modulo (le stesse chiavi di fea-completa-firma). */
const PAGINE_MODULO: Record<string, { nome: string; base: string }> = {
  rst: { nome: "Ristrutturazione", base: "/azienda/ristrutturazione" },
  bagni: { nome: "Bagni", base: "/azienda/bagni" },
  tetti: { nome: "Tetti", base: "/azienda/tetti" },
  clm: { nome: "Climatizzazione", base: "/azienda/climatizzazione" },
  ele: { nome: "Elettrico", base: "/azienda/elettrico" },
  idr: { nome: "Termoidraulico", base: "/azienda/termoidraulico" },
  pav: { nome: "Pavimenti", base: "/azienda/pavimenti" },
  pis: { nome: "Piscine", base: "/azienda/piscine" },
  sr: { nome: "Serramenti", base: "/azienda/serramenti" },
};

/** Il preventivo del modulo a cui appartiene la riga (null se non è una riga di modulo). */
export function preventivoDelModulo(source: string | null | undefined): { nome: string; href: string } | null {
  const trovato = /^modulo:([a-z]+):([0-9a-f-]{36})$/.exec(String(source ?? ""));
  const pagina = trovato ? PAGINE_MODULO[trovato[1]] : undefined;
  return trovato && pagina ? { nome: pagina.nome, href: `${pagina.base}/${trovato[2]}/modifica` } : null;
}

/** Quote collegata al progetto modulo (null se mai preparata). */
export async function getModuleQuote(
  companyId: string,
  moduleKey: string,
  progettoId: string,
): Promise<ModuleQuoteRow | null> {
  const { data, error } = await supabase
    .from("quotes")
    .select("id, quote_number, status, sent_at, viewed_at, signed_at, expires_at, refused_at, firma_modo")
    .eq("company_id", companyId)
    .eq("source", moduleSourceTag(moduleKey, progettoId))
    .maybeSingle();
  if (error) throw new Error(error.message);
  // Il link di firma viene richiesto su azione esplicita tramite resolveModuleSignatureLink.
  return data ? { ...data, signature_token: null } as ModuleQuoteRow : null;
}

/**
 * Crea o aggiorna la quote-ombra del progetto: carica il PDF corrente su
 * storage (sovrascrive: il cliente vede sempre l'ultima versione fino alla
 * firma) e sincronizza titolo/cliente/totali/scadenza.
 */
export async function upsertModuleQuote(input: ModuleQuoteInput): Promise<ModuleQuoteRow> {
  const tag = moduleSourceTag(input.moduleKey, input.progettoId);

  // 0. PRIMA di toccare PDF e totali: un'offerta già decisa non si riscrive. Il controllo
  //    stava dopo il caricamento: il PDF firmato (stesso percorso per progetto, con
  //    `upsert`) veniva sovrascritto e poi si rifiutava; un'offerta RIFIUTATA riceveva PDF,
  //    totali e scadenza nuovi e solo dopo send-quote-signature rispondeva 409.
  const existing = await getModuleQuote(input.companyId, input.moduleKey, input.progettoId);
  const esito = esitoOffertaModulo(existing);
  if (esito) throw new Error(FRASI_OFFERTA_MODULO[esito]);
  const { quoteNumber, patch } = await preparaDatiModuleQuote(input, existing);

  if (existing) {
    // Nato classico e portato nel preventivatore, con lo stesso id o collegato a una copia che c'era già: le voci
    // di prima non seguono le modifiche e il cliente le vedrebbe nella pagina di firma accanto al totale nuovo.
    // Quelle vere sono nel progetto. Il computo scrive da sé le sue voci sulla riga: quelle non si toccano.
    if (input.moduleKey !== "computo") await togliVociSuperate(input.companyId, existing.id);
    await togliScontoSuperato(input, existing.id);
    const { data, error } = await supabase
      .from("quotes")
      .update(patch)
      .eq("id", existing.id)
      .select("id, quote_number, status, signature_token, sent_at, viewed_at, signed_at, expires_at")
      .single();
    if (error) throw new Error(error.message);
    return data as ModuleQuoteRow;
  }
  const { data, error } = await supabase
    .from("quotes")
    .insert({
      company_id: input.companyId,
      created_by: input.userId,
      quote_number: quoteNumber,
      status: "bozza",
      source: tag,
      ...patch,
    } as never)
    .select("id, quote_number, status, signature_token, sent_at, viewed_at, signed_at, expires_at")
    .single();
  if (error) throw new Error(error.message);
  return data as ModuleQuoteRow;
}

/**
 * L'importo del progetto è già scontato: lo sconto del preventivo classico, se resta sulla riga, viene tolto un'altra
 * volta da chi fa imponibile meno sconto (margine, commessa, pagina di firma).
 * Cambiare lo sconto fa ricalcolare i totali al database, dalle voci o dal prezzo a mano: col prezzo a mano uguale al
 * netto non finiscono a zero. L'IVA al centesimo la rimette l'aggiornamento che segue.
 */
async function togliScontoSuperato(input: ModuleQuoteInput, quoteId: string) {
  const { data: riga, error: erroreLettura } = await supabase.from("quotes")
    .select("discount_percent, discount_amount, prezzo_manuale").eq("company_id", input.companyId).eq("id", quoteId).single();
  if (erroreLettura) throw new Error(erroreLettura.message);
  if (!Number(riga.discount_percent) && !Number(riga.discount_amount) && !Number(riga.prezzo_manuale)) return;
  const netto = Math.round(input.subtotal * 100) / 100;
  const { error } = await supabase.from("quotes").update({
    discount_percent: 0, discount_amount: 0,
    prezzo_manuale: netto > 0 ? netto : null,
    prezzo_manuale_iva_pct: netto > 0 ? Math.round((input.vatAmount / netto) * 10_000) / 100 : null,
    prezzo_manuale_iva_mista: null,
  }).eq("company_id", input.companyId).eq("id", quoteId);
  if (error) throw new Error(error.message);
}

/** Le voci di prima non seguono le modifiche fatte nel progetto. Una riga nata nel preventivatore non ne ha. */
async function togliVociSuperate(companyId: string, quoteId: string) {
  const quante = async () => {
    const { count, error } = await supabase.from("quote_items")
      .select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("quote_id", quoteId);
    if (error) throw new Error(error.message);
    return count ?? 0;
  };
  if (!(await quante())) return;
  const { error } = await supabase.from("quote_items").delete().eq("company_id", companyId).eq("quote_id", quoteId);
  if (error) throw new Error(error.message);
  // Senza permesso la cancellazione non dà errore: meglio fermarsi che mandare voci vecchie.
  if (await quante()) throw new Error("Non hai i permessi per aggiornare le voci di questo preventivo: chiedi a un amministratore di inviarlo.");
}

/** Il numero scritto sul documento è già di un altro preventivo: `numero` è quello nuovo, da scrivere prima sul documento. */
export class NumeroOccupatoError extends Error {
  constructor(readonly numero: string) {
    super("Il numero del preventivo era già usato da un altro.");
    this.name = "NumeroOccupatoError";
  }
}

export async function nuovoNumeroPreventivo(companyId: string): Promise<string> {
  const { data: numero, error: numberError } = await supabase.rpc("generate_quote_number", { p_company_id: companyId } as never);
  if (numberError) throw new Error(`Numerazione del preventivo non disponibile: ${numberError.message}`);
  if (typeof numero !== "string" || !numero.trim()) throw new Error("Il numero del preventivo non è stato generato. Riprova prima dell'invio.");
  return numero;
}

/** Prepara numerazione e PDF prima del salvataggio, anche quando il computo salva testata e righe in una sola transazione. */
export async function preparaDatiModuleQuote(input: ModuleQuoteInput, existing: ModuleQuoteRow | null, versionePdf?: string) {
  let quoteNumber = existing?.quote_number ?? "";
  const numeroScelto = input.numeroDocumento?.trim();
  if (!existing && numeroScelto) {
    const { data: gia, error: erroreGia } = await supabase.from("quotes").select("id")
      .eq("company_id", input.companyId).eq("quote_number", numeroScelto).limit(1);
    if (erroreGia) throw new Error(`Numerazione del preventivo non disponibile: ${erroreGia.message}`);
    // Il PDF porta già quel numero: con uno diverso il cliente leggerebbe due numeri. Decide chi scrive il documento.
    if (gia?.length) throw new NumeroOccupatoError(await nuovoNumeroPreventivo(input.companyId));
    quoteNumber = numeroScelto;
  }
  if (!existing && !quoteNumber) quoteNumber = await nuovoNumeroPreventivo(input.companyId);

  // Per il computo il PDF precedente resta valido finché la transazione non punta alla nuova versione.
  const suffisso = versionePdf ? `-${versionePdf}` : "";
  const pdfPath = `${input.companyId}/moduli/${input.moduleKey}-${input.progettoId}${suffisso}.pdf`;
  const { error: upErr } = await supabase.storage
    .from("quote-pdfs")
    .upload(pdfPath, input.pdfBlob, { upsert: !versionePdf, contentType: "application/pdf" });
  if (upErr) throw new Error(`Upload PDF fallito: ${upErr.message}`);

  const expiresAt = new Date(Date.now() + Math.max(1, input.validityDays) * 86_400_000).toISOString();
  const patch = {
    title: input.titolo,
    client_name: input.clientName,
    client_email: input.clientEmail ?? null,
    client_phone: input.clientPhone ?? null,
    subtotal: input.subtotal,
    vat_amount: input.vatAmount,
    total: input.total,
    validity_days: input.validityDays,
    expires_at: expiresAt,
    pdf_storage_path: pdfPath,
    pdf_generated_at: new Date().toISOString(),
    ...(input.clientTipo === "azienda"
      ? { client_company: input.clientCompany?.trim() || input.clientName, client_vat_number: input.clientVat?.replace(/\s/g, "").toUpperCase().replace(/^IT/, "") || null }
      : input.clientTipo === "privato" ? { client_company: null, client_vat_number: null } : {}),
  };

  return { quoteNumber, patch };
}

/** Invia (o reinvia) l'email di firma tramite il flusso esistente. */
export async function sendModuleQuoteSignature(
  quoteId: string,
  recipientEmail: string,
  recipientName: string,
  customMessage?: string,
  recipientPhone?: string,
  /** Preventivo cointestato: firma anche il secondo intestatario, con un suo link. */
  cointestatario?: { nome: string; email: string; telefono?: string | null } | null,
  /** Le clausole del riquadro «Approvazione specifica» del PDF inviato: la pagina di firma mostra queste. */
  clausoleDaApprovare?: Array<{ id: string; testo: string }> | null,
): Promise<{ invitoCointestatarioInviato: boolean | null }> {
  const { data, error } = await supabase.functions.invoke("send-quote-signature", {
    body: {
      quote_id: quoteId,
      recipient_email: recipientEmail,
      recipient_name: recipientName,
      custom_message: customMessage || undefined,
      recipient_phone: recipientPhone || undefined,
      cointestatario: cointestatario ?? undefined,
      clausole_da_approvare: clausoleDaApprovare ?? undefined,
    },
  });
  // La frase vera del rifiuto sta nel corpo della risposta: `error.message` è il generico «non-2xx».
  if (error) throw new Error(await messaggioDaErroreFirma(error, "Riprova tra qualche istante."));
  const payload = data as { success?: boolean; error?: string; invito_cointestatario_inviato?: boolean | null } | null;
  if (payload && payload.success === false) {
    throw new Error(payload.error || "Invio non riuscito");
  }
  return { invitoCointestatarioInviato: payload?.invito_cointestatario_inviato ?? null };
}

/** Link pubblico di firma (stessa route dell'email). `quotes.signature_token` è
 *  un uuid e torna con i trattini; la richiesta FEA conserva la stessa stringa
 *  senza trattini: si normalizza, altrimenti il link non risolve. */
export function signatureLink(token: string): string {
  return `${window.location.origin}/firma-fea/${token.replace(/-/g, "")}`;
}

export interface FirmatarioDelPreventivo {
  nome: string;
  stato: "in_attesa" | "firmato" | "rifiutato" | "chiuso";
  link: string;
}

/**
 * Chi deve firmare l'ultimo invio del preventivo e a che punto è: uno, o due per un
 * preventivo cointestato (le richieste dello stesso gruppo di firma).
 */
export async function firmatariDelPreventivo(quoteId: string): Promise<FirmatarioDelPreventivo[]> {
  // Le colonne del gruppo di firma non sono ancora nei tipi generati di Supabase.
  type Riga = { id: string; gruppo_firma_id: string | null; signer_name: string | null; status: string; token: string };
  type Esito<T> = PromiseLike<{ data: T | null }>;
  interface Domanda { eq(c: string, v: string): Domanda; order(c: string, o?: { ascending: boolean }): Domanda; limit(n: number): Domanda; maybeSingle(): Esito<Riga>; then: Esito<Riga[]>["then"] }
  const sb = supabase as unknown as { from(t: string): { select(c: string): Domanda } };
  const { data: ultima } = await sb
    .from("signature_requests")
    .select("id, gruppo_firma_id")
    .eq("quote_id", quoteId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!ultima) return [];
  const { data } = ultima.gruppo_firma_id
    ? await sb.from("signature_requests").select("signer_name, status, token, ordine_firmatario")
      .eq("gruppo_firma_id", ultima.gruppo_firma_id).order("ordine_firmatario")
    : await sb.from("signature_requests").select("signer_name, status, token, ordine_firmatario").eq("id", ultima.id);
  return (data ?? []).map((r) => ({
    nome: r.signer_name ?? "Firmatario",
    stato: r.status === "signed" ? "firmato" : r.status === "refused" ? "rifiutato"
      : r.status === "pending" || r.status === "otp_verified" ? "in_attesa" : "chiuso",
    link: `${window.location.origin}/firma-fea/${r.token}`,
  }));
}

/** Link di firma della richiesta FEA più recente del preventivo (fonte di verità). */
export async function resolveModuleSignatureLink(quoteId: string): Promise<string | null> {
  const { data } = await supabase
    .from("signature_requests")
    .select("token")
    .eq("quote_id", quoteId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (data?.token) return `${window.location.origin}/firma-fea/${data.token}`;
  // Le vecchie offerte possono avere solo il collegamento salvato sulla riga.
  const legacy = await supabase.from("quotes").select("signature_token").eq("id", quoteId).maybeSingle();
  return legacy.data?.signature_token ? signatureLink(legacy.data.signature_token) : null;
}
