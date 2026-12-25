/** I codici promo scontano solo se arrivano su Stripe: fino al 25/12/2026 restavano nella nostra tabella. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  accendiSuStripe, clientStripe, scontoStripe, spegniSuStripe, utilizziSuStripe, type CodicePromo,
} from "../../../supabase/functions/_shared/codiciPromo";

const codice = (extra: Partial<CodicePromo> = {}): CodicePromo => ({
  id: "11111111-1111-4111-8111-111111111111", code: "FIERA20", description: null, discount_type: "percentage",
  discount_value: 20, max_uses: 50, valid_until: "2027-03-01T22:59:59Z", stripe_coupon_id: null, ...extra,
});
const ADESSO = Date.parse("2026-12-25T12:00:00Z");

type FintoCoupon = { id: string; percent_off: number | null; amount_off: number | null; currency: string | null; duration: string };
type FintoCodice = { id: string; code: string; active: boolean; times_redeemed: number; coupon: FintoCoupon };

/** Uno Stripe finto che tiene coupon e codici come quello vero, per la parte che usiamo. */
function stripeFinto(iniziali: { coupon?: FintoCoupon[]; codici?: FintoCodice[] } = {}) {
  const coupon = new Map((iniziali.coupon ?? []).map((c) => [c.id, c]));
  const codici = [...(iniziali.codici ?? [])];
  const scritture: { percorso: string; dati: Record<string, string>; versione: string | null }[] = [];
  const risposta = (dati: unknown, status = 200) => new Response(JSON.stringify(dati), { status });
  const invia = (async (indirizzo: string, opzioni: RequestInit) => {
    const url = new URL(indirizzo);
    const percorso = url.pathname.replace("/v1/", "");
    const dati = Object.fromEntries(new URLSearchParams(String(opzioni.body ?? "")));
    if (opzioni.method === "GET") {
      if (percorso.startsWith("coupons/")) {
        const c = coupon.get(decodeURIComponent(percorso.slice(8)));
        return c ? risposta(c) : risposta({ error: { message: "No such coupon" } }, 404);
      }
      const q = url.searchParams;
      return risposta({ data: codici.filter((p) =>
        (!q.get("coupon") || p.coupon.id === q.get("coupon")) &&
        (!q.get("code") || p.code.toUpperCase() === q.get("code")!.toUpperCase()) &&
        (!q.get("active") || String(p.active) === q.get("active"))) });
    }
    scritture.push({ percorso, dati, versione: new Headers(opzioni.headers).get("Stripe-Version") });
    if (percorso === "coupons") {
      const c = { id: dati.id, percent_off: dati.percent_off ? Number(dati.percent_off) : null, amount_off: dati.amount_off ? Number(dati.amount_off) : null, currency: dati.currency ?? null, duration: dati.duration };
      coupon.set(c.id, c);
      return risposta(c);
    }
    if (percorso === "promotion_codes") {
      const p = { id: `promo_${codici.length + 1}`, code: dati.code, active: true, times_redeemed: 0, coupon: coupon.get(dati.coupon)! };
      codici.push(p);
      return risposta(p);
    }
    const p = codici.find((x) => percorso === `promotion_codes/${x.id}`)!;
    p.active = dati.active === "true";
    return risposta(p);
  }) as unknown as typeof fetch;
  return { stripe: clientStripe("sk_test_finta", invia), codici, scritture };
}

describe("codici promo su Stripe", () => {
  it("accendere crea lo sconto sul primo pagamento, con scadenza e tetto", async () => {
    const { stripe, scritture } = stripeFinto();
    expect(await accendiSuStripe(stripe, codice(), ADESSO)).toBe("eic-11111111-1111-4111-8111-111111111111");
    expect(scritture.map((s) => s.percorso)).toEqual(["coupons", "promotion_codes"]);
    expect(scritture[0].dati).toMatchObject({ percent_off: "20", duration: "once" });
    expect(scritture[1].dati).toMatchObject({ code: "FIERA20", max_redemptions: "50", expires_at: String(Date.parse("2027-03-01T22:59:59Z") / 1000) });
    expect(scritture.every((s) => s.versione === "2024-06-20")).toBe(true);
  });

  it("accendere due volte non crea doppioni; dopo lo spegnimento riaccende lo stesso", async () => {
    const { stripe, codici } = stripeFinto();
    const c = codice({ stripe_coupon_id: await accendiSuStripe(stripe, codice(), ADESSO) });
    await accendiSuStripe(stripe, c, ADESSO);
    expect(codici).toHaveLength(1);
    await spegniSuStripe(stripe, c);
    expect(codici[0].active).toBe(false);
    await accendiSuStripe(stripe, c, ADESSO);
    expect(codici).toHaveLength(1);
    expect(codici[0].active).toBe(true);
  });

  it("un codice già creato a mano vale se sconta uguale, altrimenti si ferma", async () => {
    const amano = (percent_off: number, duration = "once") => {
      const coupon: FintoCoupon = { id: "amano", percent_off, amount_off: null, currency: null, duration };
      return { coupon: [coupon], codici: [{ id: "promo_x", code: "FIERA20", active: true, times_redeemed: 7, coupon }] };
    };
    const uguale = stripeFinto(amano(20));
    expect(await accendiSuStripe(uguale.stripe, codice(), ADESSO)).toBe("amano");
    expect(uguale.scritture).toHaveLength(0);
    expect(await utilizziSuStripe(uguale.stripe, codice({ stripe_coupon_id: "amano" }))).toBe(7);
    await expect(accendiSuStripe(stripeFinto(amano(50)).stripe, codice(), ADESSO)).rejects.toThrow(/sconto diverso/);
    await expect(accendiSuStripe(stripeFinto(amano(20, "forever")).stripe, codice(), ADESSO)).rejects.toThrow(/sconto diverso/);
  });

  it("scaduto o senza sconto valido: niente arriva su Stripe", async () => {
    const { stripe, scritture } = stripeFinto();
    await expect(accendiSuStripe(stripe, codice({ valid_until: "2026-12-01T00:00:00Z" }), ADESSO)).rejects.toThrow(/scaduto/);
    await expect(accendiSuStripe(stripe, codice({ discount_value: 120 }), ADESSO)).rejects.toThrow(/percentuale/);
    expect(scritture).toHaveLength(0);
  });

  it("gli euro diventano centesimi interi", () => {
    expect(scontoStripe({ discount_type: "fixed", discount_value: "19.99" })).toEqual({ amount_off: "1999", currency: "eur" });
    expect(() => scontoStripe({ discount_type: "fixed", discount_value: 0 })).toThrow();
  });

  it("le due pagine di pagamento accettano il codice e nessuno scrive più la tabella dal browser", () => {
    for (const f of ["create-checkout-session", "public-checkout"]) {
      expect(readFileSync(`supabase/functions/${f}/index.ts`, "utf8")).toMatch(/allow_promotion_codes\W+(= |)"true"/);
    }
    const pagina = readFileSync("src/pages/admin/PromoCodes.tsx", "utf8");
    expect(pagina).not.toMatch(/\.(insert|update)\(/);
    expect(pagina).toContain("admin-codici-promo");
  });
});
