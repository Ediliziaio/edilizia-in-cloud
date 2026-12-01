import { getCorsHeaders } from "../_shared/headers.ts";
import { requireAuth } from "../_shared/auth.ts";
import {
  authorizeCompanyOpenWa,
  requireCompanyOpenWaSuperAdmin,
} from "../_shared/companyOpenWaAuth.ts";
import { getOwaConfig, owaFetch } from "../_shared/openwaSend.ts";
import { leggiImpostazionePiattaformaEsito } from "../_shared/getPlatformSetting.ts";
import { createCompanyOpenWaHandler } from "../_shared/companyOpenWaHandler.ts";

const handler = createCompanyOpenWaHandler({
  authenticate: async (req) => {
    const a = await requireAuth(req, getCorsHeaders(req));
    return { userId: a.userId, admin: a.supabaseAdmin };
  },
  superAdmin: requireCompanyOpenWaSuperAdmin,
  authorize: authorizeCompanyOpenWa,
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
