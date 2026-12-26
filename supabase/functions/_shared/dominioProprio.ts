/**
 * Il dominio proprio di un'azienda (gestionale.azienda.it): quando è pronto e
 * chi può usarlo come indirizzo di ritorno.
 *
 * Due regole:
 *  - finché non è verificato non esiste: link, email e firme restano sul nostro;
 *  - vale solo per l'azienda a cui appartiene. Un link di recupero password per
 *    il dominio di un'ALTRA azienda le consegnerebbe l'accesso dell'utente.
 */

export const SITO_PREDEFINITO = "https://app.ediliziaincloud.com";
const RADICI_PIATTAFORMA = ["ediliziaincloud.com", "ediliziaincloud.it"];

export function sitoPiattaforma(): string {
  return (Deno.env.get("SITE_URL") || SITO_PREDEFINITO).replace(/\/+$/, "");
}

/** L'host di un'origine https senza porta; null per tutto il resto. */
export function hostDaOrigine(origine: unknown): string | null {
  if (typeof origine !== "string" || !origine) return null;
  try {
    const url = new URL(origine);
    if (url.protocol !== "https:" || url.port || url.username || url.password) return null;
    return url.hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function hostPiattaforma(host: string): boolean {
  return RADICI_PIATTAFORMA.some((radice) => host === radice || host.endsWith(`.${radice}`));
}

/** Il dominio solo se è verificato e attivo. */
export function dominioPronto(
  riga: { custom_domain?: string | null; custom_domain_verified?: boolean | null; is_active?: boolean | null } | null | undefined,
): string | null {
  return riga?.custom_domain && riga.custom_domain_verified === true && riga.is_active !== false
    ? riga.custom_domain.toLowerCase()
    : null;
}

/** `https://dominio` se l'origine è il dominio verificato di QUESTA azienda, altrimenti null. */
export async function dominioProprioDaOrigine(
  // deno-lint-ignore no-explicit-any
  admin: any,
  companyId: string | null | undefined,
  origine: unknown,
): Promise<string | null> {
  const host = hostDaOrigine(origine);
  // Dalla piattaforma non serve nessuna lettura: è il caso di quasi tutti.
  if (!companyId || !host || hostPiattaforma(host)) return null;
  const { data, error } = await admin
    .from("company_branding")
    .select("custom_domain, custom_domain_verified, is_active")
    .eq("company_id", companyId)
    .maybeSingle();
  if (error) {
    console.error("[dominioProprio] lettura non riuscita:", error.message);
    return null;
  }
  return dominioPronto(data) === host ? `https://${host}` : null;
}

/** Dove riportare l'utente dopo un pagamento: il suo dominio, se è partito da lì. */
export async function sitoDiRitorno(
  // deno-lint-ignore no-explicit-any
  admin: any,
  companyId: string | null | undefined,
  req: Request,
): Promise<string> {
  return (await dominioProprioDaOrigine(admin, companyId, req.headers.get("origin"))) ?? sitoPiattaforma();
}

/**
 * Perché un dominio non si può usare, o null. Il dominio nudo (azienda.it) su
 * Cloudflare Pages funziona solo con la zona nel NOSTRO account, e insieme a
 * www ospita di solito il sito dell'azienda.
 */
export function motivoDominioRifiutato(dominio: string): string | null {
  const parti = dominio.split(".");
  if (parti.length < 3 || parti[0] === "www") {
    return "Usa un indirizzo dedicato, per esempio gestionale.tuaazienda.it: il dominio principale e www servono al sito dell'azienda.";
  }
  return null;
}

export interface StatoCloudflare {
  status?: string;
  validation_data?: { status?: string; error_message?: string };
  verification_data?: { status?: string; error_message?: string };
}

export interface ProveDominio {
  /** CNAME letto dal DNS pubblico, senza punto finale. */
  cname: string | null;
  cnameAtteso: string;
  /** Il nome risponde con un indirizzo anche se il CNAME non si vede (proxy di Cloudflare del cliente). */
  haIndirizzo: boolean;
  /** null = Cloudflare non consultabile. */
  cloudflare: StatoCloudflare | null;
  /** https://dominio risponde davvero con la nostra applicazione. */
  sitoRisponde: boolean;
}

/** L'unica prova che conta è il sito aperto in https; il resto serve a dire cosa manca. */
export function esitoDominio(p: ProveDominio): { verified: boolean; error?: string } {
  const stato = p.cloudflare?.status;
  if (p.sitoRisponde && (!stato || stato === "active")) return { verified: true };

  if (!p.cname && !p.haIndirizzo) {
    return { verified: false, error: `Il record CNAME non si vede ancora. Deve puntare a ${p.cnameAtteso}.` };
  }
  if (p.cname && p.cname !== p.cnameAtteso) {
    return { verified: false, error: `Il CNAME punta a ${p.cname}, ma deve puntare a ${p.cnameAtteso}.` };
  }
  if (!p.cname) {
    return {
      verified: false,
      error: `Il dominio risponde, ma il CNAME verso ${p.cnameAtteso} non si vede. Se è gestito su Cloudflare, imposta il record su «Solo DNS» (nuvola grigia).`,
    };
  }
  const guasto = stato === "blocked" || stato === "error" || stato === "deactivated" ||
    p.cloudflare?.validation_data?.status === "error" || p.cloudflare?.verification_data?.status === "error";
  if (guasto) {
    const dettaglio = p.cloudflare?.validation_data?.error_message || p.cloudflare?.verification_data?.error_message;
    return {
      verified: false,
      error: `Il DNS è giusto, ma il certificato non è stato creato${dettaglio ? ` (${dettaglio})` : ""}. Controlla se il dominio ha record CAA che limitano chi può emettere certificati, poi riprova.`,
    };
  }
  return { verified: false, error: "Il DNS è giusto. Il certificato di sicurezza è in preparazione: riprova tra qualche minuto." };
}
