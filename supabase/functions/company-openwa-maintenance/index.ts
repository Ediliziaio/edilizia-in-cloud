import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { requireInternalSecret } from "../_shared/auth.ts";
import { getOwaConfig, owaFetch } from "../_shared/openwaSend.ts";
import { maintainCompanyOpenWa } from "../_shared/companyOpenWaOperations.ts";
Deno.serve(async (req) => {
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
    const result = await maintainCompanyOpenWa(
      admin,
      (path) => owaFetch(cfg, path, undefined, 8000),
    );
    return new Response(JSON.stringify(result), {
      status: result.failed ? 503 : 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (e) {
    if (e instanceof Response) return e;
    return new Response(JSON.stringify({ error: "Maintenance failed" }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    });
  }
});
