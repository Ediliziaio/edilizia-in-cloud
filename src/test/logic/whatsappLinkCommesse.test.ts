// «Dove lo vedo nell'app?» → il link della commessa, non schermate inventate (08/12/2026).
import { describe, expect, it } from "vitest";
import { conLinkCommesse } from "../../../supabase/functions/whatsapp-ai-processor/silvio";

const ID = "42d3bedd-ef20-4722-86f0-24f590f9ed10";

describe("link alla pagina della commessa", () => {
  it("aggiunge il link a ogni commessa letta", () => {
    const d = conLinkCommesse({ commesse: [{ order_id: ID, order_code: "ORD-2026-037", description: "Cartongesso" }] }) as { commesse: Array<Record<string, unknown>> };
    expect(d.commesse[0].link_app).toBe(`https://app.ediliziaincloud.com/azienda/ordini/${ID}`);
    expect(d.commesse[0].link_cantiere).toBe(`https://app.ediliziaincloud.com/azienda/ordini/${ID}?tab=cantiere`);
  });
  it("vale anche per una riga con id e codice", () => {
    expect((conLinkCommesse({ id: ID, order_code: "ORD-1" }) as Record<string, unknown>).link_app).toContain(ID);
  });
  it("non tocca righe che non sono commesse né elenchi lunghi", () => {
    expect(conLinkCommesse({ id: ID, nome: "Giulia" })).toEqual({ id: ID, nome: "Giulia" });
    const lungo = Array.from({ length: 11 }, () => ({ order_id: ID, order_code: "X" }));
    expect(conLinkCommesse(lungo)).toBe(lungo);
    expect(conLinkCommesse("testo")).toBe("testo");
  });
});
