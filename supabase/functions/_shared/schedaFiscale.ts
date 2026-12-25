/**
 * La scheda fiscale di un cliente (anagrafiche_native.cliente_id), letta in un modo solo dall'app e da invia-sdi.
 *
 * Un cliente può avere più schede: nessun vincolo lo impedisce. Chi leggeva con `.maybeSingle()` riceveva un errore:
 * «Crea fattura» si bloccava, proforma, nota di credito e DDT ripiegavano sul nome e potevano prendere un omonimo
 * (24/12/2026). Qui si guardano prima le schede attive; se i loro dati fiscali coincidono una vale l'altra, se sono
 * diversi non si sceglie da soli: lo fa la persona.
 */
export interface SchedaFiscale {
  id: string;
  attivo?: boolean | null;
  created_at?: string | null;
  tipo_cliente?: "B2B" | "B2C" | "PA" | "Estero" | null;
  tipo_soggetto?: string | null;
  ragione_sociale?: string | null;
  nome?: string | null;
  cognome?: string | null;
  partita_iva?: string | null;
  codice_fiscale?: string | null;
  codice_sdi?: string | null;
  codice_ipa?: string | null;
  pec?: string | null;
  indirizzo_via?: string | null;
  indirizzo_numero_civico?: string | null;
  indirizzo_cap?: string | null;
  indirizzo_comune?: string | null;
  indirizzo_provincia?: string | null;
  indirizzo_nazione?: string | null;
  split_payment?: boolean | null;
  metodo_pagamento_default?: string | null;
}

/** I dati che finiscono nel documento: se due schede differiscono qui, la scelta è della persona. */
const DATI_FISCALI = [
  "tipo_cliente", "ragione_sociale", "nome", "cognome", "partita_iva", "codice_fiscale", "codice_sdi", "codice_ipa", "pec",
  "indirizzo_via", "indirizzo_numero_civico", "indirizzo_cap", "indirizzo_comune", "indirizzo_provincia", "indirizzo_nazione",
  "split_payment",
] as const;

function impronta(s: SchedaFiscale): string {
  return JSON.stringify(DATI_FISCALI.map((campo) => {
    const v = String(s[campo] ?? "").trim().replace(/\s+/g, " ").toUpperCase();
    if (campo === "codice_sdi" && v === "0000000") return "";
    if (campo === "indirizzo_nazione" && !v) return "IT";
    return v;
  }));
}

export interface EsitoSchedaFiscale<T extends SchedaFiscale = SchedaFiscale> {
  /** La scheda da usare. Vuota se non ce n'è nessuna o se va scelta. */
  scheda: T | null;
  /** Le schede fra cui si sceglie: le attive, o tutte se nessuna lo è. */
  schede: T[];
  /** Le schede hanno dati fiscali diversi e nessuno ha ancora scelto. */
  daScegliere: boolean;
  /** Le schede hanno dati fiscali diversi, scelta o no. */
  diverse: boolean;
}

export function risolviSchedaFiscale<T extends SchedaFiscale>(righe: T[], sceltaId?: string | null): EsitoSchedaFiscale<T> {
  const attive = righe.filter((r) => r.attivo !== false);
  const schede = [...(attive.length ? attive : righe)].sort((a, b) =>
    String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")) || a.id.localeCompare(b.id));
  const diverse = new Set(schede.map(impronta)).size > 1;
  const scelta = schede.find((s) => s.id === sceltaId) ?? null;
  const scheda = scelta ?? (diverse ? null : schede[0] ?? null);
  return { scheda, schede, daScegliere: diverse && !scelta, diverse };
}

/** Tutte le schede del cliente. Una lettura fallita è un errore, mai «nessuna scheda». */
export async function leggiSchedeFiscali(client: unknown, companyId: string, clienteId: string): Promise<SchedaFiscale[]> {
  const db = client as {
    from: (t: string) => { select: (c: string) => { eq: (c: string, v: string) => { eq: (c: string, v: string) => PromiseLike<{ data: unknown; error: unknown }> } } };
  };
  const { data, error } = await db.from("anagrafiche_native").select("*").eq("company_id", companyId).eq("cliente_id", clienteId);
  if (error) throw error;
  return (data ?? []) as SchedaFiscale[];
}

/**
 * L'anagrafica con cui confrontare un documento: se il documento usa già una delle schede del cliente (anche non attiva),
 * è quella; altrimenti la prima buona. Serve ai controlli «la commessa è intestata a un altro».
 */
export function schedaPerConfronto(righe: SchedaFiscale[], anagraficaDocumento?: string | null): SchedaFiscale | null {
  const usata = righe.find((r) => !!anagraficaDocumento && r.id === anagraficaDocumento);
  if (usata) return usata;
  const { scheda, schede } = risolviSchedaFiscale(righe);
  return scheda ?? schede[0] ?? null;
}
