import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("struttura aziendale: costi fissi già finiti", () => {
  it("lascia fuori i costi con recurrence_end_date passata, dal mese corrente e li conserva per il riparto storico", () => {
    const filtro = 'recurrence_end_date.is.null,recurrence_end_date.gte.${new Date().toLocaleDateString("en-CA")}';
    const struttura = readFileSync(resolve(process.cwd(), "src/hooks/controlloGestione/useCompanyStructure.ts"), "utf8");
    const margini = readFileSync(resolve(process.cwd(), "src/hooks/useMarginData.ts"), "utf8");
    expect(margini).toContain(filtro);
    expect(struttura).toContain("!c.recurrence_end_date || c.recurrence_end_date >= today");
    expect(struttura).toContain('.select("id, name, amount, documento_data, due_date, recurrence, recurrence_end_date, allocations, quota_magazzino, category, cost_type, purchase_order_id", { count: "exact" })');
    // I variabili senza commessa devono arrivare lo stesso: non entrano nella quota
    // mensile, ma vanno contati fra quelli da attribuire o spariscono dal conto economico.
    expect(struttura).not.toContain('.eq("cost_type", "fixed")');
  });
});
