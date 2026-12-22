import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { colloDiBottiglia, eSegnaposto, importoSpesa, percentuale, rispostePerChat, LISTE_IMPORTATE } from "@/lib/admin/dashboardCrm";

describe("Dashboard CRM", () => {
  it("non accusa uno stadio che nessuno misura", () => {
    const collo = colloDiBottiglia([
      { label: "Contatti", n: 96455 }, { label: "Inviate", n: 17062 }, { label: "Aperte", n: null },
      { label: "Risposte", n: 247 }, { label: "Opportunità", n: 369 }, { label: "Vinte", n: 1 },
    ]);
    expect(collo).toMatchObject({ da: "Opportunità", a: "Vinte" });
  });
  it("non inventa un collo se niente cala", () => {
    expect(colloDiBottiglia([{ label: "A", n: 0 }, { label: "B", n: 5 }])).toBeNull();
  });
  it("mostra le percentuali piccole", () => {
    expect(percentuale(247 / 96455)).toBe("0,3%");
    expect(percentuale(1 / 96455)).toBe("<0,1%");
    expect(percentuale(0)).toBe("0%");
    expect(percentuale(0.177)).toBe("18%");
  });
  it("conta le chat che rispondono, non i messaggi", () => {
    const m = (wa_chat_id: string, direction: string, ora: number) => ({ wa_chat_id, direction, created_at: `2026-12-01T${String(ora).padStart(2, "0")}:00:00Z` });
    expect(rispostePerChat([
      m("a", "outbound", 8), m("a", "inbound", 9), m("a", "inbound", 10),
      m("b", "outbound", 8),
      m("c", "inbound", 7), m("c", "outbound", 8),
      m("d", "inbound", 8),
    ])).toEqual({ scritte: 3, risposte: 1 });
  });
  it("legge gli importi all'italiana", () => {
    expect(importoSpesa("1.500")).toBe(1500);
    expect(importoSpesa("1.234,56")).toBe(1234.56);
    expect(importoSpesa("12,5")).toBe(12.5);
    expect(importoSpesa("12.50")).toBe(12.5);
    expect(importoSpesa("abc")).toBeNull();
  });
  it("riconosce i segnaposto al posto del nome azienda", () => {
    expect(eSegnaposto(" Da chiedere ")).toBe(true);
    expect(eSegnaposto("TECNOEDIL S.R.L.")).toBe(false);
  });
});

describe("liste importate", () => {
  it("la funzione SQL esclude le stesse liste della dashboard", () => {
    const file = ["supabase/migrations", "supabase/proposals"]
      .flatMap((d) => readdirSync(d).filter((f) => f.endsWith("outreach_risultati_coorte_veloce.sql")).map((f) => `${d}/${f}`))[0];
    const elenco = readFileSync(file, "utf8").match(/liste_importate constant text\[\] := array\[(.*?)\]/)?.[1];
    expect(elenco?.split(",").map((v) => v.replace(/'/g, ""))).toEqual(LISTE_IMPORTATE);
  });
});
