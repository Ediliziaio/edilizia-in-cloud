import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { auditHeaders } from "../_shared/auditContext.ts";

import { getCorsHeaders } from "../_shared/headers.ts";
import { isSuperAdminEmailAllowed } from "../_shared/auth.ts";
import { conMetriche } from "../_shared/withMetrics.ts";
import { motivoDocumentiCliente } from "../_shared/documentiCliente.ts";

type SupabaseAdminClient = any;

type ProfileRow = {
  company_id: string | null;
  email: string | null;
};

type RoleRow = {
  role: string;
};

const EMPTY_UUID = "00000000-0000-0000-0000-000000000000";

function jsonResponse(req: Request, body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
  });
}

async function hasCompanyAdminAccess(
  adminClient: SupabaseAdminClient,
  userId: string,
  profileCompanyId: string | null | undefined,
  roles: RoleRow[] | null | undefined,
  companyId: string,
  callerEmail: string | null | undefined,
) {
  // Defense-in-depth: il bypass super_admin (accesso a QUALSIASI azienda) vale
  // solo se l'email è nell'allowlist (vedi src/config/superAdmin.ts). Un
  // super_admin revocato dall'allowlist perde il bypass ma conserva gli
  // eventuali diritti di company_admin sulla propria azienda (verificati sotto).
  const isSuperAdmin = (roles?.some((r) => r.role === "super_admin") ?? false)
    && isSuperAdminEmailAllowed(callerEmail);
  if (isSuperAdmin) return true;

  const isOwnCompanyAdmin = (roles?.some((r) => r.role === "company_admin") ?? false)
    && profileCompanyId === companyId;
  if (isOwnCompanyAdmin) return true;

  const { data: access } = await adminClient
    .from("multi_company_access")
    .select("access_role")
    .eq("user_id", userId)
    .eq("company_id", companyId)
    // Solo un accesso ATTIVO conferisce autorità: un admin multi-azienda
    // sospeso non può più eliminare utenti (coerente con le guardie RLS).
    .eq("status", "active")
    .maybeSingle();

  return access?.access_role === "company_admin";
}

async function userBelongsToCompany(
  adminClient: SupabaseAdminClient,
  userId: string,
  profileCompanyId: string | null | undefined,
  companyId: string,
) {
  if (profileCompanyId === companyId) return true;

  const { data: access } = await adminClient
    .from("multi_company_access")
    .select("id")
    .eq("user_id", userId)
    .eq("company_id", companyId)
    .maybeSingle();

  return !!access?.id;
}

async function userIsAdminInCompany(
  adminClient: SupabaseAdminClient,
  userId: string,
  profileCompanyId: string | null | undefined,
  roles: RoleRow[] | null | undefined,
  companyId: string,
) {
  if (profileCompanyId === companyId && roles?.some((r) => r.role === "company_admin")) {
    return true;
  }

  const { data: access } = await adminClient
    .from("multi_company_access")
    .select("access_role")
    .eq("user_id", userId)
    .eq("company_id", companyId)
    .eq("status", "active")
    .maybeSingle();

  return access?.access_role === "company_admin";
}

async function countCompanyAdmins(adminClient: SupabaseAdminClient, companyId: string) {
  const adminIds = new Set<string>();

  const { data: globalAdminRoles, error: rolesError } = await adminClient
    .from("user_roles")
    .select("user_id")
    .eq("role", "company_admin");
  if (rolesError) throw rolesError;

  const roleAdminIds = (globalAdminRoles ?? [])
    .map((row: { user_id?: string | null }) => row.user_id)
    .filter((id: unknown): id is string => typeof id === "string" && id.length > 0);

  if (roleAdminIds.length > 0) {
    const { data: primaryAdmins, error: primaryError } = await adminClient
      .from("profiles")
      .select("id")
      .eq("company_id", companyId)
      .in("id", roleAdminIds.length > 0 ? roleAdminIds : [EMPTY_UUID]);
    if (primaryError) throw primaryError;
    for (const row of primaryAdmins ?? []) {
      if (row.id) adminIds.add(row.id);
    }
  }

  const { data: grantedAdmins, error: grantedError } = await adminClient
    .from("multi_company_access")
    .select("user_id")
    .eq("company_id", companyId)
    .eq("access_role", "company_admin")
    // Gli admin multi-azienda SOSPESI non sono amministratori effettivi: contarli
    // gonfiava il totale e la guardia "ultimo admin" poteva far eliminare l'unico
    // admin operativo lasciando l'azienda di fatto senza amministrazione.
    .eq("status", "active");
  if (grantedError) throw grantedError;

  for (const row of grantedAdmins ?? []) {
    if (row.user_id) adminIds.add(row.user_id);
  }

  return adminIds.size;
}

