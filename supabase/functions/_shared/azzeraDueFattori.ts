/**
 * L'amministratore azzera l'app dei codici di un collaboratore che l'ha persa (30/12/2026).
 *
 * Regole, tutte del server:
 * - solo un amministratore di QUELLA azienda (o il super admin), non bloccato, e mai su se stesso
 *   (la propria si disattiva col codice, o la azzera un altro amministratore);
 * - la persona deve essere dell'azienda;
 * - super admin, personale della piattaforma, ruoli esterni e chi appartiene anche ad altre
 *   aziende li azzera solo il super admin;
 * - prima la riga nel registro, poi la cancellazione: senza traccia non si azzera.
 * `require_2fa` non si tocca: se era richiesta, al prossimo accesso la persona collega l'app nuova.
 */
// deno-lint-ignore no-explicit-any
type Db = any;

const RUOLI_COLLABORATORE = new Set([
  "company_admin", "company_staff", "salesperson", "call_center", "employee", "worker", "subcontractor", "multi_company_user",
]);
const TABELLE_PERSONA = ["employees", "salespeople", "subappaltatori"];

export interface EsitoAzzeramento {
  status: number;
  error?: string;
  email?: string | null;
  nome?: string;
}

async function leggi<T>(query: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  const { data, error } = await query;
  if (error) throw new Error("Impossibile verificare i permessi: riprova.");
  return data;
}

export async function azzeraDueFattori(db: Db, p: {
  callerId: string;
  callerEmail: string | null | undefined;
  targetId: string;
  companyId: string;
  emailSuperAdmin: (email: string | null | undefined) => boolean;
}): Promise<EsitoAzzeramento> {
  const no = (status: number, error: string) => ({ status, error });
  if (!p.targetId || !p.companyId) return no(400, "Persona e azienda obbligatorie.");
  if (p.targetId === p.callerId) return no(400, "La tua app dei codici non si azzera da qui: la disattivi dal tuo profilo col codice, o la azzera un altro amministratore.");

  type Profilo = { company_id: string | null; email: string | null; first_name?: string | null; is_blocked?: boolean | null; deleted_at?: string | null } | null;
  type Accesso = { company_id: string; access_role: string; status: string; expires_at: string | null };
  const profilo = (id: string) => leggi<Profilo>(db.from("profiles").select("company_id,email,first_name,is_blocked,deleted_at").eq("id", id).maybeSingle());
  const ruoli = async (id: string) =>
    ((await leggi<{ role: string }[]>(db.from("user_roles").select("role").eq("user_id", id))) ?? []).map((r) => r.role);
  const accessi = async (id: string) =>
    (await leggi<Accesso[]>(db.from("multi_company_access").select("company_id,access_role,status,expires_at").eq("user_id", id))) ?? [];
  const attivo = (a: Accesso) => a.status === "active" && (!a.expires_at || new Date(a.expires_at) > new Date());

  const [io, mieiRuoli, mieiAccessi] = await Promise.all([profilo(p.callerId), ruoli(p.callerId), accessi(p.callerId)]);
  if (!io || io.is_blocked || io.deleted_at) return no(403, "Non autorizzato.");
  const superAdmin = mieiRuoli.includes("super_admin") && p.emailSuperAdmin(p.callerEmail);
  const amministratore = superAdmin
    || (io.company_id === p.companyId && mieiRuoli.includes("company_admin"))
    || mieiAccessi.some((a) => a.company_id === p.companyId && a.access_role === "company_admin" && attivo(a));
  if (!amministratore) return no(403, "Solo un amministratore dell'azienda può azzerare l'app dei codici.");

  const [lui, suoiRuoli, suoiAccessi] = await Promise.all([profilo(p.targetId), ruoli(p.targetId), accessi(p.targetId)]);
  const dellAzienda = !!lui && (lui.company_id === p.companyId || suoiAccessi.some((a) => a.company_id === p.companyId && attivo(a)));
  if (!lui || !dellAzienda) return no(404, "Persona non trovata in questa azienda.");

  if (!superAdmin) {
    if (suoiRuoli.some((r) => !RUOLI_COLLABORATORE.has(r))) {
      return no(403, "Per questa persona l'app dei codici la azzera solo l'assistenza.");
    }
    let altrove = lui.company_id !== p.companyId || suoiAccessi.some((a) => a.company_id !== p.companyId);
    for (const tabella of TABELLE_PERSONA) {
      const righe = await leggi<{ company_id: string }[]>(db.from(tabella).select("company_id").eq("user_id", p.targetId));
      altrove ||= (righe ?? []).some((r) => r.company_id !== p.companyId);
    }
    if (altrove) return no(403, "Questa persona lavora anche per altre aziende: l'app dei codici la azzera solo l'assistenza.");
  }

  const segreto = await leggi<{ is_verified: boolean } | null>(db.from("totp_secrets").select("is_verified").eq("user_id", p.targetId).maybeSingle());
  if (!segreto) return no(409, "Questa persona non ha un'app dei codici collegata.");

  const { error: registro } = await db.from("user_audit_log").insert({
    company_id: p.companyId,
    actor_id: p.callerId,
    target_user_id: p.targetId,
    action: "two_factor_reset",
    details: { target_email: lui.email },
  });
  if (registro) return no(500, "Non riesco a scrivere nel registro: l'app dei codici non è stata azzerata.");

  for (const tabella of ["totp_backup_codes", "totp_secrets"]) {
    const { error } = await db.from(tabella).delete().eq("user_id", p.targetId);
    if (error) return no(500, "Azzeramento non riuscito: riprova.");
  }
  return { status: 200, email: lui.email, nome: lui.first_name ?? "" };
}
