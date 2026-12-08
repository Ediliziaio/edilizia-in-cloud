// In Preventivi la bozza classica diventata progetto di modulo non compare due volte (07/12/2026).
import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { preventiviConvertitiInModulo, TABELLE_PROGETTI_DA_PREVENTIVO } from "@/lib/moduli/preventiviConvertiti";

describe("preventivi convertiti in un modulo", () => {
  it("raccoglie gli id d'origine da tutte le tabelle dei progetti", async () => {
    const lette: string[] = [];
    const ids = await preventiviConvertitiInModulo("az", async (t) => {
      lette.push(t);
      return { data: t === "bgn_progetti" ? [{ origine_quote_id: "q1" }, { origine_quote_id: null }] : t === "rst_progetti" ? [{ origine_quote_id: "q2" }] : [], error: null };
    });
    expect(lette.sort()).toEqual([...TABELLE_PROGETTI_DA_PREVENTIVO].sort());
    expect([...ids].sort()).toEqual(["q1", "q2"]);
  });
  it("una tabella che non risponde non nasconde niente", async () => {
    const ids = await preventiviConvertitiInModulo("az", async (t) => t === "bgn_progetti" ? { data: null, error: { message: "permesso" } } : { data: [{ origine_quote_id: "q2" }], error: null });
    expect(ids.has("q2")).toBe(true);
    expect(ids.size).toBe(1);
  });
});
