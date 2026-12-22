import { SUPER_ADMIN_EMAIL_ALLOWLIST } from "../supabase/functions/_shared/superAdminAllowlist.ts";
import assert from "node:assert/strict";
import {
  type KeyCtx,
  resolveCompany,
} from "../supabase/functions/platform-mcp/lib.ts";
const A = "10000000-0000-4000-8000-000000000001";
const ctx = {
  company_id: A,
  kind: "oauth",
  ambito: "azienda",
  livello: "operativo",
  scopes: ["*"],
  attore: { admin: true },
} as KeyCtx;
const db = {
  from(table: string) {
    assert.equal(table, "companies");
    return {
      select() {
        return this;
      },
      eq(k: string, v: string) {
        assert.equal(k, "id");
        assert.equal(v, A);
        return this;
      },
      maybeSingle() {
        return { data: { id: A, name: "Demo A" } };
      },
    };
  },
} as unknown as Parameters<typeof resolveCompany>[0];
Deno.test("T28 rifiuta B senza interrogarla e accetta solo A", async () => {
  for (const company of ["Demo B", "piattaforma", "Demo", "", null, 42]) {
    await assert.rejects(
      resolveCompany(db, { ...ctx }, { company }),
      /collegamento/,
    );
  }
  for (const company of [undefined, A, " demo A "]) {
    assert.equal((await resolveCompany(db, { ...ctx }, { company })).id, A);
  }
});
import { TOOLS, toolToMcp, visibile } from "./mcp-registro.ts";
import { scopesPerLivello } from "../supabase/functions/platform-mcp/lib.ts";
import { argumentError } from "../supabase/functions/platform-mcp/protocol.ts";
const tool = (name: string) => TOOLS.find((t) => t.name === name)!;
const platform = {
  ...ctx,
  ambito: "piattaforma",
  company_id: null,
  scopes: scopesPerLivello("operativo", false, "piattaforma"),
} as KeyCtx;
Deno.test("S01 S02 T17 ambito piattaforma, 201 imprese e due omonime", async () => {
  assert.equal(visibile(platform, tool("lista_aziende")), false);
  assert.equal(visibile(platform, tool("aziende_piattaforma")), true);
  assert.equal(visibile(ctx, tool("aziende_piattaforma")), false);
  await assert.rejects(resolveCompany(db, platform, {}), /aziende_piattaforma/);
  const data = Array.from(
    { length: 201 },
    (_, id) => ({ id: String(id).padStart(3, "0"), nome: "Demo" }),
  );
  const admin = {
    auth: {
      admin: {
        getUserById: () => ({
          data: { user: { email: SUPER_ADMIN_EMAIL_ALLOWLIST[0] } },
        }),
      },
    },
    rpc: async () => ({ data }),
    from: (t: string) =>
      t === "user_roles"
        ? {
          select: () => ({ eq: () => ({ data: [{ role: "super_admin" }] }) }),
        }
        : ({
          select() {
            return this;
          },
          ilike() {
            return this;
          },
          is() {
            return this;
          },
          limit: () => ({ data: [{ name: "Demo" }, { name: "Demo" }] }),
        }),
  } as unknown as typeof db;
  const call = (cursore: number) =>
    tool("aziende_piattaforma").handler(admin, platform, {
      limite: 200,
      cursore,
    }) as Promise<{ aziende: typeof data; prossimo_cursore: number | null }>;
  const prima = await call(0), ultima = await call(prima.prossimo_cursore!);
  assert.equal(
    new Set([...prima.aziende, ...ultima.aziende].map((a) => a.id)).size,
    201,
  );
  assert.equal(ultima.prossimo_cursore, null);
  await assert.rejects(
    tool("scheda_azienda_piattaforma").handler(admin, platform, {
      company: "Demo",
    }),
    /aziende|UUID/i,
  );
});
Deno.test("A13 rifiuta input errati prima di numerazione o cliente", async () => {
  for (
    const args of [
      { iva: 101 },
      { importo: -1 },
      { importo: 100.001 },
      { iva: 10.221 },
      { data_inizio: "2026-02-29" },
      { data_fine: "2026-04-31" },
    ]
  ) {
    await assert.rejects(
      tool("crea_commessa").handler(db, ctx, {
        descrizione: "Prova",
        cliente: "Demo",
        ...args,
      }),
      /IVA|importo|data|date/i,
    );
  }
});
Deno.test("T01 guida oltre 20 risultati", async () => {
  const schema = toolToMcp(tool("guida_piattaforma")).inputSchema;
  assert.equal(argumentError({ cerca: "a", cursore: 20 }, schema), null);
  const page = (cursore: number) =>
    tool("guida_piattaforma").handler(db, ctx, {
      cerca: "a",
      cursore,
    }) as Promise<{ azioni: { nome: string }[] }>;
  assert.equal(
    new Set(
      [...(await page(0)).azioni, ...(await page(20)).azioni].map((x) =>
        x.nome
      ),
    ).size,
    40,
  );
});
function archivio(rows: Record<string, unknown>[], errore = false) {
  return {
    from(table: string) {
      if (table === "companies") return db.from(table);
      let start = 0, end = rows.length - 1;
      return {
        select() {
          return this;
        },
        eq(k: string, v: string) {
          if (k === "company_id") assert.equal(v, A);
          return this;
        },
        is() {
          return this;
        },
        in() {
          return this;
        },
        order() {
          return this;
        },
        limit(n: number) {
          end = n - 1;
          return this;
        },
        range(i: number, j: number) {
          start = i;
          end = j;
          return this;
        },
        maybeSingle() {
          return { data: { id: A, extraction_status: "review" } };
        },
        then(resolve: (r: unknown) => void) {
          resolve(
            errore
              ? { error: { message: "offline" } }
              : { data: rows.slice(start, end + 1), count: rows.length },
          );
        },
      };
    },
  } as unknown as typeof db;
}
Deno.test("T20 cliente nella fattura 201 con limite uno", async () => {
  const rows = Array.from(
    { length: 201 },
    (_, i) => ({
      numero: i + 1,
      cliente_snapshot: {
        nome: "Mario",
        cognome: i === 200 ? "Rossi" : "Bianchi",
      },
    }),
  );
  const res = await tool("fatture_emesse").handler(archivio(rows), ctx, {
    cliente: "mario rossi",
    limite: 1,
  }) as { fatture: { numero: number }[] };
  assert.deepEqual(res.fatture.map((r) => r.numero), [201]);
});
Deno.test("T19 rilettura di 301 voci senza estrazione o scritture", async () => {
  const rows = Array.from(
    { length: 301 },
    (_, i) => ({ id: i, importo_computo: 10 }),
  );
  const read = tool("voci_computo_importato");
  assert.ok(read);
  assert.equal(visibile(platform, read), false);
  const call = (cursore: number) =>
    read.handler(archivio(rows), { ...ctx, created_by: A }, {
      computo_id: A,
      cursore,
    }) as Promise<
      {
        totale_voci: number;
        prossimo_cursore: number | null;
        voci: typeof rows;
      }
    >;
  const p = await call(0), q = await call(p.prossimo_cursore!);
  assert.equal(p.totale_voci, 301);
  assert.equal(q.prossimo_cursore, null);
  const voci = [...p.voci, ...q.voci];
  assert.equal(new Set(voci.map((r) => r.id)).size, 301);
  assert.equal(voci.reduce((s, r) => s + r.importo_computo, 0), 3010);
  await assert.rejects(
    read.handler(archivio([], true), { ...ctx, created_by: A }, {
      computo_id: A,
    }),
    /lettura/i,
  );
});
Deno.test("A50 paginazione amministratore, 51 commesse e 101 voci", async () => {
  for (
    const [name, n, key] of [
      ["cerca_commesse", 50, "commesse"],
      ["lista_listino", 100, "voci"],
      ["lista_opportunita", 50, "opportunita"],
      ["lista_attivita", 50, "attivita"],
    ] as const
  ) {
    const rows = Array.from(
      { length: n + 1 },
      (_, id) => ({ id, total_amount: 100 }),
    );
    const call = (cursore: number) =>
      tool(name).handler(archivio(rows), {
        ...ctx,
        attore: {
          admin: true,
          ruolo: "company_admin",
          permessi: null,
        },
      }, { limit: n, cursore }) as Promise<
        Record<string, typeof rows> & { prossimo_cursore: number }
      >;
    const p = await call(0), q = await call(p.prossimo_cursore);
    assert.equal(p[key].length, n);
    assert.equal(q[key][0].id, n);
    assert.equal(q.prossimo_cursore, null);
    if (name === "cerca_commesse") {
      assert.equal(q[key][0].total_amount, 100);
    }
  }
});
Deno.test("S10 scadenze entro sette giorni inclusi, niente prove già scadute", async () => {
  const ora = Date.parse("2026-12-20T12:00:00Z");
  const real = Date.now;
  Date.now = () => ora;
  try {
    const aziende = [-1, 0, 7, 8].map((n) => ({
      id: n,
      name: "Demo",
      trial_ends_at: new Date(ora + n * 86400000).toISOString(),
      subscription_plans: { name: "Base" },
    }));
    const admin = {
      auth: {
        admin: {
          getUserById: () => ({
            data: { user: { email: SUPER_ADMIN_EMAIL_ALLOWLIST[0] } },
          }),
        },
      },
      rpc: () => ({ data: [] }),
      from: (table: string) => ({
        data: table === "companies" ? aziende : [],
        select() {
          return this;
        },
        order() {
          return this;
        },
        is() {
          return this;
        },
        eq() {
          return table === "user_roles"
            ? { data: [{ role: "super_admin" }] }
            : this;
        },
        gte(_: string, d: string) {
          this.data = this.data.filter((a) => a.trial_ends_at >= d);
          return this;
        },
        lte(_: string, d: string) {
          this.data = this.data.filter((a) => a.trial_ends_at <= d);
          return this;
        },
      }),
    } as unknown as typeof db;
    const r = await tool("aziende_a_rischio").handler(admin, platform, {
      giorni_prova: 7,
    }) as { prove_in_scadenza: { giorni_residui: number }[] };
    assert.deepEqual(r.prove_in_scadenza.map((p) => p.giorni_residui), [0, 7]);
  } finally {
    Date.now = real;
  }
});

