/** Un lead dello scraper e come si scrivono i suoi dati. */
export interface LeadResult {
  id: string;
  search_id: string;
  source: string;
  business_name: string;
  contact_name: string | null;
  role: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  address: string | null;
  city: string | null;
  region: string | null;
  rating: number | null;
  reviews_count: number | null;
  ai_score: number | null;
  ai_label: "hot" | "warm" | "cold" | null;
  ai_reason: string | null;
  // v2 enrichment
  partita_iva: string | null;
  linkedin_url: string | null;
  facebook_url: string | null;
  instagram_url: string | null;
  intent_signals: Record<string, boolean> | null;
  intent_score: number | null;
  email_status: "none" | "guessed" | "verified_mx" | "found" | "pec" | "verified" | null;
  enrichment: Record<string, unknown> | null;
  // v3
  seen_before: boolean | null;
  ateco: string | null;
  ateco_desc: string | null;
  company_size: string | null;
  // registro imprese
  fatturato: number | null;
  dipendenti: number | null;
  anno_fondazione: number | null;
  forma_giuridica: string | null;
  ai_summary: string | null;
  ai_icebreaker: string | null;
  crm_opportunity_id: string | null;
  crm_contact_id: string | null;
  // v5
  buying_score: number | null;
  buying_signals: Record<string, boolean> | null;
  ai_sequence: unknown | null;
  is_existing_customer: boolean | null;
  pushed_to_crm: boolean;
  created_at: string;
}

/** I segnali del sito: motivi per cui è un buon prospect. */
export const SEGNALI: Record<string, string> = {
  outdated_copyright: "Sito datato",
  not_mobile: "No mobile",
  no_https: "No HTTPS",
  no_website: "No sito",
};

export const STATI_EMAIL: Record<string, { label: string; cls: string }> = {
  found: { label: "trovata", cls: "text-emerald-700 dark:text-emerald-400" },
  verified: { label: "valida", cls: "text-emerald-700 dark:text-emerald-400" },
  pec: { label: "PEC", cls: "text-muted-foreground" },
  verified_mx: { label: "da verificare", cls: "text-orange-700 dark:text-orange-400" },
  guessed: { label: "ipotizzata", cls: "text-orange-700 dark:text-orange-400" },
};

export const tonoPunteggio = (n: number) =>
  n >= 70 ? "font-semibold text-emerald-700 dark:text-emerald-400" : n >= 40 ? "text-orange-700 dark:text-orange-400" : "text-muted-foreground";

// Formatta il fatturato in modo compatto (€1,2M · €450k · €80k).
export function fmtFatturato(v: number | null): string {
  if (v == null || !Number.isFinite(v) || v <= 0) return "—";
  if (v >= 1_000_000) return `€${(v / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1).replace(".", ",")}M`;
  if (v >= 1_000) return `€${Math.round(v / 1_000)}k`;
  return `€${Math.round(v)}`;
}

// Normalizza un numero IT in E.164 e indica se è mobile (per WhatsApp).
export function normalizeItPhone(raw: string | null): { e164: string | null; isMobile: boolean } {
  if (!raw) return { e164: null, isMobile: false };
  let s = raw.trim().replace(/[^\d+]/g, "");
  if (s.startsWith("00")) s = "+" + s.slice(2);
  let national: string;
  if (s.startsWith("+39")) national = s.slice(3);
  else if (s.startsWith("+")) return { e164: s, isMobile: false }; // estero
  else if (s.startsWith("39") && s.length >= 11) national = s.slice(2);
  else national = s.replace(/^\+/, "");
  national = national.replace(/\D/g, "");
  if (!national) return { e164: null, isMobile: false };
  return { e164: "+39" + national, isMobile: national.startsWith("3") };
}
