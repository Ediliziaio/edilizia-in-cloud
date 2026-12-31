/// <reference types="node" />
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { describe, it, expect, vi } from "vitest";
import {
  normalizeVoicePhone,
  voiceContactExclusion,
} from "../../../supabase/functions/_shared/contactVoice";

const source = readFileSync(
  "supabase/functions/initiate-outbound-call/index.ts",
  "utf8",
);
const { outputText } = ts.transpileModule(
  source.replace(/^import .*;$/gm, ""),
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
);
const phone = "+390200000001";
const line = "90000000-0000-4000-8000-000000000001";
async function trial(
  changes: Record<string, unknown> = {},
  crm = phone,
  allowed = true,
) {
  let handler!: (req: Request) => Promise<Response>;
  const records: Record<string, unknown> = {
    tasks: {
      id: "task",
      notes: "Numero: " + phone,
      status: "da_fare",
      updated_at: "v1",
      assigned_to: "office",
      ...changes,
    },
    ai_agents_v2: {
      id: "ai",
      stato: "attivo",
      tools_config: {
        voice_provider: "fish_audio",
        fish: { flow_id: "sales_outbound" },
      },
    },
    ai_fish_agents: { enabled: true, published: true, billed_per_min_eur: 0.1 },
    marketing_contacts: { id: "contact", phone: crm },
    user_roles: { role: "super_admin" },
  };
  const call = vi.fn(async () => ({ success: true }));
  const db = {
    auth: { getUser: async () => ({ data: { user: { id: "office" } } }) },
    rpc: async (name:string) => ({ data: name === "centralino_escluso" ? false : allowed }),
    from: (table: string) => {
      const q = {
        eq: () => q,
        not: () => q,
        select: () => q,
        maybeSingle: async () => ({ data: records[table] }),
      };
      return q;
    },
  };
  runInNewContext(outputText, {
    Deno: {
      serve: (fn: typeof handler) => {
        handler = fn;
      },
      env: { get: () => "fixture" },
    },
    Request,
    Response,
    console,
    createClient: () => db,
    agentCompanyAccess: async () => ({ companyId: "company" }),
    getCorsHeaders: () => ({}),
    normalizeVoicePhone,
    voiceContactExclusion,
    saldoVoce: async () => ({ spendibile: 100 }),
    SOGLIA_MINIMA_CHIAMATA_EUR: 1,
    prezzoMinutoVoce: async () => ({ prezzoPerMin: 0.1 }),
    FishAudioClient: class {},
    initiateFishCall: call,
  });
  const result = await handler(
    new Request("http://localhost", {
      method: "POST",
      headers: { Authorization: "Bearer user" },
      body: JSON.stringify({
        company_id: "company",
        agent_id: "ai",
        line_id: line,
        contact_id: "contact",
        expected_phone: phone,
        callback_id: "task",
        callback_version: "v1",
      }),
    }),
  );
  return { result, call };
}
describe("Richiamo commerciale su richiesta", () => {
  it("propaga solo numero concordato, linea e chiave legata alla versione", async () => {
    const { result, call } = await trial();
    expect(await result.json()).toMatchObject({ success: true });
    expect(call).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        targetPhone: phone,
        lineId: line,
        requestKey: "callback:task:v1",
      }),
    );
  });
  it.each([
    { status: "completata" },
    { assigned_to: "altro" },
    { notes: "Numero: " + phone + "\nNumero: " + phone },
  ])("blocca richieste non lavorabili", async (changes) => {
    const { result, call } = await trial(changes);
    expect(result.status).toBe(409);
    expect(call).not.toHaveBeenCalled();
  });
  it("blocca il numero CRM discordante e i profili non autorizzati", async () => {
    const mismatch = await trial({}, "+390200000099");
    expect(mismatch.result.status).toBe(409);
    expect(mismatch.call).not.toHaveBeenCalled();
    const denied = await trial({}, phone, false);
    expect(denied.result.status).toBe(403);
    expect(denied.call).not.toHaveBeenCalled();
  });
});
