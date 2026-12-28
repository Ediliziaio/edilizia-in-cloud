import { describe, expect, it, vi } from "vitest";

const righe: Record<string, Record<string, unknown>[]> = {};
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabella: string) => {
      const filtri: [string, unknown][] = [];
      const trovate = () => (righe[tabella] ?? []).filter((r) => filtri.every(([c, v]) => r[c] === v));
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => { filtri.push([c, v]); return q; },
        limit: async () => ({ data: trovate(), error: null as null }),
        maybeSingle: async () => ({ data: trovate()[0] ?? null, error: null as null }),
      };
      return q;
    },
  },
}));

import { emailClientePreventivo } from "@/lib/quotes/emailClientePreventivo";

describe("l'email del preventivo presa dalla scheda", () => {
  it("dal cliente, o dal cliente collegato al contatto; mai un indirizzo tecnico", async () => {
    righe.profiles = [
      { id: "p1", company_id: "c", marketing_contact_id: "m1", email: "cliente@esempio.it" },
      { id: "p2", company_id: "c", marketing_contact_id: null, email: "x@no-email.ediliziaincloud.local" },
    ];
    righe.marketing_contacts = [{ id: "m1", company_id: "c", email: null }];
    expect(await emailClientePreventivo("c", { customer_id: "p1" })).toBe("cliente@esempio.it");
    expect(await emailClientePreventivo("c", { contact_id: "m1" })).toBe("cliente@esempio.it");
    expect(await emailClientePreventivo("c", { customer_id: "p2" })).toBeNull();
    expect(await emailClientePreventivo("altra", { customer_id: "p1" })).toBeNull();
  });
});
