import { TOOLS, toolToMcp, visibile } from "./mcp-registro.ts";
import {
  type KeyCtx,
  richiedeConferma,
  scopesPerLivello,
} from "../supabase/functions/platform-mcp/lib.ts";
import {
  moduloStrumento,
  REGOLE_STRUMENTI,
  richiedeSessionePersonale,
  SOLO_AMMINISTRATORI,
} from "../supabase/functions/platform-mcp/permessiStrumenti.ts";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const strumenti = TOOLS.map((t) => {
  const api = toolToMcp(t);
  assert.ok(t.description.trim() && t.inputSchema.type === "object", t.name);
  for (const p of api.inputSchema.required) {
    assert.ok(Object.hasOwn(api.inputSchema.properties, p), t.name + " " + p);
  }
  const regola = t.scope?.startsWith("platform:")
    ? "super_admin"
    : SOLO_AMMINISTRATORI.includes(t.name)
    ? "admin"
    : REGOLE_STRUMENTI[t.name];
  assert.ok(regola, t.name);
  return {
    nome: t.name,
    scope: t.scope,
    regola,
    modulo: moduloStrumento(t.name),
    personale: richiedeSessionePersonale(t.name),
    conferma: richiedeConferma(t),
    schema: createHash("sha256").update(JSON.stringify(api)).digest("hex"),
  };
});
assert.equal(new Set(strumenti.map((t) => t.nome)).size, TOOLS.length);
const profili = [];
for (
  const [profilo, ruolo, permessi] of [
    ["Piattaforma", "super_admin", {}],
    ["Admin A", "company_admin", {}],
    ["Admin B", "company_admin", {}],
    ["Commerciale assegnato", "salesperson", {
      only_assigned: true,
      can_view_orders: true,
      can_view_marketing_contacts: true,
      can_view_marketing_opportunities: true,
    }],
    ["Magazziniere limitato", "company_staff", {
      only_my_warehouse: true,
      can_view_orders: true,
      can_view_order_amounts: false,
      can_view_warehouse: true,
    }],
    ["Responsabile cantiere", "company_staff", {
      can_view_orders: true,
      can_view_warehouse: true,
      can_view_costs: true,
    }],
    ["Operatore senza costi", "employee", {
      can_view_orders: true,
      can_view_order_amounts: false,
      can_view_costs: false,
    }],
    ["Revocato", "company_staff", {}],
    ["Moduli spenti", "company_admin", {}],
    ["API azienda", "company_admin", {}],
  ] as const
) {
  const key = profilo === "API azienda";
  const ambito = ruolo === "super_admin" ? "piattaforma" : "azienda";
  for (
    const livello of key ? ["chiave"] : ["consulente", "proponi", "operativo"]
  ) {
    for (
      const invii of key || livello === "consulente" || !ruolo.endsWith("admin")
        ? [false]
        : [false, true]
    ) {
      const ctx = {
        kind: key ? "api_key" : "oauth",
        ambito,
        livello,
        company_id: ambito === "azienda" ? "demo" : null,
        scopes: key ? ["*"] : scopesPerLivello(livello, invii, ambito),
        attore: {
          ruolo,
          admin: ruolo.endsWith("admin"),
          permessi,
          ...(profilo === "Moduli spenti" ? { moduli: new Set<string>() } : {}),
        },
      } as KeyCtx;
      const elenco = TOOLS.filter((t) =>
        profilo !== "Revocato" && visibile(ctx, t)
      );
      profili.push({
        profilo,
        ambito,
        ruolo,
        livello,
        invii,
        bytes: new TextEncoder().encode(JSON.stringify(elenco.map((t) =>
          toolToMcp(t, !key)
        ))).length,
        nomi: elenco.map((t) =>
          t.name
        ),
      });
    }
  }
}
console.log(JSON.stringify({ strumenti, profili }));
