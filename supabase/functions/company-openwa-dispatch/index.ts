import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { requireInternalSecret } from "../_shared/auth.ts";
import {
  authorizeCompanyOpenWa,
  requireCompanyOpenWaSuperAdmin,
} from "../_shared/companyOpenWaAuth.ts";
import { createCompanyOpenWaHandler } from "../_shared/companyOpenWaHandler.ts";
import { dispatchCompanyOpenWaQueue } from "../_shared/companyOpenWaQueue.ts";
import { getOwaConfig, owaFetch } from "../_shared/openwaSend.ts";

Deno.serve(async (req) => {
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };
  if (req.method !== "POST") {
    return new Response(null, { status: 405, headers });
  }
  try {
    requireInternalSecret(req, {});
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } },
    );
    const report = await dispatchCompanyOpenWaQueue(admin, {
      send: async (job) => {
        // Only this authenticated internal worker can construct the subject; the
        // queued actor is re-authorized by the normal company authorizer on each send.
        const handler = createCompanyOpenWaHandler({
          authenticate: async () => ({ admin, userId: job.actor_id }),
          superAdmin: requireCompanyOpenWaSuperAdmin,
          authorize: authorizeCompanyOpenWa,
          remote: async (path, init) => {
            const cfg = await getOwaConfig();
            if (!cfg.baseUrl.startsWith("https://")) {
              throw new Error("HTTPS required");
            }
            return owaFetch(cfg, path, init, 12000);
          },
          webhook: async () => {
            throw new Error("Worker cannot create a session");
          },
        });
        const response = await handler(
          new Request("https://internal/company-openwa", {
            method: "POST",
            body: JSON.stringify({
              action: "send_text",
              company_id: job.company_id,
              session_id: job.session_id,
              contact_id: job.contact_id,
              text: job.body,
              request_id: job.id,
            }),
          }),
        );
        return {
          status: response.status,
          body: await response.json().catch(() => ({})),
        };
      },
    });
    return new Response(JSON.stringify(report), {
      headers,
      status: report.unknown ? 207 : 200,
    });
  } catch (e) {
    if (e instanceof Response) return e;
    return new Response(
      JSON.stringify({ error: "Dispatch unavailable, retry" }),
      { status: 503, headers },
    );
  }
});
