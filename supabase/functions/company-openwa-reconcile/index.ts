// Aggiorna anche le sottoscrizioni delle linee già collegate.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { requireInternalSecret } from "../_shared/auth.ts";
import { getOwaConfig, owaFetch } from "../_shared/openwaSend.ts";
import { reconcileCompanyOpenWa } from "../_shared/companyOpenWaReconcile.ts";
Deno.serve(async (req) => {
  const headers = { "Content-Type": "application/json" };
  if (req.method !== "POST") return new Response(null, { status: 405 });
  try {
    requireInternalSecret(req, {});
    const cfg = await getOwaConfig();
    if (!cfg.baseUrl.startsWith("https://")) throw new Error("HTTPS required");
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } },
    );
    const report = await reconcileCompanyOpenWa(
      admin,
      (path, init) => owaFetch(cfg, path, init, 8000),
      Deno.env.get("SUPABASE_URL") + "/functions/v1/company-openwa-webhook",
    );
    return new Response(JSON.stringify(report), {
      headers,
      status: report.failed ? 503 : 200,
    });
  } catch (e) {
    if (e instanceof Response) return e;
    return new Response(JSON.stringify({ error: "Reconciliation failed" }), {
      status: 503,
      headers,
    });
  }
});
