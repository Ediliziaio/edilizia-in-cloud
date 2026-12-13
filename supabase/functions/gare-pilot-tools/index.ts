import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, origineAmmessa } from "../_shared/headers.ts";
import { checkRateLimit } from "../_shared/rateLimit.ts";
import { companyId, parseAction, termRequest, validTerms } from "./tools.ts";
import { searchTed } from "./ted.mjs";

const url = Deno.env.get("SUPABASE_URL")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const auth = { persistSession: false, autoRefreshToken: false };

Deno.serve(async (req) => {
  const headers = { ...getCorsHeaders(req), "Cache-Control": "no-store" };
  const fail = (status: number, error: string) =>
    Response.json({ error }, { headers, status });
  const origin = req.headers.get("origin");
  if (origin && !origineAmmessa(origin)) {
    return fail(403, "Origine non consentita.");
  }
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (
    req.method !== "POST" ||
    !req.headers.get("content-type")?.startsWith("application/json")
  ) return fail(405, "Richiesta non valida.");
  const Authorization = req.headers.get("authorization") ?? "";
  if (!/^Bearer [\w.-]+$/.test(Authorization)) {
    return fail(401, "Sessione richiesta.");
  }
  const client = createClient(url, anon, {
    auth,
    global: { headers: { Authorization } },
  });
  try {
    const { data: { user }, error } = await client.auth.getUser(
      Authorization.slice(7),
    );
    if (error || !user || user.is_anonymous) {
      return fail(401, "Sessione non valida.");
    }
    const role = await client.rpc("gare_pilot_role", { cid: companyId });
    if (role.error || !["admin", "editor"].includes(role.data)) {
      return fail(403, "Pilota non autorizzato.");
    }
    const reader = req.body?.getReader();
    if (!reader) return fail(400, "Richiesta vuota.");
    const bytes = new Uint8Array(8192);
    let length = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (length + value.length > bytes.length) {
        await reader.cancel();
        return fail(413, "Richiesta troppo grande.");
      }
      bytes.set(value, length);
      length += value.length;
    }
    const input = parseAction(
      await new Response(bytes.slice(0, length)).json().catch(() => null),
    );
    if (!input) return fail(400, "Controlla i parametri della ricerca.");
    const limit = await checkRateLimit({
      functionName: "gare-pilot-tools-" + input.action,
      callerId: user.id,
      maxCalls: input.action === "terms" ? 4 : 12,
      windowSeconds: 60,
    });
    if (!limit.allowed) {
      return fail(429, "Limite temporaneo. Riprova tra un minuto.");
    }
    if (input.action === "terms") {
      const secret = Deno.env.get("GARE_AI_BRIDGE_SECRET");
      const model = Deno.env.get("GARE_OPENROUTER_MODEL") || "openrouter/free";
      if (
        !secret || Deno.env.get("GARE_OPENROUTER_PROFILE") !== "free" ||
        !(model === "openrouter/free" || model.endsWith(":free"))
      ) {
        return fail(
          503,
          "Profilo gratuito non disponibile. Usa la ricerca letterale.",
        );
      }
      const upstream = await fetch(url + "/functions/v1/gare-pilot-ai", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(100000),
        headers: {
          Authorization,
          apikey: anon,
          "X-Gare-AI-Key": secret,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(termRequest(input.query, model)),
      });
      if (!upstream.ok) {
        return fail(
          503,
          "Modello gratuito non disponibile. Usa la ricerca letterale.",
        );
      }
      const result = await upstream.json();
      if (
        result.usage?.cost_usd !== 0 || result.usage.cost_is_estimated !== false
      ) return fail(503, "Costo zero non confermato.");
      const terms = validTerms(result.content);
      if (!terms.length) return fail(422, "Nessun termine verificabile.");
      return Response.json({ terms }, { headers });
    }
    const { data: source, error: readError } = await client.from("gare_sources")
      .select("id,key,enabled,company_id").eq("company_id", companyId).eq(
        "key",
        "TED",
      ).single();
    if (readError || !source?.enabled) {
      return fail(403, "Consultazione TED disattivata per questa azienda.");
    }
    // The trusted writer is only created after checking the user, role and source under RLS.
    const service = createClient(
      url,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth },
    );
    const result = await searchTed(
      service,
      { client, companyId },
      source,
      input,
    );
    return Response.json({
      ...result,
      notices: result.notices.map(({ id, fetched_at, normalized }) => ({
        id,
        fetched_at,
        normalized,
      })),
    }, { headers });
  } catch {
    return fail(
      503,
      "Consultazione non riuscita. Controlla la richiesta e riprova.",
    );
  }
});