Deno.test("Computo nativo · sette operazioni, ambito, permessi, sola lettura e conferme", () => {
  const letture = [
    "cerca_preventivi_computo",
    "leggi_preventivo_computo",
    "pdf_preventivo_computo",
    "anteprima_revisione_preventivo_computo",
    "anteprima_commessa_preventivo_computo",
  ];
  const scritture = [
    "salva_revisione_preventivo_computo",
    "converti_preventivo_computo",
  ];
  const profilo = (
    permessi: Record<string, boolean> = {},
    moduli = ["preventivi_crm"],
  ): KeyCtx => ({
    ...ctx,
    attore: {
      admin: false,
      ruolo: "company_staff",
      moduli: new Set(moduli),
      permessi: {
        can_view_preventivi: true,
        can_edit_preventivi: true,
        can_view_orders: true,
        can_edit_orders: true,
        can_view_customers: true,
        ...permessi,
      },
    },
  });
  for (const nome of [...letture, ...scritture]) {
    const t = tool(nome);
    assert.ok(visibile(profilo(), t), nome);
    for (
      const vietato of [
        platform,
        { ...ctx, kind: "api_key" as const },
        profilo({}, []),
        profilo({ can_view_preventivi: false }),
        profilo({ can_view_order_amounts: false }),
        profilo({ only_assigned: true }),
      ]
    ) {
      assert.equal(visibile(vietato, t), false, nome);
    }
    assert.equal(
      visibile(profilo({ sola_lettura: true }), t),
      letture.includes(nome),
    );
    if (scritture.includes(nome)) {
      assert.equal(visibile({ ...profilo(), livello: "proponi" }, t), false);
      const schema = toolToMcp(t).inputSchema;
      for (const campo of ["confirmed", "request_id", "codice"]) {
        assert.ok(schema.required.includes(campo));
      }
    }
  }
  for (
    const nome of [
      "anteprima_commessa_preventivo_computo",
      "converti_preventivo_computo",
    ]
  ) {
    for (const permesso of ["can_view_customers", "can_view_orders"]) {
      assert.equal(visibile(profilo({ [permesso]: false }), tool(nome)), false);
    }
    assert.equal(
      visibile(profilo({ only_my_warehouse: true }), tool(nome)),
      false,
    );
  }
});

