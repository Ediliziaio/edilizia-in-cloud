/**
 * Da quale provider esce un'email (23/12/2026).
 *
 * Da Resend partono SOLO le email di accesso: codici, inviti, link per entrare
 * o per scegliere la password, avvisi sulla sicurezza dell'account. Tutto il
 * resto — avvisi della piattaforma, solleciti, ricevute, preventivi, fatture,
 * firme, notifiche ai colleghi — esce da Elastic Email. Resend ha un tetto di
 * 100 email al giorno: il 22/12/2026 l'hanno finito gli avvisi delle attività
 * assegnate, e a tetto pieno non parte più nemmeno il link per rientrare.
 *
 * Il canale LOGICO (`stream`) non cambia: un'email di servizio resta
 * «transactional» per soppressioni, quote e registro. Cambia solo chi la
 * consegna. Un modello nuovo che non è qui sotto esce da Elastic: per farlo
 * uscire da Resend deve essere un'email di accesso, e va aggiunto all'elenco.
 *
 * Il codice di firma (`fea_otp`) non è un accesso: conferma un documento.
 */

export type CanaleProvider = "marketing" | "transactional";

/** Prova del canale Resend dal pannello del super admin (send-test-email). */
export const PROVA_CANALE_ACCESSI = "prova_canale_accessi";

const MODELLI_DI_ACCESSO: ReadonlySet<string> = new Set([
  // Entrare
  "otp_login",
  "account_verify",
  "account_locked",
  "new_device_login",
  "twofa_enabled",
  "twofa_disabled",
  "email_change_old",
  "email_change_new",
  // Password
  "password_reset",
  "password_reset_admin",
  "password_reset_branded",
  "password_changed",
  // Primo accesso: credenziali o link per scegliere la password
  "welcome",
  "staff_access",
  "employee_account",
  "salesperson_account",
  "customer_welcome",
  "contact_converted",
  // Inviti
  "user_invited",
  "staff_invite",
  "employee_invite",
  "salesperson_invite",
  "platform_user_invite",
  "accountant_invite",
  "accountant_company_invite",
  "invite_reminder",
  "invite_expired",
  PROVA_CANALE_ACCESSI,
]);

/** `auth_*`: le email di Supabase Auth (iscrizione, recupero, invito, cambio email…) spedite da auth-email-hook. */
export function eEmailDiAccesso(modello: string | null | undefined): boolean {
  const nome = (modello ?? "").trim();
  return nome.startsWith("auth_") || MODELLI_DI_ACCESSO.has(nome);
}

/**
 * Il canale di `platform_settings` da cui prendere provider, chiave e mittente:
 * «transactional» è Resend, «marketing» è Elastic Email.
 */
export function canaleProvider(email: {
  stream: CanaleProvider;
  templateName?: string | null;
  viaMarketingProvider?: boolean;
}): CanaleProvider {
  if (email.stream !== "transactional" || email.viaMarketingProvider) return "marketing";
  return eEmailDiAccesso(email.templateName) ? "transactional" : "marketing";
}
