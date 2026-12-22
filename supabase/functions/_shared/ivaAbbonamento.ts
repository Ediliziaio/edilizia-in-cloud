/**
 * I prezzi dei piani sono IVA esclusa (pagina Prezzi, 22%). Fino al 22/12/2026 Stripe
 * incassava il prezzo tondo: nessun checkout passava un'aliquota.
 *
 * L'aliquota va sull'abbonamento (`subscription_data[default_tax_rates]`), non sulla voce:
 * così vale per le fatture successive e non dipende dal prezzo del piano.
 */
export const IVA_PIANI_PERCENTUALE = 22;

type Aliquota = { id: string; active: boolean; inclusive: boolean; percentage: number; country: string | null };

/** L'aliquota italiana al 22% da aggiungere al prezzo; mai una già compresa nel prezzo. */
export function aliquotaGiusta(aliquote: Aliquota[]): Aliquota | null {
  return aliquote.find((a) => a.active && !a.inclusive && a.percentage === IVA_PIANI_PERCENTUALE && a.country === "IT") ?? null;
}

/**
 * Id dell'aliquota su Stripe: la cerca e, se manca, la crea una volta sola.
 * Se Stripe non risponde lancia: meglio un «riprova» che un abbonamento senza IVA.
 */
export async function aliquotaIvaPiani(stripeSecretKey: string, chiama: typeof fetch = fetch): Promise<string> {
  const headers = { Authorization: `Bearer ${stripeSecretKey}` };
  const elenco = await chiama("https://api.stripe.com/v1/tax_rates?active=true&inclusive=false&limit=100", { headers });
  const letto = await elenco.json();
  if (!elenco.ok || letto.error) throw new Error(`Aliquota IVA non leggibile su Stripe: ${letto.error?.message ?? elenco.status}`);
  const trovata = aliquotaGiusta(letto.data ?? []);
  if (trovata) return trovata.id;

  const creazione = await chiama("https://api.stripe.com/v1/tax_rates", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/x-www-form-urlencoded", "Idempotency-Key": "eic-iva-piani-22-it" },
    body: new URLSearchParams({
      display_name: "IVA", percentage: String(IVA_PIANI_PERCENTUALE), inclusive: "false", country: "IT", tax_type: "vat",
    }),
  });
  const creata = await creazione.json();
  if (!creazione.ok || creata.error || !creata.id) throw new Error(`Aliquota IVA non creata su Stripe: ${creata.error?.message ?? creazione.status}`);
  return creata.id;
}
