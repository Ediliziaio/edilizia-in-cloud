import { describe, it, expect } from "vitest";
import {
  buildTemplatePayload,
  getWhatsAppWindowStatus,
} from "../../../supabase/functions/_shared/whatsappWindow";

// ── buildTemplatePayload — payload Meta type:"template" (compliance cold) ─────
describe("buildTemplatePayload", () => {
  it("compone messaging_product/to/type e template name+language", () => {
    const p = buildTemplatePayload("+39 333 1234567", { name: "promo", language: "it", variables: [] }) as {
      messaging_product: string; to: string; type: string;
      template: { name: string; language: { code: string }; components?: unknown };
    };
    expect(p.messaging_product).toBe("whatsapp");
    expect(p.to).toBe("393331234567"); // normalizzato a sole cifre
    expect(p.type).toBe("template");
    expect(p.template.name).toBe("promo");
    expect(p.template.language.code).toBe("it");
    // senza variabili → niente components (Meta non li vuole vuoti)
    expect(p.template.components).toBeUndefined();
  });

  it("con variabili → un component body con parametri text in ordine", () => {
    const p = buildTemplatePayload("393331234567", {
      name: "promo",
      language: "it",
      variables: ["Mario", "Edilizia in Cloud"],
    }) as { template: { components: Array<{ type: string; parameters: Array<{ type: string; text: string }> }> } };
    const body = p.template.components[0];
    expect(body.type).toBe("body");
    expect(body.parameters).toEqual([
      { type: "text", text: "Mario" },
      { type: "text", text: "Edilizia in Cloud" },
    ]);
  });

  it("lingua mancante → default 'it'", () => {
    const p = buildTemplatePayload("393331234567", { name: "x", language: "" }) as {
      template: { language: { code: string } };
    };
    expect(p.template.language.code).toBe("it");
  });
});

// Database matching and legacy log behavior are exercised by commercialAutomationRegressions.
describe("getWhatsAppWindowStatus", () => {
  const sender = { waNumberId: "00000000-0000-4000-a000-000000000002", senderPhone: "10000000000001" };
  it("passes the actual sender and normalized recipient to the bounded database query", async () => {
    const calls: unknown[] = [];
    const at = new Date().toISOString();
    const result = await getWhatsAppWindowStatus({ rpc: async (...args: unknown[]) => { calls.push(args); return { data: { open: true, lastInboundAt: at }, error: null }; } }, "company", "+39 333 1234567", sender);
    expect(result).toEqual({ open: true, lastInboundAt: at });
    expect(calls).toEqual([["whatsapp_window_status", { p_company_id: "company", p_phone: "393331234567", p_wa_number_id: sender.waNumberId, p_sender_phone: sender.senderPhone }]]);
  });
  it.each([{ error: {} }, { data: null }, { data: { open: "yes" } }])("fails closed if the database cannot prove the window: %j", async response => {
    expect(await getWhatsAppWindowStatus({ rpc: async () => response }, "company", "393331234567", sender)).toEqual({ open: false, lastInboundAt: null });
  });
  it("does not search across senders when the sender is missing", async () => {
    expect(await getWhatsAppWindowStatus({ rpc: async () => { throw new Error("must not query"); } }, "company", "393331234567")).toEqual({ open: false, lastInboundAt: null });
  });
});
