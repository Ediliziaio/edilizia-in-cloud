/**
 * Gli avvisi che partono dal database (ops-canarino, modo «avviso»): «Edilizia
 * in Cloud non risponde», «risponde di nuovo», «Integrazione …: controlli
 * falliti». Li chiede `battito_invia_email()` con pg_net.
 *
 * PERCHÉ PASSANO DI QUI. Da Resend escono solo gli accessi (_shared/canaleEmail.ts)
 * e la chiave di Elastic sta tra i segreti delle funzioni, non nel Vault: il
 * database non può chiamare Elastic da solo.
 *
 * PERCHÉ NON USA sendEmailUnified. Il primo di quegli avvisi parte quando il
 * database non accetta connessioni dall'esterno (05/09 e 22/12/2026): il mittente
 * comune legge impostazioni, soppressioni e registro, e resterebbe appeso proprio
 * allora. Qui destinatari, testo e mittente arrivano già pronti da chi chiama, e
 * la chiave si legge dall'ambiente: nessuna lettura dal database.
 */
import type { EmailSendRequest, EmailSendResult } from "../_shared/emailProvider.ts";

const MITTENTE = "EdiliziaInCloud <noreply@mkt.eic-mail.com>";
const MASSIMO_DESTINATARI = 20;

export interface CorpoAvviso {
  oggetto?: unknown;
  html?: unknown;
  destinatari?: unknown;
  da?: unknown;
}

type Invio = (
  provider: string,
  chiave: string,
  richiesta: EmailSendRequest,
  opzioni: { stream: "marketing"; elasticTransactionalClass: true; disableNativeTracking: true },
) => Promise<EmailSendResult>;

export async function spedisciAvvisoDatabase(
  corpo: CorpoAvviso,
  chiave: string,
  invia: Invio,
): Promise<{ stato: number; esito: { ok: boolean; error?: string; destinatari?: number } }> {
  const oggetto = typeof corpo.oggetto === "string" ? corpo.oggetto.trim() : "";
  const html = typeof corpo.html === "string" ? corpo.html : "";
  const destinatari = Array.isArray(corpo.destinatari)
    ? [...new Set(corpo.destinatari.map((d) => String(d).trim().toLowerCase()).filter((d) => /^\S+@\S+\.\S+$/.test(d)))]
    : [];
  if (!oggetto || !html || !destinatari.length || destinatari.length > MASSIMO_DESTINATARI) {
    return { stato: 400, esito: { ok: false, error: "servono oggetto, html e da 1 a 20 destinatari" } };
  }
  if (!chiave) return { stato: 500, esito: { ok: false, error: "EMAIL_MARKETING_API_KEY non configurata" } };

  const da = typeof corpo.da === "string" && corpo.da.includes("@") ? corpo.da : MITTENTE;
  const r = await invia(
    "elastic_email",
    chiave,
    { from: da, to: destinatari, subject: oggetto, html },
    { stream: "marketing", elasticTransactionalClass: true, disableNativeTracking: true },
  );
  if (r.ok) return { stato: 200, esito: { ok: true, destinatari: destinatari.length } };
  return { stato: 502, esito: { ok: false, error: `Elastic Email ${r.status}: ${JSON.stringify(r.body).slice(0, 300)}` } };
}
