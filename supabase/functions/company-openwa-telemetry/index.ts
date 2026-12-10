import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  validateCompanyWaTelemetry,
  verifyTelemetrySecret,
} from "../_shared/companyOpenWaTelemetry.ts";
Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response(null, { status: 405 });
  if (
    !verifyTelemetrySecret(
      Deno.env.get("OPENWA_MONITORING_SECRET"),
      req.headers.get("x-openwa-monitoring-secret"),
    )
  ) return new Response(null, { status: 401 });
  if (Number(req.headers.get("content-length") ?? 0) > 4096) {
    return new Response(null, { status: 413 });
  }
  try {
    const raw = await req.text();
    if (raw.length > 4096) return new Response(null, { status: 413 });
    const body = validateCompanyWaTelemetry(JSON.parse(raw));
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false } },
    );
    const { error } = await admin.from("company_openwa_health").upsert(body, {
      onConflict: "singleton",
    });
    return new Response(JSON.stringify({ ok: !error }), {
      status: error ? 503 : 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch {
    return new Response(null, { status: 400 });
  }
});
