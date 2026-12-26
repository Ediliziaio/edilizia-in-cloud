// Deno provides the runtime types; avoid a network-only type import at deployment.
import { createClient } from "npm:@supabase/supabase-js@2.106.2";
import { esitoDominio, type StatoCloudflare } from "../_shared/dominioProprio.ts";
import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

/** CNAME e indirizzi dal DNS pubblico. */
async function leggiDns(dominio: string): Promise<{ cname: string | null; haIndirizzo: boolean }> {
  try {
    const risposta = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(dominio)}&type=A`, {
      headers: { Accept: "application/dns-json" },
      signal: AbortSignal.timeout(10_000),
    });
    const { Answer = [] } = await risposta.json() as { Answer?: { type: number; data: string }[] };
    // Il primo CNAME è quello del cliente; gli eventuali successivi sono nostri.
    const cname = Answer.find((r) => r.type === 5)?.data?.replace(/\.$/, "").toLowerCase() ?? null;
    return { cname, haIndirizzo: Answer.some((r) => r.type === 1) };
  } catch {
    return { cname: null, haIndirizzo: false };
  }
}

/**
 * Lo stato del dominio nel progetto Pages. Se non c'è (configurato quando
 * mancava la chiave) lo aggiunge: col solo CNAME il sito risponde 522.
 */
async function statoSuCloudflare(dominio: string): Promise<StatoCloudflare | null> {
  const chiave = Deno.env.get("CLOUDFLARE_API_TOKEN");
  const conto = Deno.env.get("CLOUDFLARE_ACCOUNT_ID");
  if (!chiave || !conto) return null;
  const progetto = Deno.env.get("CLOUDFLARE_PROJECT_NAME") ?? "edilizia-in-cloud";
  const base = `https://api.cloudflare.com/client/v4/accounts/${conto}/pages/projects/${progetto}/domains`;
  const headers = { Authorization: `Bearer ${chiave}`, "Content-Type": "application/json" };
  try {
    let risposta = await fetch(`${base}/${encodeURIComponent(dominio)}`, { headers, signal: AbortSignal.timeout(10_000) });
    if (risposta.status === 404) {
      risposta = await fetch(base, {
        method: "POST", headers, body: JSON.stringify({ name: dominio }), signal: AbortSignal.timeout(15_000),
      });
    }
    if (!risposta.ok) {
      console.error(`[verify-custom-domain] Cloudflare ha risposto ${risposta.status} per ${dominio}`);
      return null;
    }
    return (await risposta.json())?.result ?? null;
  } catch (err) {
    console.error("[verify-custom-domain] Cloudflare non raggiungibile:", err);
    return null;
  }
}

/** Apre davvero https://dominio: prova insieme DNS, certificato e che ci sia la nostra app. */
async function provaSito(dominio: string): Promise<boolean> {
  try {
    const risposta = await fetch(`https://${dominio}/versione-minima.json`, {
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    return risposta.ok && typeof (await risposta.json())?.minima === "string";
  } catch {
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: getCorsHeaders(req) });
  }

  try {
    const { company_id } = await req.json();
    if (!company_id) return errorResponse("company_id richiesto");

    // Auth check
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return errorResponse("Non autorizzato", 401);
    }
    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authErr } = await supabase.auth.getUser(token);
    if (authErr || !user?.id) {
      return errorResponse("Token non valido", 401);
    }

    const userId = user.id;

    // Verify caller belongs to the company (or is super_admin)
    const { data: callerRoles } = await supabase.from("user_roles").select("role").eq("user_id", userId);
    const isSuperAdmin = (callerRoles || []).some((r: any) => r.role === "super_admin");
    if (!isSuperAdmin) {
      const { data: callerProfile } = await supabase.from("profiles").select("company_id").eq("id", userId).maybeSingle();
      if (!callerProfile || callerProfile.company_id !== company_id) {
        return errorResponse("Non autorizzato", 403);
      }
    }

    // Load branding
    const { data: branding, error } = await supabase
      .from("company_branding")
      .select("custom_domain, custom_domain_cname")
      .eq("company_id", company_id)
      .single();

    if (error || !branding?.custom_domain) {
      return errorResponse("Nessun dominio configurato");
    }
    // custom_domain_cname può essere null per domini impostati fuori dal flusso di
    // provisioning → fallback al target di default (allineato alla UI), così la
    // verifica non va in dead-end.
    const expectedRaw = branding.custom_domain_cname
      ?? `${Deno.env.get("CLOUDFLARE_PROJECT_NAME") ?? "edilizia-in-cloud"}.pages.dev`;

    const dominio = branding.custom_domain.toLowerCase();
    const cnameAtteso = expectedRaw.toLowerCase().replace(/\.$/, "");
    const [dns, cloudflare, sitoRisponde] = await Promise.all([
      leggiDns(dominio),
      statoSuCloudflare(dominio),
      provaSito(dominio),
    ]);
    const esito = esitoDominio({ ...dns, cnameAtteso, cloudflare, sitoRisponde });

    if (esito.verified) {
      const { error: erroreSalvataggio } = await supabase
        .from("company_branding")
        .update({
          custom_domain_verified: true,
          custom_domain_verified_at: new Date().toISOString(),
        })
        .eq("company_id", company_id)
        // Se nel frattempo il dominio è cambiato, questa prova non vale più.
        .eq("custom_domain", branding.custom_domain);
      if (erroreSalvataggio) return errorResponse("Dominio pronto, ma non sono riuscito a salvarlo. Riprova.", 500);

      return jsonResponse({ verified: true });
    }

    return jsonResponse(esito);
  } catch (err) {
    return errorResponse("Errore interno: " + String(err), 500);
  }
});