async function validateReassignTarget(
  adminClient: SupabaseAdminClient,
  reassignToUserId: string | null | undefined,
  currentUserId: string,
  companyId: string,
) {
  if (!reassignToUserId) return;
  if (reassignToUserId === currentUserId) {
    throw new Error("Il destinatario non può essere lo stesso utente");
  }

  const { data: reassignProfile } = await adminClient
    .from("profiles")
    .select("company_id")
    .eq("id", reassignToUserId)
    .maybeSingle();

  if (reassignProfile?.company_id === companyId) return;

  const { data: reassignAccess } = await adminClient
    .from("multi_company_access")
    .select("id")
    .eq("user_id", reassignToUserId)
    .eq("company_id", companyId)
    .maybeSingle();

  if (!reassignAccess?.id) {
    throw new Error("Il destinatario del reassign deve avere accesso alla stessa azienda");
  }
}

/**
 * Rapportini e timbrature hanno user_id NOT NULL per scelta (migrazione
 * 20280911110000): sono ore lavorate e restano con la persona. Chi le ha va
 * DISATTIVATO, non eliminato. Senza questo controllo il database rispondeva
 * con il vincolo grezzo ("violates foreign key constraint
 * campo_rapportini_user_id_fkey") e l'amministratore non capiva cosa fare.
 */
async function motivoOreRegistrate(adminClient: SupabaseAdminClient, userId: string): Promise<string | null> {
  const [rap, tim] = await Promise.all([
    adminClient.from("campo_rapportini").select("id", { count: "exact", head: true }).eq("user_id", userId),
    adminClient.from("campo_timbrature").select("id", { count: "exact", head: true }).eq("user_id", userId),
  ]);
  const rapportini: number = rap.count ?? 0;
  const timbrature: number = tim.count ?? 0;
  if (rapportini === 0 && timbrature === 0) return null;
  const parti: string[] = [];
  if (rapportini > 0) parti.push(`${rapportini} rapportin${rapportini === 1 ? "o" : "i"}`);
  if (timbrature > 0) parti.push(`${timbrature} timbratur${timbrature === 1 ? "a" : "e"}`);
  return `Non si può eliminare l'utente: ha ${parti.join(" e ")} a suo nome. Sono ore lavorate e restano con la persona: disattivalo invece di eliminarlo.`;
}

/** Un vincolo del database non va rimandato all'amministratore com'e'. */
function messaggioErroreCancellazione(error: { code?: string; message?: string } | null, cosa: string): string {
  if (error?.code === "23503") {
    return `Non si può eliminare ${cosa}: ci sono ancora dati collegati a questa persona che devono restare. Disattivala invece di eliminarla.`;
  }
  return `Errore eliminazione ${cosa}: ${error?.message ?? "sconosciuto"}`;
}

