/**
 * Un codice promo sconta solo se esiste su Stripe: il cliente lo scrive nella pagina di pagamento di
 * Stripe, che controlla scadenza e numero di utilizzi e toglie lo sconto. Fino al 25/12/2026 i codici
 * creati nel superadmin restavano nella nostra tabella e non scontavano niente.
 * Lo sconto vale sul primo pagamento (coupon `once`): un mese per chi paga al mese, l'anno per chi paga all'anno.
 */
export interface CodicePromo {
  id: string;
  code: string;
  description: string | null;
  discount_type: string;
  discount_value: number | string;
  max_uses: number | null;
  valid_until: string | null;
  stripe_coupon_id: string | null;
}
interface Coupon { id: string; percent_off: number | null; amount_off: number | null; currency: string | null; duration: string }
interface CodiceStripe { id: string; code: string; active: boolean; times_redeemed: number; coupon: Coupon }

/** Errore scritto per chi legge: arriva così com'è nella pagina. */
export class ErrorePromo extends Error {}

type Chiama = <T>(metodo: "GET" | "POST", percorso: string, dati?: Record<string, string>, chiaveUnica?: string) => Promise<T | null>;

/** `null` = non esiste (404). La versione è fissa: dalla 2025-09-30 il coupon di un codice si passa in un altro modo. */
export function clientStripe(chiave: string, invia: typeof fetch = fetch): Chiama {
  return async (metodo, percorso, dati = {}, chiaveUnica) => {
    const corpo = new URLSearchParams(dati).toString();
    const risposta = await invia(`https://api.stripe.com/v1/${percorso}${metodo === "GET" && corpo ? `?${corpo}` : ""}`, {
      method: metodo,
      headers: {
        Authorization: `Bearer ${chiave}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "Stripe-Version": "2024-06-20",
        ...(chiaveUnica ? { "Idempotency-Key": chiaveUnica } : {}),
      },
      ...(metodo === "POST" ? { body: corpo } : {}),
    });
    if (risposta.status === 404) return null;
    const esito = await risposta.json();
    if (!risposta.ok) throw new ErrorePromo(`Stripe non ha accettato il codice: ${esito?.error?.message ?? risposta.status}`);
    return esito;
  };
}

/** Lo sconto come lo vuole Stripe: percentuale, oppure centesimi di euro. */
export function scontoStripe(c: Pick<CodicePromo, "discount_type" | "discount_value">): Record<string, string> {
  const valore = Number(c.discount_value);
  if (c.discount_type === "percentage") {
    if (!(valore > 0 && valore <= 100)) throw new ErrorePromo("La percentuale va da 1 a 100.");
    return { percent_off: String(valore) };
  }
  const centesimi = Math.round(valore * 100);
  if (!(centesimi > 0)) throw new ErrorePromo("Lo sconto deve essere maggiore di zero.");
  return { amount_off: String(centesimi), currency: "eur" };
}

const stessoSconto = (c: CodicePromo, coupon: Coupon) => {
  const mio = scontoStripe(c);
  return coupon.duration === "once" && (mio.percent_off
    ? coupon.percent_off === Number(mio.percent_off)
    : coupon.amount_off === Number(mio.amount_off) && coupon.currency === "eur");
};

const codiciDelCoupon = async (stripe: Chiama, coupon: string) =>
  (await stripe<{ data: CodiceStripe[] }>("GET", "promotion_codes", { coupon, limit: "100" }))?.data ?? [];

/** Rende il codice usabile su Stripe e restituisce il suo coupon. Si può ripetere: non crea doppioni. */
export async function accendiSuStripe(stripe: Chiama, c: CodicePromo, adesso = Date.now()): Promise<string> {
  if (!/^[A-Z0-9_-]+$/i.test(c.code)) throw new ErrorePromo("Nel codice usa solo lettere, numeri, trattino e trattino basso.");
  const scade = c.valid_until ? new Date(c.valid_until).getTime() : null;
  if (scade !== null && scade <= adesso) throw new ErrorePromo("Questo codice è scaduto: creane uno nuovo.");
  const sconto = scontoStripe(c);

  // Lo stesso codice può già esserci su Stripe, creato a mano: vale solo se sconta uguale.
  const omonimo = (await stripe<{ data: CodiceStripe[] }>("GET", "promotion_codes", { code: c.code, active: "true", limit: "1" }))?.data[0];
  if (omonimo) {
    if (!stessoSconto(c, omonimo.coupon)) {
      throw new ErrorePromo(`Su Stripe c'è già un codice ${c.code} con uno sconto diverso: spegnilo lì o scegli un altro nome.`);
    }
    return omonimo.coupon.id;
  }

  const coupon = c.stripe_coupon_id ?? `eic-${c.id}`;
  if (!(await stripe<Coupon>("GET", `coupons/${encodeURIComponent(coupon)}`))) {
    await stripe("POST", "coupons", { id: coupon, name: c.code.slice(0, 40), duration: "once", ...sconto }, `coupon-${coupon}`);
  }
  const spento = (await codiciDelCoupon(stripe, coupon)).find((p) => p.code.toUpperCase() === c.code.toUpperCase());
  if (spento) {
    await stripe("POST", `promotion_codes/${spento.id}`, { active: "true" });
    return coupon;
  }
  await stripe("POST", "promotion_codes", {
    coupon,
    code: c.code,
    ...(scade !== null ? { expires_at: String(Math.floor(scade / 1000)) } : {}),
    ...(c.max_uses ? { max_redemptions: String(c.max_uses) } : {}),
  });
  return coupon;
}

/** Chi l'ha già usato tiene lo sconto: si spegne il codice, non il coupon. */
export async function spegniSuStripe(stripe: Chiama, c: CodicePromo): Promise<void> {
  if (!c.stripe_coupon_id) return;
  for (const p of await codiciDelCoupon(stripe, c.stripe_coupon_id)) {
    if (p.active && p.code.toUpperCase() === c.code.toUpperCase()) await stripe("POST", `promotion_codes/${p.id}`, { active: "false" });
  }
}

/** Quante volte è stato usato davvero, contato da Stripe. */
export async function utilizziSuStripe(stripe: Chiama, c: CodicePromo): Promise<number> {
  if (!c.stripe_coupon_id) return 0;
  return (await codiciDelCoupon(stripe, c.stripe_coupon_id))
    .filter((p) => p.code.toUpperCase() === c.code.toUpperCase())
    .reduce((t, p) => t + p.times_redeemed, 0);
}
