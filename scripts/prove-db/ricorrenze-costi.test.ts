// Test dell'handler reale con trasporto Supabase in memoria. Eseguire senza --allow-net.
Deno.test("Ricorrenze con JWT, cron e reinvio idempotente", async () => {
  const prima = { serve: Deno.serve, fetch: globalThis.fetch };
  const env = {
    SUPABASE_URL: "https://example.invalid",
    SUPABASE_SERVICE_ROLE_KEY: "service-test",
    SUPABASE_ANON_KEY: "anon-test",
    INTERNAL_CRON_SECRET: "cron-test",
  };
  const backup = Object.keys(env).map((k) => [k, Deno.env.get(k)] as const);
  let handler!: (req: Request) => Promise<Response>;
  const verifica = (ok: boolean, motivo: string) => {
    if (!ok) throw new Error(motivo);
  };
  const righe = new Set<string>();
  let solaLettura = false, cron = false, accessi = 0;
  try {
    for (const [k, v] of Object.entries(env)) Deno.env.set(k, v);
    Object.assign(Deno, {
      serve: (fn: typeof handler) => {
        handler = fn;
      },
    });
    globalThis.fetch = async (input, init) => {
      const req = new Request(input, init);
      const url = new URL(req.url);
      if (url.pathname.endsWith("/user")) {
        return Response.json({ id: "utente" });
      }
      if (url.pathname.endsWith("/user_can_access_company")) {
        return Response.json((await req.json()).p_company_id === "demo");
      }
      if (url.pathname.endsWith("/utente_sola_lettura")) {
        return Response.json(solaLettura);
      }
      accessi++;
      verifica(url.pathname.endsWith("/company_costs"), "risorsa");
      verifica(
        req.headers.get("authorization") ===
          (cron ? "Bearer service-test" : "Bearer utente"),
        "ruolo",
      );
      if (req.method === "HEAD") return new Response(null);
      if (req.method === "GET") {
        verifica(
          url.searchParams.get("annullato_il") === "is.null",
          "annullati",
        );
        if (url.searchParams.get("select") === "company_id") {
          return Response.json([{ company_id: "demo" }]);
        }
        verifica(url.searchParams.get("company_id") === "eq.demo", "azienda");
        return Response.json([{
          name: "Affitto",
          recurrence: "monthly",
          due_date: "2010-01-31",
          amount: 120,
          order_id: "lavoro",
        }]);
      }
      verifica(
        req.headers.get("prefer")?.includes("ignore-duplicates") === true,
        "duplicati",
      );
      const nuovi = [];
      for (const row of await req.json()) {
        verifica(
          row.recurrence === "once" && !row.recurrence_auto &&
            row.order_id === "lavoro" && row.company_id === "demo",
          "dati",
        );
        if (!righe.has(row.due_date)) nuovi.push({ id: row.due_date });
        righe.add(row.due_date);
      }
      return Response.json(nuovi);
    };
    await import("../../supabase/functions/generate-recurring-costs/index.ts");
    const invoca = (company_id?: string) =>
      handler(
        new Request(env.SUPABASE_URL, {
          method: "POST",
          headers: cron
            ? { "x-cron-secret": "cron-test" }
            : { Authorization: "Bearer utente" },
          body: JSON.stringify({ company_id }),
        }),
      );
    verifica((await invoca()).status === 400, "azienda obbligatoria");
    verifica((await invoca("altra")).status === 403, "altra azienda");
    solaLettura = true;
    verifica(
      (await invoca("demo")).status === 403 && accessi === 0,
      "sola lettura",
    );
    solaLettura = false;
    verifica((await (await invoca("demo")).json()).created === 3, "tre rate");
    verifica((await (await invoca("demo")).json()).created === 0, "reinvio");
    cron = true;
    const esito = await (await invoca()).json();
    verifica(
      esito.success && esito.aziende === 1 && esito.created === 0,
      "cron",
    );
  } finally {
    globalThis.fetch = prima.fetch;
    Object.assign(Deno, { serve: prima.serve });
    for (const [k, v] of backup) {
      if (v === undefined) Deno.env.delete(k);
      else Deno.env.set(k, v);
    }
  }
});
