import { describe, expect, it, vi } from "vitest";
import { daStorico } from "@/lib/quotes/copiaInComputo";
import { calcolaIvaComputo } from "@/lib/computo/ivaComputo";
import { conguagliPerAliquota, prezzoConcordatoComputo, righeDaComputo } from "@/lib/computo/commessaDaComputo";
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
  it("blocca il forfait incoerente e l'aliquota che non si ricava", () => {
    expect(() => daStorico({ ...q, prezzo_manuale: 80 }, [r])).toThrow();
    expect(() => daStorico({ ...q, vat_amount: 9 }, [])).toThrow();
  });
  it("senza voci scrive una voce a corpo con lo stesso totale, e da vuoto resta vuoto", () => {
    const b = daStorico(q, []);
    expect(b.voci).toHaveLength(1);
    expect(b.voci[0]).toMatchObject({ unita: "a corpo", prezzo: "90" });
    expect(totaleElencoComputo(b)).toBe(89.1);
    expect(daStorico({ ...q, total: 0, vat_amount: 0 }, []).voci).toEqual([]);
  });
  it("tiene le voci a prezzo zero e i titoli, anche con un'altra IVA o senza unità", () => {
    const b = daStorico(q, [{ ...r, name: "Titolo", unit_price: 0, line_total: 0, vat_rate: 22, unit_of_measure: null }, r]);
    expect(b.voci).toHaveLength(2);
    expect(b.ivaAliquota).toBe("10");
    expect(totaleElencoComputo(b)).toBe(89.1);
  });
  it("divide l'IVA mista per aliquota, al centesimo", () => {
    const b = daStorico({ ...q, total: 187.92, vat_amount: 25.92 }, [r, { ...r, vat_rate: 22 }]);
    expect(b.voci.map((v) => v.iva)).toEqual([undefined, "22"]);
    expect(calcolaIvaComputo(162, b).righeIva).toEqual([{ aliquota: 10, imponibile: 81, iva: 8.1 }, { aliquota: 22, imponibile: 81, iva: 17.82 }]);
    expect(totaleElencoComputo(b)).toBe(187.92);
    expect(prezzoConcordatoComputo({ subtotal: 162, vatAmount: 25.92, total: 187.92, aliquotaIva: 10, righeIva: calcolaIvaComputo(162, b).righeIva }))
      .toEqual({ prezzo_manuale: null, prezzo_manuale_iva_pct: null, discount_percent: 0 });
    const righe = righeDaComputo({ bozza: b, aliquotaIva: 10, conCosti: false, companyId: "a" });
    expect(righe.map((x) => x.vat_rate)).toEqual([10, 22]);
    expect(conguagliPerAliquota(righe, calcolaIvaComputo(162, b).righeIva)).toMatchObject([
      { name: "Sconto", unit_price: -9, vat_rate: 10, sort_order: 2 }, { name: "Sconto", unit_price: -9, vat_rate: 22, sort_order: 3 }]);
  });
  it("sul mezzo centesimo vince il netto del preventivo", () => {
    const righe = [{ ...r, quantity: 10, unit_price: 120, discount_percent: 0, line_total: 1200 }, { ...r, quantity: 1, unit_price: 1850.55, discount_percent: 0, line_total: 1850.55, vat_rate: 22 }];
    const b = daStorico({ ...q, total: 3219.91, vat_amount: 474.41 }, righe);
    expect(b.sconto).toMatchObject({ tipo: "importo", valore: "305.05" });
    expect(totaleElencoComputo(b)).toBe(3219.91);
  });
  it("il prezzo concordato resta quello, sopra o sotto la somma delle voci", () => {
    const sotto = daStorico({ ...q, discount_percent: 0, prezzo_manuale: 80, total: 88, vat_amount: 8 }, [r]);
    expect(sotto.sconto).toMatchObject({ tipo: "importo", valore: "10" });
    expect(totaleElencoComputo(sotto)).toBe(88);
    const sopra = daStorico({ ...q, discount_percent: 0, prezzo_manuale: 100, total: 110, vat_amount: 10 }, [r]);
    expect(sopra.voci[1].prezzo).toBe("10");
    expect(totaleElencoComputo(sopra)).toBe(110);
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