Deno.serve(conMetriche("delete-company-user", async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: getCorsHeaders(req) });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return jsonResponse(req, { error: "Non autorizzato" }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const userClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user: caller }, error: authError } = await userClient.auth.getUser();
    if (authError || !caller) {
      return jsonResponse(req, { error: "Non autorizzato" }, 401);
    }

    const { userId, reassignToUserId, company_id } = await req.json();
    if (!userId) {
      return jsonResponse(req, { error: "userId richiesto" }, 400);
    }

    const requestedCompanyId = typeof company_id === "string" && company_id.trim()
      ? company_id.trim()
      : null;

    // Il client admin porta con sé l'identità di chi sta cancellando: senza
    // questo il trigger di audit registra la rimozione dell'utente senza
    // sapere chi l'ha ordinata (con la chiave di servizio auth.uid() è nullo).
    const adminClient: SupabaseAdminClient = createClient(supabaseUrl, supabaseServiceKey, {
      global: { headers: auditHeaders(req, caller.id, caller.email ?? null) },
    });

    const { data: callerProfile } = await adminClient
      .from("profiles")
      .select("company_id")
      .eq("id", caller.id)
      .maybeSingle();

    const { data: targetProfileRaw } = await adminClient
      .from("profiles")
      .select("company_id, email")
      .eq("id", userId)
      .maybeSingle();
    const targetProfile = targetProfileRaw as ProfileRow | null;

    if (!targetProfile) {
      return jsonResponse(req, { error: "Utente non trovato" }, 404);
    }

    const targetCompanyId = requestedCompanyId ?? targetProfile.company_id;
    if (!targetCompanyId) {
      return jsonResponse(req, { error: "Azienda non selezionata" }, 400);
    }

    const { data: callerRoles } = await adminClient
      .from("user_roles")
      .select("role")
      .eq("user_id", caller.id);

    // super_admin (con email in allowlist) gestisce la piattaforma: può eliminare
    // anche l'ultimo amministratore di un'azienda. Per i company_admin resta il
    // blocco anti-lockout (vedi guardia "ultimo admin" più sotto).
    const callerIsSuperAdmin = (callerRoles?.some((r: RoleRow) => r.role === "super_admin") ?? false)
      && isSuperAdminEmailAllowed(caller.email);

    const isAuthorized = await hasCompanyAdminAccess(
      adminClient,
      caller.id,
      callerProfile?.company_id,
      callerRoles,
      targetCompanyId,
      caller.email,
    );
    if (!isAuthorized) {
      return jsonResponse(req, { error: "Solo gli amministratori possono eliminare utenti" }, 403);
    }

    const targetBelongsToCompany = await userBelongsToCompany(
      adminClient,
      userId,
      targetProfile.company_id,
      targetCompanyId,
    );
    if (!targetBelongsToCompany) {
      return jsonResponse(req, { error: "L'utente non appartiene all'azienda selezionata" }, 403);
    }

    if (userId === caller.id) {
      return jsonResponse(req, { error: "Non puoi eliminare te stesso" }, 400);
    }

    await validateReassignTarget(adminClient, reassignToUserId, userId, targetCompanyId);

    const { data: targetRoles, error: targetRolesError } = await adminClient
      .from("user_roles")
      .select("role")
      .eq("user_id", userId);
    if (targetRolesError) {
      return jsonResponse(req, { error: "Impossibile verificare i ruoli dell'utente" }, 500);
    }

    const targetIsCompanyAdmin = await userIsAdminInCompany(
      adminClient,
      userId,
      targetProfile.company_id,
      targetRoles,
      targetCompanyId,
    );
    if (targetIsCompanyAdmin && !callerIsSuperAdmin) {
      const adminCount = await countCompanyAdmins(adminClient, targetCompanyId);
      if (adminCount <= 1) {
        return jsonResponse(req, { error: "Impossibile eliminare l'ultimo amministratore aziendale" }, 400);
      }
    }

    const secondaryAccessOnly = targetProfile.company_id !== targetCompanyId;

    // Solo quando l'account sparisce davvero: revocare un accesso secondario
    // non tocca rapportini e timbrature.
    if (!secondaryAccessOnly) {
      const bloccoOre = await motivoOreRegistrate(adminClient, userId);
      if (bloccoOre) return jsonResponse(req, { error: bloccoOre }, 409);
      // Cliente o committente con commesse, fatture, preventivi o documenti: si blocca e si dice perché.
      const bloccoDocumenti = await motivoDocumentiCliente(adminClient, userId);
      if (bloccoDocumenti) return jsonResponse(req, { error: bloccoDocumenti }, 409);
    }

    // Un solo commit per anagrafiche, accessi, audit e identità Auth.
    // Se anche l'ultimo DELETE fallisce, il database ripristina tutto.
    const { data: result, error: deleteError } = await adminClient.rpc("elimina_account_azienda", {
      p_company: targetCompanyId,
      p_user: userId,
      p_actor: caller.id,
      p_reassign: reassignToUserId ?? null,
      p_super_admin: callerIsSuperAdmin,
    });
    if (deleteError) {
      console.error("Cancellazione atomica account fallita:", deleteError);
      const message = ["42501", "P0001", "P0002"].includes(deleteError.code)
        ? deleteError.message
        : messaggioErroreCancellazione(deleteError, "l'account");
      return jsonResponse(req, { error: message }, deleteError.code === "42501" ? 403 : 409);
    }
    if (!result?.success) {
      return jsonResponse(req, { error: "La cancellazione non è stata completata. Riprova." }, 500);
    }
    return jsonResponse(req, result);

  } catch (error: unknown) {
    console.error("delete-company-user error:", error);
    const message = error instanceof Error ? error.message : "Errore interno";
    return jsonResponse(req, { error: message }, 500);
  }
}));
