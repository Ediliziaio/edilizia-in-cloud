import { previewAudience } from "./handler.ts";

Deno.test("anteprima di sola lettura con esclusioni, storico e visibilità parziale", async () => {
  const original = globalThis.fetch;
  const env = {
    SUPABASE_URL: "https://demo.invalid",
    SUPABASE_ANON_KEY: "local-anon",
    SUPABASE_SERVICE_ROLE_KEY: "local-admin",
  };
  const previous = new Map(Object.keys(env).map(key => [key, Deno.env.get(key)]));
  const rows = ["a@example.test"," A@example.test ","errata","b@example.test","c@example.test"]
    .map((email, i) => ({ id: String(i), email }));
  let partial = false;
  let unavailable = false;
  let posted = false;
  try {
    for (const [k,v] of Object.entries(env)) Deno.env.set(k,v);
    globalThis.fetch = async (input, init) => {
      const req = new Request(input, init);
      const url = new URL(req.url);
      if (req.method !== "GET") { posted = true; throw Error("Scrittura imprevista"); }
      if (url.pathname === "/auth/v1/user") return Response.json({ id: "local-user" });
      if (url.pathname.endsWith("/email_campaigns")) {
        if (url.searchParams.get("company_id") !== "eq.demo") return Response.json(null, {status:406});
        return Response.json({ id: "promo", company_id: "demo", recipient_filter: null });
      }
      if (url.pathname.endsWith("/marketing_contacts")) {
        if (url.searchParams.get("deleted_at") !== "is.null" || url.searchParams.getAll("tags").length !== 2)
          throw Error("Filtri mancanti");
        return Response.json(partial && req.headers.get("apikey") === env.SUPABASE_ANON_KEY ? rows.slice(1) : rows);
      }
      if (url.pathname.endsWith("/email_suppressions")) return unavailable
        ? Response.json({message:"Errore"}, {status:400})
        : Response.json([{ email_normalized:"b@example.test", company_id:"demo", reason:"unsubscribe" }]);
      if (url.pathname.endsWith("/email_logs")) return Response.json(url.searchParams.get("offset") === "0" ? [{ contact_id:"4" }] : []);
      throw Error("Endpoint imprevisto");
    };
    const run = (companyId = "demo") => previewAudience(new Request("https://demo.invalid/preview", {
      method:"POST", headers:{ Authorization:"Bearer test-only", Origin:"https://app.ediliziaincloud.com" },
      body: JSON.stringify({ companyId, campaignId:"promo", segment:{ groups:[["a","b"],["c"]] } }),
    }));
    const response = await run();
    const counts = await response.json();
    if (response.status !== 200 || counts.eligible !== 1 || counts.invalid !== 1 ||
        counts.duplicates !== 1 || counts.alreadySent !== 1 || counts.suppressed !== 1 ||
        JSON.stringify(counts).includes("@")) throw Error(JSON.stringify(counts));
    if ((await run("other")).status !== 403) throw Error("Azienda errata");
    partial = true;
    if ((await run()).status !== 409) throw Error("Contatti parziali");
    partial = false;
    unavailable = true;
    if ((await run()).status !== 503 || posted) throw Error("Verifica incompleta");
  } finally {
    globalThis.fetch = original;
    for (const [key,value] of previous) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key,value);
    }
  }
});
