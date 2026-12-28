/** Difetti 62 e 65: il «Riepilogo» delle fatture e il «Report» contano il fatturato con la stessa regola. */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { mesiVuoti, togliNoteDiCredito } from "@/hooks/billing/useMonthlyTimeline";
import { TIPI_FATTURATO, isTipoVendita } from "@/lib/fatturazione/registroVendite";
import { TIPI_ELENCO_FATTURE } from "@/lib/fatturazione/filtriDocumenti";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn() } }));

const mese = (dati: Partial<ReturnType<typeof mesiVuoti>[number]>) => {
  const mesi = mesiVuoti(2026);
  Object.assign(mesi[0], dati);
  return mesi;
};

describe("fatturato del Riepilogo", () => {
  const fatture = mese({ docCount: 3, totalAmount: 1220.1, imponibile: 1000.1, iva: 220, incassato: 500, daIncassare: 720.1, scaduto: 100 });

  it.each([1, -1])("toglie le note di credito, salvate con segno %i", (segno) => {
    const note = mese({ docCount: 1, totalAmount: segno * 122, imponibile: segno * 100, iva: segno * 22 });
    expect(togliNoteDiCredito(fatture, note)[0]).toMatchObject({
      docCount: 3, totalAmount: 1098.1, imponibile: 900.1, iva: 198, incassato: 500, daIncassare: 720.1, scaduto: 100,
    });
  });

  it("un mese con la sola nota di credito va sotto zero, gli altri non cambiano", () => {
    const note = mese({ totalAmount: 122, imponibile: 100, iva: 22 });
    const netti = togliNoteDiCredito(mesiVuoti(2026), note);
    expect(netti[0].imponibile).toBe(-100);
    expect(netti[1].imponibile).toBe(0);
  });

  it("conta gli stessi tipi del Report: non autofatture, integrazioni e reverse charge", () => {
    expect(TIPI_FATTURATO.every(isTipoVendita)).toBe(true);
    expect(TIPI_ELENCO_FATTURE.filter(isTipoVendita).every((tipo) => (TIPI_FATTURATO as readonly string[]).includes(tipo))).toBe(true);
    for (const tipo of ["autofattura", "reverse_charge_interno", "integrazione_beni_ue"]) {
      expect(TIPI_FATTURATO as readonly string[]).not.toContain(tipo);
    }
  });
});

describe("fatturato del Report", () => {
  it("il registro vendite legge anche le fatture senza gestionale di provenienza", () => {
    const cartella = "supabase/migrations";
    const corpi = readdirSync(cartella).filter((f) => f.endsWith(".sql")).sort()
      .flatMap((f): string[] => readFileSync(`${cartella}/${f}`, "utf8").match(/function private\.fattura_registro_vendite_righe[\s\S]*?\n\$\$;/gi) ?? []);
    expect(corpi.at(-1)).toContain("public.invoices");
    expect(corpi.at(-1)).not.toContain("external_provider");
  });
});
