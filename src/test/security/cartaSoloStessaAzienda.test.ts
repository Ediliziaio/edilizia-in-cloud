/**
 * create-checkout-session, type "setup_card" (08/12/2026). La carta raccolta qui diventa il
 * metodo di pagamento di default dell'azienda (stripe-webhook) e fa segnare payment_method =
 * "stripe". Il ramo non guardava a quale azienda apparteneva chi chiamava: da loggati in
 * un'azienda si poteva aprire il salvataggio carta sul cliente Stripe di un'altra.
 *
 * Ogni ramo del checkout deve controllare l'azienda prima di toccare Stripe.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const checkout = readFileSync(resolve(__dirname, "../../../supabase/functions/create-checkout-session/index.ts"), "utf8");

/** Ogni ramo `if (type === …)`, fino al successivo. */
function rami(): Array<[string, string]> {
  const inizi = [...checkout.matchAll(/if \(type === ([A-Za-z_"]+)\)/g)].map((m) => [m.index ?? 0, m[1]] as const);
  return inizi.map(([da, nome], i) => [nome, checkout.slice(da, inizi[i + 1]?.[0] ?? checkout.length)]);
}
const CONTROLLO = /requireCompanyAccess\(|assertMetaCompanyAdminAccess\(|company_id !== company_id/;

describe("checkout · l'azienda si controlla prima di Stripe", () => {
  it("setup_card verifica l'appartenenza prima di creare o riusare il cliente Stripe", () => {
    const ramo = rami().find(([n]) => n === '"setup_card"')?.[1] ?? "";
    const controllo = ramo.search(/requireCompanyAccess\(supabaseAdmin, userId, company_id/);
    expect(controllo).toBeGreaterThan(0);
    expect(controllo).toBeLessThan(ramo.indexOf("createOrGetStripeCustomer("));
    expect(controllo).toBeLessThan(ramo.indexOf("api.stripe.com"));
  });

  it("ogni ramo per tipo ha un controllo dell'azienda prima della prima chiamata a Stripe", () => {
    const trovati = rami();
    expect(trovati.length).toBeGreaterThanOrEqual(8);
    for (const [nome, ramo] of trovati) {
      const controllo = ramo.search(CONTROLLO);
      const stripe = ramo.search(/api\.stripe\.com|createOrGetStripeCustomer\(/);
      expect(controllo, `${nome} senza controllo dell'azienda`).toBeGreaterThan(0);
      if (stripe >= 0) expect(controllo, `${nome} chiama Stripe prima del controllo`).toBeLessThan(stripe);
    }
  });
});
