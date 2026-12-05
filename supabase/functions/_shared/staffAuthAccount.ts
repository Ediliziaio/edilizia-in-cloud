import { messaggioErroreAuth } from "./authErrorMessage.ts";

export class StaffAccountError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = "StaffAccountError";
  }
}

const VERIFICATION_ERROR = "Non riesco a verificare l'account già esistente. Riprova tra qualche secondo.";

// Il client admin non espone getUserByEmail. Una lettura fallita non significa
// «profilo assente»: in quel caso non è autorizzata nessuna pulizia.
// deno-lint-ignore no-explicit-any
async function findAuthUser(admin: any, email: string): Promise<{ id: string; created_at: string }> {
  for (let page = 1; page <= 30; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error || !Array.isArray(data?.users)) throw new StaffAccountError(VERIFICATION_ERROR, 503);
    const found = data.users.find((u: { email?: string }) => u.email?.trim().toLowerCase() === email);
    if (found) return found;
    if (data.users.length < 200) break;
  }
  throw new StaffAccountError(VERIFICATION_ERROR, 503);
}

/** Crea l'identità, oppure recupera solo un residuo senza profilo né accessi. */
export async function createStaffAuthAccount(
  // deno-lint-ignore no-explicit-any
  admin: any,
  email: string,
  password: string,
  companyId: string,
): Promise<string> {
  const normalizedEmail = email.trim().toLowerCase();
  const input = { email: normalizedEmail, password, email_confirm: true };
  const created = await admin.auth.admin.createUser(input);
  if (!created.error) {
    if (created.data?.user?.id) return created.data.user.id;
    throw new StaffAccountError("Errore durante la creazione dell'utente", 500);
  }
  const message = created.error.message?.toLowerCase() ?? "";
  const duplicate = ["email_exists", "user_already_exists"].includes(created.error.code)
    || message.includes("already") || message.includes("exists") || message.includes("registered");
  if (!duplicate) {
    throw new StaffAccountError(messaggioErroreAuth(created.error, "Errore durante la creazione dell'utente"), 500);
  }
  const existing = await findAuthUser(admin, normalizedEmail);
  const existingId = existing.id;
  const profile = await admin.from("profiles").select("id, company_id").eq("id", existingId).maybeSingle();
  if (profile.error) throw new StaffAccountError(VERIFICATION_ERROR, 503);
  if (profile.data) {
    throw new StaffAccountError(profile.data.company_id === companyId
      ? "Questa persona ha già un account in questa azienda. Cercala in Utenti e permessi."
      : "Questa email ha già un account. Per collegarlo a questa azienda usa «Da altre aziende» in Utenti e permessi.", 409);
  }
  // Un secondo clic può arrivare fra createUser e l'INSERT del profilo.
  // Non scambiare l'account appena creato dall'altra richiesta per un residuo.
  const createdAt = Date.parse(existing.created_at);
  if (!Number.isFinite(createdAt)) throw new StaffAccountError(VERIFICATION_ERROR, 503);
  if (Date.now() - createdAt < 60_000) {
    throw new StaffAccountError("La creazione di questo account è già in corso. Attendi un minuto e aggiorna l'elenco utenti.", 409);
  }
  // Un profilo mancante non prova che l'identità sia inutilizzata: i suoi
  // accessi multi-azienda o permessi possono ancora appartenere a un tenant.
  for (const table of ["multi_company_access", "staff_permissions", "user_roles"]) {
    const access = await admin.from(table).select("user_id").eq("user_id", existingId).limit(1).maybeSingle();
    if (access.error) throw new StaffAccountError(VERIFICATION_ERROR, 503);
    if (access.data) {
      throw new StaffAccountError("Questo account ha accessi già configurati ma il profilo è incompleto. Contatta l'assistenza per ripristinarlo.", 409);
    }
  }
  const deleted = await admin.auth.admin.deleteUser(existingId);
  if (deleted.error) {
    console.error("Recupero account incompleto fallito:", deleted.error);
    throw new StaffAccountError("L'email è occupata da un account incompleto che non riesco a recuperare. Contatta l'assistenza per completare il ripristino.", 500);
  }
  const retry = await admin.auth.admin.createUser(input);
  if (retry.error || !retry.data?.user?.id) {
    throw new StaffAccountError("Non riesco a completare la creazione dell'account. Riprova tra qualche secondo.", 503);
  }
  return retry.data.user.id;
}
