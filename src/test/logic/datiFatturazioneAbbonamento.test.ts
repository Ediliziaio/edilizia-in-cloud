import { describe, expect, it } from "vitest";
import { ivaDaAggiungere, type BillingInfo } from "@/hooks/useBilling";
import type { BillingDetailsInput } from "@/hooks/useBillingDetails";
import { conDatiAzienda, erroriDatiFatturazione, partitaIvaPulita } from "@/lib/impostazioni/datiFatturazione";

const buoni = {
  legal_name: "Impresa di prova", vat_number: "IT 00000000000", tax_code: "", address_line1: "Via Roma 1", address_line2: "",
  postal_code: "20100", city: "Milano", province: "MI", country: "IT", pec: "", sdi_code: "", invoice_email: "",
} as BillingDetailsInput;
// Numero inventato con la cifra di controllo giusta.
const PIVA = "12345678903";

describe("dati di fatturazione dell'abbonamento", () => {
  it("accetta i dati completi, anche con IT davanti alla partita IVA", () => {
    expect(erroriDatiFatturazione({ ...buoni, vat_number: `IT ${PIVA}` })).toEqual({});
    expect(partitaIvaPulita(`it ${PIVA}`, true)).toBe(PIVA);
  });
  it("segna ogni campo obbligatorio vuoto", () => {
    const vuoti = { ...buoni, legal_name: " ", vat_number: "", address_line1: "", postal_code: "", city: "", province: "" };
    expect(Object.keys(erroriDatiFatturazione(vuoti)).sort()).toEqual(["address_line1", "city", "legal_name", "postal_code", "province", "vat_number"]);
  });
  it("rifiuta partita IVA, codice SDI ed email sbagliati", () => {
    const e = erroriDatiFatturazione({ ...buoni, vat_number: "12345678901", sdi_code: "ABC", pec: "senza-chiocciola" });
    expect(Object.keys(e).sort()).toEqual(["pec", "sdi_code", "vat_number"]);
  });
  it("fuori dall'Italia non pretende CAP di 5 cifre né provincia", () => {
    expect(erroriDatiFatturazione({ ...buoni, country: "CH", vat_number: "CHE123456789", postal_code: "6900", province: "" })).toEqual({});
  });
  it("i dati dell'azienda riempiono solo i campi vuoti", () => {
    const d = conDatiAzienda({ ...buoni, legal_name: "Scritto a mano", vat_number: "" }, { name: "Altra", vat_number: PIVA });
    expect(d.legal_name).toBe("Scritto a mano");
    expect(d.vat_number).toBe(PIVA);
  });
});

describe("IVA sul prezzo del piano", () => {
  const abbonato = { stripeCustomerId: "cus_x", stripeSubscriptionStatus: "active", billingCycle: "monthly", planPriceMonthly: 127, planPriceYearly: 1270 } as unknown as BillingInfo;
  const pagata = (amountPaid: number) => ({ status: "paid", amountPaid }) as { status: "paid"; amountPaid: number };
  it("non la aggiunge a chi paga ancora il prezzo tondo", () => {
    expect(ivaDaAggiungere(abbonato, [pagata(12700)])).toBe(false);
  });
  it("la aggiunge a chi l'ha già pagata nell'ultima fattura e a chi deve ancora abbonarsi", () => {
    expect(ivaDaAggiungere(abbonato, [pagata(15494), pagata(12700)])).toBe(true);
    expect(ivaDaAggiungere({ ...abbonato, stripeCustomerId: null } as unknown as BillingInfo, [])).toBe(true);
  });
  it("con le fatture non ancora lette non promette un importo più alto", () => {
    expect(ivaDaAggiungere(abbonato, undefined)).toBe(false);
  });
});
