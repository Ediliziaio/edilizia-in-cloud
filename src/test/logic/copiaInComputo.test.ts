import { describe, expect, it, vi } from "vitest";
import { daStorico } from "@/lib/quotes/copiaInComputo";
import { daComputo, vociDaModello } from "@/lib/computo/modelliLavoro";
import { totaleElencoComputo } from "@/lib/computo/economiaComputo";
import { base, modelli, prepara } from "@/lib/preventivi/modelliLavoro";
vi.mock("@/lib/computo/cloudComputo", () => ({ salvaComputoCloud: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const q: Parameters<typeof daStorico>[0] = {
  id: "q",
  company_id: "a",
  title: "Pavimento",
  client_name: "Demo",
  client_company: null,
  client_email: null,
  client_phone: null,
  indirizzo_lavori: null,
  contact_id: null,
  customer_id: null,
  client_tipo: "privato",
  client_fiscal_code: null,
  client_vat_number: null,
  terms_and_conditions: null,
  discount_percent: 10,
  discount_amount: 9,
  prezzo_manuale: null,
  total: 89.1,
  vat_amount: 8.1,
  quote_number: "P1",
};
const r = {
  company_id: "a",
  quote_id: "q",
  name: "Posa",
  description: "Gres",
  unit_of_measure: "m²",
  quantity: 2,
  unit_price: 50,
  discount_percent: 10,
  vat_rate: 10,
  is_optional: false,
  mostra_nel_pdf: true,
  line_total: 90,
};
describe("Nuove copie nel computo", () => {
  it("conserva sconti di riga e documento, IVA e origine senza riusare identità", () => {
    const b = daStorico(q, [r]);
    expect(b.voci[0]).toMatchObject({
      prezzo: "45",
      quantita: "2",
      fonte: "Preventivo P1",
      costo: "",
    });
    expect(totaleElencoComputo(b)).toBe(89.1);
    expect(daStorico({ ...q, prezzo_manuale: 81 }, [r]).voci[0].id).not.toBe(
      b.voci[0].id,
    );
    expect(r.unit_price).toBe(50);
  });
  it.each([
    { company_id: "b" },
    { quote_id: "q2" },
    { line_total: 91 },
    { mostra_nel_pdf: false },
    { unit_price: 0 },
    { vat_rate: 22 },
  ])("blocca la copia incoerente %o", (patch) =>
    expect(() => daStorico(q, [{ ...r, ...patch }])).toThrow(),
  );
  it("blocca righe mancanti, forfait incoerente e IVA mista", () => {
    expect(() => daStorico(q, [])).toThrow();
    expect(() => daStorico({ ...q, prezzo_manuale: 80 }, [r])).toThrow();
    expect(() =>
      daStorico(q, [r, { ...r, vat_rate: 22, is_optional: true }]),
    ).toThrow();
  });
  it("riproduce il bagno di Demo 2 nel computo nativo", () => {
    const righe = prepara(
      modelli[0],
      { ...base, aperture: 2, vaniRivestiti: 2 },
      { struttura: 8, riserva: 0, obiettivo: 30, minimo: 18, sconto: 0 },
      0,
    );
    const voci = vociDaModello(righe);
    expect(voci).toHaveLength(10);
    expect(daComputo(voci)).toHaveLength(10);
    expect(
      totaleElencoComputo({
        ...daStorico(q, [r]),
        voci,
        sconto: { tipo: "nessuno", valore: "", descrizione: "" },
        ivaModalita: "da-definire",
      }),
    ).toBe(6886.05);
  });
});
