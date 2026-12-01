import { getCorsHeaders } from "../_shared/headers.ts";
import { requireAuth, requireRole } from "../_shared/auth.ts";
import { verifyCompanyAccess } from "../_shared/companyAuth.ts";
import { getOwaConfig, owaFetch } from "../_shared/openwaSend.ts";
import { leggiImpostazionePiattaformaEsito } from "../_shared/getPlatformSetting.ts";
import { createCompanyOpenWaHandler } from "../_shared/companyOpenWaHandler.ts";

const handler = createCompanyOpenWaHandler({
  authenticate: async (req) => {
    const a = await requireAuth(req, getCorsHeaders(req));
    return { userId: a.userId, admin: a.supabaseAdmin };
  },
  superAdmin: async (admin, user) => {
    await requireRole(admin, user, ["super_admin"], {});
  },
  authorize: async (admin, user, company, permissions) => {
    // Super-admin privileges always pass through the email allowlist.
    const { data: roles, error: rolesError } = await admin.from("user_roles")
      .select("role").eq("user_id", user);
    if (rolesError) throw new Response(null, { status: 403 });
    if (roles?.some((r: any) => r.role === "super_admin")) {
      await requireRole(admin, user, ["super_admin"], {});
      return;
    }
    try {
      await verifyCompanyAccess(admin, user, company);
      const { data: profile, error } = await admin.from("profiles").select(
        "is_blocked",
      ).eq("id", user).maybeSingle();
      if (error || !profile || profile.is_blocked) throw new Error("blocked");
      for (const permission of permissions) {
        const { data, error } = await admin.rpc("has_permission_for_company", {
          _user_id: user,
          _permission: permission,
          _company_id: company,
        });
        if (!error && data === true) return;
      }
    } catch { /* fail closed */ }
    throw new Response(
      JSON.stringify({
        error: "Non autorizzato per questa azienda o operazione.",
      }),
      {
        status: 403,
        headers: {
          ...getCorsHeaders(new Request("https://localhost")),
          "Content-Type": "application/json",
        },
      },
    );
  },
  remote: async (path, init) => {
    const cfg = await getOwaConfig();
    if (!cfg.baseUrl.startsWith("https://")) {
      throw new Error("Tenant gateway requires HTTPS");
    }
    return owaFetch(cfg, path, init, 12000);
  },
  webhook: async () => {
    const r = await leggiImpostazionePiattaformaEsito("openwa_webhook_secret");
    if (!r.letturaRiuscita || !r.valore.trim()) {
      throw new Error("Webhook secret unavailable");
    }
    return {
      url: `${
        Deno.env.get("SUPABASE_URL")
      }/functions/v1/company-openwa-webhook`,
      secret: r.valore.trim(),
    };
  },
});
Deno.serve((req) => handler(req, getCorsHeaders(req)));
