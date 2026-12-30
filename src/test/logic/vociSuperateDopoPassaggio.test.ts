import { beforeEach, describe, expect, it, vi } from "vitest";

const s = vi.hoisted(() => ({ id: "p1", voci: 0, bloccate: false, passi: [] as string[] }));
vi.mock("@/integrations/supabase/client", () => {
  const da = (t: string) => {
    let op = "select";
    const riga = { id: s.id, quote_number: "PRV-1", status: "inviata" };
    const b: Record<string, unknown> = {};
    b.eq = () => b;
    b.select = () => b;
    b.delete = () => { op = "delete"; if (!s.bloccate) s.voci = 0; s.passi.push(`${t}:delete`); return b; };
    b.update = () => { op = "update"; s.passi.push(`${t}:update`); return b; };
    b.maybeSingle = async () => ({ data: riga, error: null as unknown });
    b.single = async () => ({ data: riga, error: null as unknown });
    b.then = (ok: (r: unknown) => unknown) => Promise.resolve({ error: null as unknown, count: op === "select" ? s.voci : null }).then(ok);
    return b;
  };
  return { supabase: { from: da, storage: { from: () => ({ upload: async () => ({ error: null as unknown }) }) } } };
});
import { upsertModuleQuote } from "@/lib/moduli/quoteBridge";

const invia = () => upsertModuleQuote({ companyId: "a", userId: "u", moduleKey: "bagni", progettoId: "p1", titolo: "Bagno", clientName: "G", subtotal: 1, vatAmount: 0, total: 1, validityDays: 30, pdfBlob: new Blob(["x"]) } as Parameters<typeof upsertModuleQuote>[0]);
beforeEach(() => { s.id = "p1"; s.voci = 3; s.bloccate = false; s.passi = []; });

describe("reinvio di un preventivo portato nel preventivatore", () => {
  it.each([["con lo stesso id", "p1"], ["collegato a una copia che c'era già", "altro"]])("%s: toglie le voci vecchie prima di scrivere il totale nuovo", async (_nome, id) => {
    s.id = id;
    await invia();
    expect(s.passi).toEqual(["quote_items:delete", "quotes:update"]);
  });
  it("se le voci vecchie restano, non manda", async () => {
    s.bloccate = true;
    await expect(invia()).rejects.toThrow("permessi");
    expect(s.passi).not.toContain("quotes:update");
  });
  it("i preventivi nati nel preventivatore non si toccano", async () => {
    s.id = "altro";
    s.voci = 0;
    await invia();
    expect(s.passi).toEqual(["quotes:update"]);
  });
});
