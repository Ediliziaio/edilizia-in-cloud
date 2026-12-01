/**
 * P0-3, secondo punto: chi passa alla via manuale deve vedere quanti documenti
 * sono stati scartati e perché. I numeri di questo test sono quelli misurati
 * dall'audit del 30/11/2026 su Edilizia Scavolo.
 */
import { describe, expect, it } from "vitest";
import { documentiScartati } from "@/lib/contabilita/documentiScartati";

describe("documentiScartati", () => {
  it("marzo 2026: i 72 documenti dell'audit, col motivo e col conto", () => {
    const s = documentiScartati({
      acquisti: 69, vendite: 3,
      acquisti_senza_riepilogo: 69, vendite_senza_riepilogo: 3,
      documenti_senza_importi: 72,
    });
    expect(s.quanti).toBe(72);
    expect(s.motivi).toHaveLength(1);
    expect(s.motivi[0]).toContain("72 documenti senza il riepilogo IVA");
    expect(s.motivi[0]).toContain("72 di questi non hanno nemmeno gli importi totali");
    expect(s.motivi[0]).toContain("0,00");
  });

  it("ottobre 2026: le due fatture in reverse charge senza aliquota", () => {
    const s = documentiScartati({ acquisti: 70, vendite: 10, reverse_charge_aliquota_ignota: 2 });
    expect(s.quanti).toBe(2);
    expect(s.motivi[0]).toContain("2 fatture in reverse charge senza aliquota");
    expect(s.motivi[0]).toContain("non si presume");
  });

  it("i documenti con una riserva non sono scartati, ma si dicono", () => {
    const s = documentiScartati({
      acquisti_fuori_termine_detrazione: 3060,
      acquisti_senza_data_ricezione: 526,
    });
    // Entrano nei numeri: il conto degli scartati resta a zero.
    expect(s.quanti).toBe(0);
    expect(s.motivi).toHaveLength(2);
    expect(s.motivi.join(" ")).toContain("3060 acquisti con il termine di detrazione scaduto");
    expect(s.motivi.join(" ")).toContain("526 acquisti senza data di ricezione certa");
  });

  it("i due insiemi si sommano, perché sono disgiunti", () => {
    const s = documentiScartati({ acquisti_senza_riepilogo: 4, reverse_charge_aliquota_ignota: 1 });
    expect(s.quanti).toBe(5);
    expect(s.motivi).toHaveLength(2);
  });

  it("il singolare, quando è uno", () => {
    const s = documentiScartati({ vendite_senza_riepilogo: 1, reverse_charge_aliquota_ignota: 1 });
    expect(s.motivi[0]).toMatch(/^1 documento senza/);
    expect(s.motivi[1]).toMatch(/^1 fattura in reverse charge/);
  });

  it("un periodo in regola non dice niente", () => {
    expect(documentiScartati({ acquisti: 12, vendite: 5 })).toEqual({ quanti: 0, motivi: [] });
    expect(documentiScartati(undefined)).toEqual({ quanti: 0, motivi: [] });
    expect(documentiScartati(null)).toEqual({ quanti: 0, motivi: [] });
  });

  it("i numeric di PostgREST arrivano come stringhe, e contano comunque", () => {
    const s = documentiScartati({ acquisti_senza_riepilogo: "69" as unknown as number,
                                  vendite_senza_riepilogo: "3" as unknown as number });
    expect(s.quanti).toBe(72);
  });
});