Deno.test("Piano squadra, acquisti e margini rispettano il profilo e il livello operativo", () => {
  const staff = (delta: Record<string, boolean> = {}): KeyCtx => ({
    ...ctx,
    attore: {
      admin: false,
      ruolo: "company_staff",
      permessi: {
        can_view_orders: true,
        can_view_calendar: true,
        can_view_all_team_calendar: true,
        can_edit_orders: true,
        can_view_operai: true,
        can_view_costs: true,
        can_view_margins: true,
        can_manage_purchasing: true,
        can_view_order_amounts: true,
        ...delta,
      },
    },
  });
  const diritti = {
    disponibilita_squadra: "can_view_operai",
    anteprima_piano_squadra: "can_view_all_team_calendar",
    salva_piano_squadra: "can_edit_orders",
    conto_economico_commessa: "can_view_margins",
    fabbisogno_acquisti_commessa: "can_manage_purchasing",
  };
  for (const [nome, permesso] of Object.entries(diritti)) {
    const t = tool(nome);
    assert.ok(visibile(staff(), t), nome);
    for (
      const vietato of [
        platform,
        { ...ctx, kind: "api_key" as const },
        staff({ only_assigned: true }),
        staff({ only_my_warehouse: true }),
        staff({ [permesso]: false }),
      ]
    ) {
      assert.equal(visibile(vietato, t), false, nome);
    }
  }
  const salva = tool("salva_piano_squadra");
  assert.equal(visibile(staff({ sola_lettura: true }), salva), false);
  assert.equal(visibile({ ...staff(), livello: "proponi" }, salva), false);
  for (
    const campo of ["confirmed", "request_id", "revisione", "giorni", "profili"]
  ) {
    assert.ok(toolToMcp(salva).inputSchema.required.includes(campo), campo);
  }
  for (
    const permesso of [
      "can_view_order_amounts",
      "can_view_costs",
      "can_view_orders",
    ]
  ) {
    assert.equal(
      visibile(staff({ [permesso]: false }), tool("conto_economico_commessa")),
      false,
    );
  }
});
