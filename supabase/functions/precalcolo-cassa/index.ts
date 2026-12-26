import { createClient } from "supabase-js";
import { requireAuth } from "../_shared/auth.ts";
import { getCorsHeaders, jsonResponse } from "../_shared/headers.ts";
import {
  letturaCompleta,
  loadForecastDataset,
  type ReadClient,
} from "../../../src/lib/finance/caricaPrevisionale.ts";
import { incrementalReads } from "./incremental.ts";

// 26/12/2026: la ritenuta dei bonus conta solo sulla parte pagata con bonifico parlante (caricaPrevisionale).
Deno.serve(async (req) => {
  const headers = {
    ...getCorsHeaders(req),
    "Cache-Control": "private, no-store",
  };
  if (req.method === "OPTIONS") return new Response(null, { headers });
  const skip = () => jsonResponse(null, 200, headers);
  if (req.method !== "POST") {
    return new Response(null, { status: 405, headers });
  }
  try {
    const { userId, supabaseAdmin } = await requireAuth(req, headers);
    const { companyId, today } = await req.json();
    if (
      typeof companyId !== "string" || !/^[a-f0-9-]{36}$/i.test(companyId) ||
      today !==
        new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" })
    ) return skip();

    // Solo il chiamante legge le fonti, con gli stessi filtri e diritti del browser.
    const authorization = req.headers.get("Authorization")!;
    const client = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      {
        global: { headers: { Authorization: authorization } },
        auth: { persistSession: false, autoRefreshToken: false },
      },
    );
    const { error: denied } = await client.rpc("assert_company_access", {
      p_company_id: companyId,
    });
    if (denied) return skip();
    const bytes = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode("v1:" + authorization),
    );
    const key = {
      p_company: companyId,
      p_user: userId,
      p_day: today,
      p_session: Array.from(
        new Uint8Array(bytes),
        (x) => x.toString(16).padStart(2, "0"),
      ).join(""),
    };
    const { data: snapshot, error } = await supabaseAdmin.rpc(
      "precalcolo_cassa_edge",
      key,
    );
    if (error || !snapshot) return skip();
    if (snapshot.result) return jsonResponse(snapshot.result, 200, headers);
    const blocks = incrementalReads(
      snapshot.versions,
      snapshot.previous,
      snapshot.sources,
    );
    const result = await loadForecastDataset(
      companyId,
      today,
      client as unknown as ReadClient,
      365,
      true,
      blocks.read,
    );
    // Le rate senza importo di chi non ha il permesso non sono una lettura fallita: si conservano così.
    if (
      !letturaCompleta(result) ||
      result.opening.warning?.startsWith("Aggiornamento dei saldi") ||
      result.warnings.some((w) => w.includes("Stima IVA non disponibile"))
    ) return skip();
    const { data: confirmed, error: failed } = await supabaseAdmin.rpc(
      "precalcolo_cassa_edge",
      {
        ...key,
        p_expected: snapshot.versions,
        p_result: result,
        p_sources: blocks.sources,
      },
    );
    // Un movimento arrivato durante la lettura rende inutilizzabile il risultato.
    return failed || confirmed !== true
      ? skip()
      : jsonResponse(result, 200, headers);
  } catch (error) {
    if (error instanceof Response) return error;
    return skip();
  }
});
