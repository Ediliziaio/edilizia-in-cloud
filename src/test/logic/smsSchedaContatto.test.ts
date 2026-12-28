/**
 * L'SMS dalla scheda contatto (video del 23/12/2026): passava da telnyx-proxy, che pretende un numero
 * degli agenti vocali. Nessuna azienda ne ha uno: 13 invii, 13 «Nessun numero mittente disponibile».
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

const PERCORSO = "../../../supabase/functions/send-contact-message/invioSms";
const { inviaSmsContatto } = await import(/* @vite-ignore */ PERCORSO);

const C = "3f52a5ed-0b4f-4f8f-8b92-a13f3361e474", U = "cc3a560a-d54c-457b-adde-75cc11468c03", K = "7839c46e-5ab4-469c-8c2a-7ffcf58d71af";
function finto(crediti: number | null) {
  const scritte: { tabella: string; dati: Record<string, unknown> }[] = [];
  const chiamate: { nome: string; args: Record<string, unknown> }[] = [];
  const righe: Record<string, unknown> = {
    sms_pricing_config: { prezzo_per_sms: 0.06 }, sms_wallet: crediti === null ? null : { crediti, crediti_riservati: 0 },
    companies: { name: "Rossi Costruzioni" }, sms_messages: { from_number: "RossiCostru" },
  };
  const admin = {
    from: (t: string) => {
      const q: Record<string, unknown> = { error: null };
      q.select = q.eq = q.limit = q.update = () => q;
      q.maybeSingle = async () => ({ data: righe[t] ?? null });
      q.single = async () => ({ data: { id: "a1" }, error: null as string | null });
      q.insert = (dati: Record<string, unknown>) => { scritte.push({ tabella: t, dati }); return q; };
      return q;
    },
    rpc: async (nome: string, args: Record<string, unknown>) => {
      chiamate.push({ nome, args });
      if (nome === "commercial_message_send_context") return { data: { allowed: true, scope: null as null, contact_id: K } };
      if (nome === "authorization_sms_message_check") return { data: true };
      return { data: [{ ok: true }] };
    },
  };
  return { admin, scritte, chiamate };
}
const invio = (admin: unknown) => inviaSmsContatto(admin, { companyId: C, userId: U, contactId: K, telefono: " 333 123 4567", testo: "Buonasera" });
const telnyx = (stato: number) => {
  vi.stubGlobal("Deno", { env: { get: (k: string) => (k === "TELNYX_MASTER_API_KEY" ? "k" : undefined) } });
  const f = vi.fn(async (_url: string, _init: { body: string }) => new Response(JSON.stringify({ data: { id: "tx-1" } }), { status: stato }));
  vi.stubGlobal("fetch", f);
  return f;
};

describe("SMS dalla scheda contatto", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("parte anche senza un numero acquistato, col nome dell'azienda, e resta nel Log SMS", async () => {
    const f = telnyx(200);
    const { admin, scritte, chiamate } = finto(5);
    expect(await invio(admin)).toMatchObject({ ok: true, status: 200, tentato: true });
    expect(f.mock.calls[0][0]).toBe("https://api.telnyx.com/v2/messages");
    expect(JSON.parse(f.mock.calls[0][1].body)).toMatchObject({ from: "RossiCostru", to: "+393331234567", text: "Buonasera" });
    expect(scritte.find((s) => s.tabella === "sms_logs")!.dati).toMatchObject({ contact_id: K, from_number: "RossiCostru", telnyx_message_id: "tx-1" });
    expect(chiamate.filter((c) => c.nome === "addebita_sms_wallet")).toHaveLength(1);
    // I controlli del database confrontano il numero com'è scritto sul contatto.
    expect(chiamate.find((c) => c.nome === "authorization_sms_message_check")!.args).toMatchObject({ _recipient: "333 123 4567", _contact: K });
  });

  it.each([null, 0])("senza credito (%s) lo dice, non chiama il fornitore e non lascia tracce", async (crediti) => {
    const f = telnyx(200);
    const { admin, scritte } = finto(crediti);
    expect(await invio(admin)).toMatchObject({ ok: false, status: 402, code: "insufficient_credits", tentato: false, error: expect.stringContaining("Crediti SMS insufficienti") });
    expect(f).not.toHaveBeenCalled();
    expect(scritte).toEqual([]);
  });

  it("rifiutato dal fornitore: resta come non inviato e non si paga", async () => {
    telnyx(400);
    const { admin, chiamate, scritte } = finto(5);
    expect(await invio(admin)).toMatchObject({ ok: false, status: 502, tentato: true });
    expect(chiamate.some((c) => c.nome === "addebita_sms_wallet")).toBe(false);
    expect(scritte.some((s) => s.tabella === "sms_logs")).toBe(false);
  });

  it("send-contact-message non passa più da telnyx-proxy, e la chat dice «Non inviato»", () => {
    const fn = readFileSync("supabase/functions/send-contact-message/index.ts", "utf8");
    expect(fn).not.toContain("telnyx-proxy");
    expect(fn).toContain("inviaSmsContatto(adminClient");
    expect(readFileSync("src/components/marketing/UnifiedContactTimeline.tsx", "utf8")).toMatch(/fallito && event\.type !== "message_whatsapp" && .*Non inviato/);
  });
});
