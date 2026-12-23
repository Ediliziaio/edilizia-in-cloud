/** Dati con cui EdiliziaInCloud intesta le fatture dell'abbonamento: cosa manca e cosa non torna. */
import type { BillingDetailsInput } from "@/hooks/useBillingDetails";
import { validaCodiceFiscale, validaPartitaIva } from "@/lib/fatturazione/validazioniAnagrafiche";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const testo = (v: string | null | undefined) => (v ?? "").trim();
export const italiana = (d: BillingDetailsInput) => (testo(d.country) || "IT").toUpperCase() === "IT";

/** «IT 0123…» e «0123…» sono la stessa partita IVA: in Italia si tiene solo il numero. */
export function partitaIvaPulita(valore: string | null | undefined, inItalia: boolean): string {
  const v = testo(valore).replace(/[\s.]/g, "").toUpperCase();
  return inItalia ? v.replace(/^IT/, "") : v;
}

/** Un messaggio per ogni campo da sistemare; vuoto se si può salvare. */
export function erroriDatiFatturazione(d: BillingDetailsInput): Partial<Record<keyof BillingDetailsInput, string>> {
  const e: Partial<Record<keyof BillingDetailsInput, string>> = {};
  const it = italiana(d);
  if (!testo(d.legal_name)) e.legal_name = "Scrivi la ragione sociale o il nome.";
  if (!testo(d.address_line1)) e.address_line1 = "Scrivi l'indirizzo.";
  if (!testo(d.city)) e.city = "Scrivi la città.";
  if (it ? !/^\d{5}$/.test(testo(d.postal_code)) : !testo(d.postal_code)) e.postal_code = it ? "Il CAP ha 5 cifre." : "Scrivi il CAP.";
  if (it && !/^[A-Za-z]{2}$/.test(testo(d.province))) e.province = "Scrivi la sigla, per esempio MI.";

  const piva = partitaIvaPulita(d.vat_number, it);
  const cf = testo(d.tax_code);
  if (!piva && !cf) e.vat_number = "Serve la partita IVA o il codice fiscale.";
  else if (piva && it && !validaPartitaIva(piva).valida) e.vat_number = "La partita IVA non è giusta: controlla le 11 cifre.";
  if (cf && it && !validaCodiceFiscale(cf).valida) e.tax_code = "Il codice fiscale non è giusto: controllalo.";

  if (testo(d.pec) && !EMAIL.test(testo(d.pec))) e.pec = "La PEC non è un indirizzo valido.";
  if (testo(d.invoice_email) && !EMAIL.test(testo(d.invoice_email))) e.invoice_email = "L'email non è un indirizzo valido.";
  if (testo(d.sdi_code) && !/^[A-Za-z0-9]{7}$/.test(testo(d.sdi_code))) e.sdi_code = "Il codice destinatario ha 7 caratteri.";
  return e;
}

type Anagrafica = Partial<Record<"name" | "business_name" | "vat_number" | "fiscal_code" | "legal_address" | "legal_city" | "legal_postal_code" | "legal_province" | "pec" | "sdi_code", string | null>>;

/** Riempie solo i campi vuoti con l'anagrafica dell'azienda: quello che è già scritto resta. */
export function conDatiAzienda(d: BillingDetailsInput, a: Anagrafica): BillingDetailsInput {
  const o = (scritto: string | null | undefined, azienda: string | null | undefined) => testo(scritto) || testo(azienda);
  return {
    ...d,
    legal_name: o(d.legal_name, a.business_name || a.name),
    vat_number: o(d.vat_number, a.vat_number),
    tax_code: o(d.tax_code, a.fiscal_code),
    address_line1: o(d.address_line1, a.legal_address),
    postal_code: o(d.postal_code, a.legal_postal_code),
    city: o(d.city, a.legal_city),
    province: o(d.province, a.legal_province).toUpperCase().slice(0, 2),
    pec: o(d.pec, a.pec),
    sdi_code: o(d.sdi_code, a.sdi_code),
  };
}
